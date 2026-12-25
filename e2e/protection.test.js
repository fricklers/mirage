import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  setDefaultTimeout,
  test,
} from "bun:test";

import { startHarness, waitFor } from "./harness.js";

setDefaultTimeout(30000);

const easylist = {
  domains: ["ads.test", "tracker.test"],
  network: ["||cdn.test/ads/$script", "||cdn.test/pixel/$image"],
  cosmetic: ["##.listed-ad"],
};
const RULE = { type: "block", description: "", active: true };

let mirage;
let complete;

const setActive = (value) => mirage.send({ type: "SET_ACTIVE", value });
const protection = async () => (await mirage.stored("protection")).protection;
const userRules = (rules) => rules.filter(({ id }) => id >= 2000 && id < 5000);
const listRules = (rules) => rules.filter(({ id }) => id >= 5000);
const settled = (state) =>
  waitFor(async () => {
    const [record, { settingsRevision = 0 }] = await Promise.all([
      protection(),
      mirage.stored("settingsRevision"),
    ]);
    return record?.state === state && record.revision === settingsRevision && record;
  }, `protection to be ${state}`);
const expectSameAs = (now, before, addedRules = 0) => {
  expect(now.rulesets).toEqual(before.rulesets);
  expect(now.scripts.toSorted()).toEqual(before.scripts.toSorted());
  expect(listRules(now.rules)).toHaveLength(listRules(before.rules).length);
  expect(userRules(now.rules)).toHaveLength(userRules(before.rules).length + addedRules);
};
const loseEverything = () =>
  mirage.options.evaluate(async () => {
    const rules = await chrome.declarativeNetRequest.getDynamicRules();
    await chrome.declarativeNetRequest.updateDynamicRules({
      removeRuleIds: rules.map(({ id }) => id),
    });
    await chrome.declarativeNetRequest.updateEnabledRulesets({
      disableRulesetIds: ["mirage_static"],
    });
    await chrome.scripting.unregisterContentScripts();
  });

beforeAll(async () => {
  mirage = await startHarness({
    filters: { easylist },
    pages: { "/": "<p>News</p>", "/ads": '<p class="listed-ad">Ad</p>' },
  });
  await waitFor(async () => listRules((await mirage.installed()).rules).length > 2, "list rules");
  complete = await mirage.installed();
});

afterAll(async () => {
  await mirage?.stop();
});

afterEach(async () => {
  await mirage.setRulesWritable(true);
  await mirage.store({ customRules: [], allowlist: [] });
  await setActive(false);
  await setActive(true);
});

describe("turning Mirage on", () => {
  test("ends with the state Chrome reports", async () => {
    await setActive(false);
    const off = await mirage.installed();
    expect(off).toEqual({ rules: [], rulesets: [], scripts: [], badge: "OFF" });
    expect(await protection()).toMatchObject({
      state: "off",
      applied: { staticRules: false, userRules: 0, listRules: 0, scripts: 0 },
    });

    await setActive(true);
    const on = await mirage.installed();
    expectSameAs(on, complete);
    expect(on.badge).toBe("");
    const { settingsRevision } = await mirage.stored("settingsRevision");
    expect(await protection()).toMatchObject({
      state: "on",
      revision: settingsRevision,
      problems: [],
      applied: {
        staticRules: true,
        userRules: userRules(on.rules).length,
        listRules: listRules(on.rules).length,
        scripts: on.scripts.length,
      },
    });
  });

  test("a stored rule Chrome would reject costs only itself", async () => {
    await setActive(false);
    await mirage.inWorker(
      (customRules) => chrome.storage.local.set({ customRules }),
      [
        { ...RULE, id: "bad", pattern: "||*bad.test^" },
        { ...RULE, id: "good", pattern: "||good.test^" },
      ],
    );
    await setActive(true);
    const now = await mirage.installed();
    expectSameAs(now, complete, 1);
    expect(now.badge).toBe("!");

    const { rules } = await mirage.send({ type: "GET_CUSTOM_RULES" });
    expect(rules.map(({ id, invalid }) => [id, Boolean(invalid)])).toEqual([
      ["bad", true],
      ["good", false],
    ]);
    expect(await protection()).toMatchObject({
      state: "degraded",
      problems: ["One of your own rules cannot be used."],
    });

    const popup = await mirage.openPopup("http://news.test/");
    await popup.getByText("Partly protected").waitFor();
    await popup.getByText("One of your own rules cannot be used.").waitFor();
    await popup.close();
  });

  test("a failure part-way says what is missing, and trying again completes it", async () => {
    await setActive(false);
    await mirage.setRulesWritable(false);
    await setActive(true);
    const partly = await mirage.installed();
    expect(partly.badge).toBe("!");
    expect(partly.rulesets).toEqual(complete.rulesets);
    expect(partly.scripts.toSorted()).toEqual(complete.scripts.toSorted());
    expect(partly.rules).toEqual([]);

    await mirage.options.reload();
    await mirage.options.getByText("Mirage is partly on").waitFor();
    await mirage.options.getByText("The blocklists could not be turned on.").waitFor();
    await mirage.setRulesWritable(true);
    await mirage.options.getByRole("button", { name: "Try again" }).click();
    await mirage.options.getByText("Mirage is on", { exact: true }).first().waitFor();
    const now = await mirage.installed();
    expectSameAs(now, complete);
    expect(now.badge).toBe("");
    expect(await mirage.options.locator("#problems").isVisible()).toBe(false);
  });
});

describe("a rule update Chrome cannot save", () => {
  test("keeps the previous rules and is repaired from the popup", async () => {
    await mirage.setRulesWritable(false);
    await mirage.send({ type: "ADD_CUSTOM_RULE", pattern: "||later.test^", ruleType: "block" });
    const kept = await mirage.installed();
    expectSameAs(kept, complete);
    expect(await mirage.loads("http://news.test/", "http://ads.test/a.js")).toBe(false);
    expect(await protection()).toMatchObject({ state: "degraded" });

    const popup = await mirage.openPopup("http://news.test/");
    await popup.getByText("Partly protected").waitFor();
    await popup.getByText("Your paused sites and own rules could not be updated.").waitFor();
    await mirage.setRulesWritable(true);
    await popup.getByRole("button", { name: "Try again" }).click();
    await popup.getByText("Blocking ads").waitFor();
    await popup.close();
    expect(userRules((await mirage.installed()).rules)).toHaveLength(
      userRules(complete.rules).length + 1,
    );
    expect(await mirage.loads("http://news.test/", "http://later.test/a.js")).toBe(false);
  });

  test("a site that could not be turned off everywhere is not shown as off", async () => {
    await mirage.setRulesWritable(false);
    await setActive(false);
    const popup = await mirage.openPopup("http://news.test/");
    await popup.getByText("Mirage is not fully off").waitFor();
    await popup.close();
    expect((await mirage.installed()).badge).toBe("!");
  });
});

describe("a worker that starts again", () => {
  test("finishes what was interrupted", async () => {
    await loseEverything();
    const record = await protection();
    await mirage.store({ protection: { ...record, state: "applying" } });
    await mirage.stopWorker();
    await mirage.send({ type: "GET_STATS" });
    await settled("on");
    expectSameAs(await mirage.installed(), complete);
  });

  test("applies settings that were stored but never applied", async () => {
    const { settingsRevision } = await mirage.stored("settingsRevision");
    await mirage.store({ allowlist: ["news.test"], settingsRevision: settingsRevision + 1 });
    await mirage.stopWorker();
    await mirage.send({ type: "GET_STATS" });
    await settled("on");
    expect(await mirage.loads("http://news.test/", "http://ads.test/a.js")).toBe(true);
  });

  test("brings an older install, which has no record, to its stored settings", async () => {
    await loseEverything();
    await mirage.options.evaluate(() =>
      chrome.storage.local.remove(["protection", "settingsRevision", "partRevisions"]),
    );
    await mirage.stopWorker();
    await mirage.send({ type: "GET_STATS" });
    const record = await settled("on");
    expect(record.revision).toBe(0);
    expectSameAs(await mirage.installed(), complete);
  });
});

describe("a rule of your own that Chrome refused", () => {
  test("stays reported when only a list changes", async () => {
    const { id } = await mirage.send({
      type: "ADD_CUSTOM_RULE",
      pattern: "||refused.test^",
      ruleType: "block",
    });
    const invalidRules = [{ id, reason: "Chrome refused this rule: not today" }];
    const refused = { state: "degraded", invalidRules, unusableRules: 1 };
    await mirage.store({ protection: { ...(await protection()), ...refused } });
    const setList = (active) =>
      mirage.send({ type: "SET_FILTER_LIST_ACTIVE", id: "easyprivacy", active });

    await setList(false);
    const record = await protection();
    await setList(true);
    expect(record).toMatchObject(refused);
    await mirage.options.reload();
    await mirage.options.locator("#rules .is-problem", { hasText: "not today" }).waitFor();
  });
});

describe("what the user can do about a problem", () => {
  const bad = { ...RULE, id: "bad", pattern: "||*bad.test^" };

  test("a rule only the user can fix leads to the rule, not to another attempt", async () => {
    await mirage.store({ customRules: [bad] });
    await mirage.send({ type: "RETRY_PROTECTION" });

    const popup = await mirage.openPopup("http://news.test/");
    await popup.getByText("One of your own rules cannot be used.").waitFor();
    await popup.getByRole("button", { name: "See why in Settings" }).waitFor();
    expect(await popup.locator("#retry").isVisible()).toBe(false);
    await popup.close();

    const { options } = mirage;
    await options.reload();
    await options.getByRole("link", { name: "See your rules" }).click();
    expect(await options.locator("#retry").isVisible()).toBe(false);
    expect(new URL(options.url()).hash).toBe("#rules-title");
    await options.getByText("Remove the * after ||.").waitFor();
  });

  test("both are offered when both can help, and every problem is listed", async () => {
    await mirage.setRulesWritable(false);
    await mirage.store({ customRules: [bad] });
    await mirage.send({ type: "RETRY_PROTECTION" });
    const popup = await mirage.openPopup("http://news.test/");
    await popup.getByRole("button", { name: "Try again" }).waitFor();
    await popup.getByRole("button", { name: "See why in Settings" }).waitFor();
    expect(await popup.locator(".problem-actions .button:visible").allTextContents()).toEqual([
      "Try again",
    ]);
    await popup.close();
    expect((await protection()).problems).toEqual([
      "Your paused sites and own rules could not be updated.",
      "The blocklists could not be updated. The previous version is still in use.",
      "One of your own rules cannot be used.",
    ]);
  });
});

describe("hiding rules that went missing", () => {
  test("are rebuilt when the browser starts", async () => {
    const adHides = async () => {
      const page = await mirage.open("http://news.test/ads");
      await page.locator(".listed-ad").waitFor({ state: "hidden" });
      await page.close();
    };
    await adHides();
    await mirage.options.evaluate(() => chrome.storage.local.remove("cosmeticIndex"));
    await mirage.inWorker(() => chrome.runtime.onStartup.dispatch());
    await waitFor(async () => (await mirage.stored("cosmeticIndex")).cosmeticIndex, "the rebuild");
    await adHides();
    expect(await settled("on")).toMatchObject({ applied: { hidingRules: true } });
  });
});

describe("rules that went missing", () => {
  test("are put back by the next change", async () => {
    await loseEverything();
    await mirage.send({ type: "COOKIE_ALLOW_SITE", domain: "news.test" });
    await mirage.send({ type: "COOKIE_BLOCK_SITE", domain: "news.test" });
    expectSameAs(await mirage.installed(), complete);
    expect(await protection()).toMatchObject({ state: "on" });
  });
});

describe("rules Chrome refuses", () => {
  test("are found by the id Chrome names, and the rest are applied", async () => {
    const outcome = await mirage.options.evaluate(async () => {
      const { applyRules } = await import("/lib/rule-updates.js");
      const rule = (id, urlFilter) => ({
        id,
        priority: 1,
        action: { type: "block" },
        condition: { urlFilter },
      });
      const rules = [
        rule(90001, "||ok-one.test^"),
        rule(90002, "||bücher.test^"),
        rule(90003, "||*bad.test^"),
        rule(90004, "||ok-two.test^"),
      ];
      const ids = rules.map(({ id }) => id);
      const { applied, rejected } = await applyRules({
        rules,
        removeRuleIds: ids,
        update: (change) => chrome.declarativeNetRequest.updateDynamicRules(change),
      });
      const installed = await chrome.declarativeNetRequest.getDynamicRules({ ruleIds: ids });
      await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds: ids });
      return { applied: applied.map(({ id }) => id), rejected, installed: installed.length };
    });
    expect(outcome.applied).toEqual([90001, 90004]);
    expect(outcome.installed).toBe(2);
    expect(outcome.rejected.map(({ id }) => id)).toEqual([90002, 90003]);
    expect(outcome.rejected[0].reason).toContain("non-ascii");
  });
});

describe("with thousands of blocklist rules", () => {
  let large;

  beforeAll(async () => {
    const network = Array.from({ length: 5000 }, (_, index) => `||cdn${index}.test/ad.js$script`);
    large = await startHarness({ filters: { easylist: { ...easylist, network } }, pages: {} });
    await waitFor(async () => (await large.installed()).rules.length > 5000, "the large list");
  });

  afterAll(async () => {
    await large?.stop();
  });

  test("a cookie exception changes the scripts and leaves the rules alone", async () => {
    const before = await large.installed();
    await large.setRulesWritable(false);
    const answer = await large.send({ type: "COOKIE_ALLOW_SITE", domain: "news.test" });
    await large.setRulesWritable(true);
    const after = await large.installed();
    const excluded = await large.options.evaluate(async () => {
      const [consent] = await chrome.scripting.getRegisteredContentScripts({
        ids: ["mirage-consent"],
      });
      return consent.excludeMatches;
    });
    expect(answer.protection).toMatchObject({ state: "on", problems: [] });
    expect(after.rules).toEqual(before.rules);
    expect(after.scripts.toSorted()).toEqual(before.scripts.toSorted());
    expect(after.badge).toBe("");
    expect(excluded.join()).toContain("news.test");
  });
});
