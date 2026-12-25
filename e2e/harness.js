import { chmod, cp, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium } from "playwright";

import { LIST_MIRROR_ORIGIN, MANAGED_FILTER_LISTS } from "../lib/managed-lists.js";
import { RELEASE_FILES } from "../scripts/release-files.mjs";

const root = resolve(import.meta.dir, "..");

export async function waitFor(check, label, timeoutMs = 10000) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${label}`);
    await Bun.sleep(100);
  }
}

function scriptTimeMs({ nodes, samples, timeDeltas }, scriptPath) {
  const matching = new Set();
  const visit = (node, callerMatches) => {
    const { url } = node.callFrame;
    const matches = url ? url.includes(scriptPath) : callerMatches;
    if (matches) matching.add(node.id);
    for (const id of node.children ?? []) visit(byId.get(id), matches);
  };
  const byId = new Map(nodes.map((node) => [node.id, node]));
  visit(nodes[0], false);
  if (matching.size === 0) throw new Error(`the profile has no samples from ${scriptPath}`);
  const micros = samples.reduce(
    (total, id, index) => total + (matching.has(id) ? timeDeltas[index] : 0),
    0,
  );
  return micros / 1000;
}

const MINIMUM_RE = /minimum: Object\.freeze\(\{.*?\}\)/g;
const NO_MINIMUM = "minimum: Object.freeze({ domains: 1, network: 0, cosmetic: 0 })";

async function patchFile(path, replacements) {
  let source = await Bun.file(path).text();
  for (const [from, to] of replacements) {
    if (!source.includes(from)) throw new Error(`${path} does not contain ${from}`);
    source = source.replaceAll(from, to);
  }
  await Bun.write(path, source);
}

async function countWork(extensionDir, listServer) {
  await cp(join(import.meta.dir, "work-counters.js"), join(extensionDir, "work-counters.js"));
  await patchFile(join(extensionDir, "work-counters.js"), [
    ["http://list-server.invalid", listServer],
  ]);
  const worker = join(extensionDir, "background.js");
  await Bun.write(worker, `import "./work-counters.js";\n${await Bun.file(worker).text()}`);
  for (const [file, builder, counter] of [
    ["lib/user-rules.js", "buildUserRules", "userRuleBuilds"],
    ["lib/filter-rules.js", "buildManagedFilterRules", "ruleBuilds"],
    ["lib/cosmetic-filters.js", "buildCosmeticIndex", "hidingBuilds"],
  ]) {
    const path = join(extensionDir, file);
    const [start] = (await Bun.file(path).text()).match(
      new RegExp(`export function ${builder}\\(.*\\) \\{\\n`),
    );
    await patchFile(path, [[start, `${start}  globalThis.mirageWork.${counter}++;\n`]]);
  }
}

function buildLists(filters) {
  const ids = new Set([...MANAGED_FILTER_LISTS.map(({ id }) => id), ...Object.keys(filters)]);
  return new Map(
    [...ids].map((id) => {
      const { domains, network, cosmetic } = filters[id] || {
        domains: [`${id}-only.test`],
        network: [],
        cosmetic: [],
      };
      const rules = [...domains.map((domain) => `||${domain}^`), ...network, ...cosmetic];
      return [`/${id}.txt`, `[Adblock Plus 2.0]\n! Title: ${id}\n${rules.join("\n")}\n`];
    }),
  );
}

const FINAL_CONSENT_STATES = new Set(["rejected", "hidden", "unsupported", "absent"]);

async function readConsentState(page) {
  const session = await page.context().newCDPSession(page);
  const contexts = [];
  session.on("Runtime.executionContextCreated", ({ context }) => contexts.push(context));
  await session.send("Runtime.enable");
  const { frameTree } = await session.send("Page.getFrameTree");
  const isolated = contexts.filter(
    ({ origin, auxData }) =>
      origin.startsWith("chrome-extension://") && auxData.frameId === frameTree.frame.id,
  );
  const states = await Promise.all(
    isolated.map(({ id }) =>
      session.send("Runtime.evaluate", {
        contextId: id,
        expression: "globalThis.mirageContent?.lifecycle?.state ?? null",
        returnByValue: true,
      }),
    ),
  );
  await session.detach();
  return states.map(({ result }) => result.value).find(Boolean) ?? null;
}

export async function startHarness({
  filters = {},
  pages,
  lists = buildLists(filters),
  listServer: { up: serviceUp = true, held = false } = {},
  waitForLists = true,
}) {
  const workDir = await mkdtemp(join(tmpdir(), "mirage-e2e-"));
  const extensionDir = join(workDir, "extension");
  for (const file of RELEASE_FILES) await cp(join(root, file), join(extensionDir, file));
  let files = lists;
  let gate = Promise.withResolvers();
  if (!held) gate.resolve();
  let waitingDownloads = 0;
  const requests = new Set();

  const service = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      waitingDownloads++;
      await gate.promise;
      waitingDownloads--;
      const body = serviceUp && files.get(new URL(request.url).pathname);
      return body
        ? new Response(body, { headers: { "content-type": "text/plain" } })
        : new Response("unavailable", { status: 503 });
    },
  });
  const listServer = `http://127.0.0.1:${service.port}`;
  const listsModule = join(extensionDir, "lib/managed-lists.js");
  const [...minimums] = (await Bun.file(listsModule).text()).match(MINIMUM_RE);
  await patchFile(listsModule, [
    [LIST_MIRROR_ORIGIN, listServer],
    ...new Set(minimums).values().map((minimum) => [minimum, NO_MINIMUM]),
  ]);
  await countWork(extensionDir, listServer);
  const sites = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      const host = request.headers.get("host").split(":")[0];
      const { pathname } = new URL(request.url);
      requests.add(host + pathname);
      const page = pages[host + pathname] ?? pages[pathname];
      if (typeof page === "function") return page(request);
      if (page !== undefined) {
        return new Response(`<!doctype html><meta charset="utf-8"><body>${page}</body>`, {
          headers: { "content-type": "text/html; charset=utf-8" },
        });
      }
      return new Response("", { headers: { "content-type": "text/javascript" } });
    },
  });

  const context = await chromium.launchPersistentContext(join(workDir, "profile"), {
    channel: "chromium",
    headless: true,
    args: [
      "--use-mock-keychain",
      "--password-store=basic",
      "--enable-unsafe-extension-debugging",
      `--disable-extensions-except=${extensionDir}`,
      `--load-extension=${extensionDir}`,
      `--host-resolver-rules=MAP *:80 127.0.0.1:${sites.port}, MAP 127.0.0.1 127.0.0.1, MAP * ~NOTFOUND`,
      "--disable-features=HttpsUpgrades,HttpsFirstBalancedModeAutoEnable",
    ],
  });
  context.setDefaultTimeout(5000);
  const worker = await waitFor(() => context.serviceWorkers()[0], "the extension service worker");
  const optionsUrl = new URL("options.html", worker.url()).href;
  const openOptions = async () => {
    const page = await context.newPage();
    await page.goto(optionsUrl);
    return page;
  };
  let options = await openOptions();

  const send = (message) => options.evaluate((msg) => chrome.runtime.sendMessage(msg), message);
  const overview = () => send({ type: "GET_OVERVIEW" });
  const alarmNames = () =>
    options.evaluate(async () => (await chrome.alarms.getAll()).map((alarm) => alarm.name));

  if (waitForLists) {
    await waitFor(async () => {
      const { lists } = await send({ type: "GET_FILTER_LISTS" });
      const isDownloaded = lists.length > 0 && lists.every((list) => list.lastSynced);
      return isDownloaded && (await overview()).protection.state === "on";
    }, "the first managed sync");
  }

  return {
    get options() {
      return options;
    },
    inWorker: (action, arg) => context.serviceWorkers()[0].evaluate(action, arg),
    send,
    overview,
    alarmNames,
    async open(url) {
      const page = await context.newPage();
      await page.goto(url);
      return page;
    },
    consentState: readConsentState,
    consentOutcome(page, timeoutMs = 17000) {
      return waitFor(
        async () => {
          const state = await readConsentState(page);
          return FINAL_CONSENT_STATES.has(state) && state;
        },
        "the consent lifecycle to finish",
        timeoutMs,
      );
    },
    async scriptCpuTime(url, scriptPath, durationMs) {
      const page = await context.newPage();
      await page.bringToFront();
      await page.goto(new URL("/", url).href);
      const session = await context.newCDPSession(page);
      await session.send("Profiler.enable");
      await session.send("Profiler.setSamplingInterval", { interval: 200 });
      await session.send("Profiler.start");
      await page.goto(url);
      await Bun.sleep(durationMs);
      const { profile } = await session.send("Profiler.stop");
      await page.close();
      return scriptTimeMs(profile, scriptPath);
    },
    async openPopup(tabUrl) {
      const page = await context.newPage();
      await page.addInitScript((url) => {
        chrome.tabs.query = async () => [{ id: 1, url }];
      }, tabUrl);
      await page.goto(new URL("popup.html", options.url()).href);
      return page;
    },
    async loads(pageUrl, resourceUrl, kind = "script") {
      const { host, pathname } = new URL(resourceUrl);
      const isRequested = () => requests.has(host + pathname);
      requests.clear();
      const page = await context.newPage();
      await page.goto(pageUrl);
      await page.evaluate(
        async ([url, type]) => {
          if (type === "beacon") return navigator.sendBeacon(url, "x");
          const element = document.createElement(type);
          await new Promise((done) => {
            element.addEventListener("load", done);
            element.addEventListener("error", done);
            element.src = url;
            document.body.append(element);
          });
        },
        [resourceUrl, kind],
      );
      if (kind === "beacon") {
        const deadline = Date.now() + 3000;
        while (!isRequested() && Date.now() < deadline) await Bun.sleep(100);
      }
      await page.close();
      return isRequested();
    },
    requested: (hostAndPath) => requests.has(hostAndPath),
    publish(nextFilters) {
      files = buildLists(nextFilters);
    },
    async workDuring(action) {
      await context.serviceWorkers()[0].evaluate(() => globalThis.resetMirageWork());
      await action();
      await Bun.sleep(700);
      return context.serviceWorkers()[0].evaluate(() => globalThis.mirageWork);
    },
    async listStatus(id) {
      const { lists } = await send({ type: "GET_FILTER_LISTS" });
      return lists.find((list) => list.id === id).syncStatus;
    },
    holdDownloads() {
      gate = Promise.withResolvers();
    },
    downloadHeld: () => waitFor(() => waitingDownloads > 0, "a download to reach the list server"),
    releaseDownloads: () => gate.resolve(),
    stored: (keys) => options.evaluate((wanted) => chrome.storage.local.get(wanted), keys),
    store: (values) => options.evaluate((next) => chrome.storage.local.set(next), values),
    installed: () =>
      options.evaluate(async () => ({
        rules: await chrome.declarativeNetRequest.getDynamicRules(),
        rulesets: await chrome.declarativeNetRequest.getEnabledRulesets(),
        scripts: (await chrome.scripting.getRegisteredContentScripts()).map(({ id }) => id),
        badge: await chrome.action.getBadgeText({}),
      })),
    async stopWorker() {
      const session = await context.newCDPSession(options);
      await session.send("ServiceWorker.enable");
      await session.send("ServiceWorker.stopAllWorkers");
      await session.detach();
    },
    async updateExtension() {
      const manifest = join(extensionDir, "manifest.json");
      const { version, ...rest } = await Bun.file(manifest).json();
      await Bun.write(manifest, JSON.stringify({ ...rest, version: `${version}.1` }));
      const session = await context.browser().newBrowserCDPSession();
      await session.send("Extensions.loadUnpacked", { path: extensionDir });
      await session.detach();
      options = await openOptions();
    },
    async setRulesWritable(value) {
      const rulesDir = join(workDir, "profile", "Default", "DNR Extension Rules");
      for (const entry of await readdir(rulesDir)) {
        await chmod(join(rulesDir, entry), value ? 0o700 : 0o500);
      }
    },
    setServiceUp(value) {
      serviceUp = value;
    },
    async stop() {
      await context.close();
      await Promise.all([service.stop(true), sites.stop(true)]);
      await rm(workDir, { recursive: true, force: true });
    },
  };
}
