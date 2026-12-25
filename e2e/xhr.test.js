import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";

import { startHarness } from "./harness.js";

setDefaultTimeout(30000);

const REAL = "/real/data.json";
const DETECTION = "/x/adblock-detect.js";
const OTHER = "/real/other.json";
const easylist = { domains: ["ads.test"], network: ["||cdn.test/ads/$script"], cosmetic: [] };
const json = { headers: { "content-type": "application/json" } };
const pages = {
  "/": "<p>News</p>",
  [REAL]: () => Response.json({ blocked: false, adblock: false, detected: false }, json),
  [OTHER]: () => Response.json({ other: true }, json),
  "/strict": () =>
    new Response("<p>Strict</p>", {
      headers: { "content-type": "text/html", "content-security-policy": "connect-src 'self'" },
    }),
};

let mirage;
let page;

beforeAll(async () => {
  mirage = await startHarness({ filters: { easylist }, pages });
  page = await mirage.open("http://news.test/");
});

afterAll(async () => {
  await mirage?.stop();
});

const record = async ({ source, url, other }) => {
  const EVENTS = "loadstart readystatechange progress load loadend abort error timeout".split(" ");
  const xhr = new XMLHttpRequest();
  const log = [];
  for (const type of EVENTS) {
    xhr.addEventListener(type, ({ isTrusted, target }) =>
      log.push([type, xhr.readyState, xhr.status, isTrusted, target === xhr].join()),
    );
  }
  const pause = (ms) => new Promise((done) => setTimeout(done, ms));
  const settle = async () => {
    while (![xhr.UNSENT, xhr.DONE].includes(xhr.readyState)) await pause(20);
    await pause(200);
  };
  const scenario = await import(
    `data:text/javascript,export default ${encodeURIComponent(source)}`
  );
  await scenario.default({ xhr, url, other, settle });
  await settle();
  const { status, statusText, response } = xhr;
  const text =
    response instanceof ArrayBuffer
      ? new TextDecoder().decode(response)
      : response instanceof Blob
        ? `${response.type} ${await response.text()}`
        : response;
  return { log, status, statusText, text, type: xhr.getResponseHeader("content-type") };
};

const SCENARIOS = {
  "used again for an ordinary URL": async ({ xhr, url, other, settle }) => {
    xhr.open("GET", url);
    xhr.send();
    await settle();
    xhr.open("GET", other);
    xhr.send();
  },
  "used again after an ordinary URL": async ({ xhr, url, other, settle }) => {
    xhr.open("GET", other);
    xhr.send();
    await settle();
    xhr.open("GET", url);
    xhr.send();
  },
  "aborted before the answer": ({ xhr, url }) => {
    xhr.open("GET", url);
    xhr.send();
    xhr.abort();
  },
  "a synchronous request": ({ xhr, url }) => {
    xhr.open("GET", url, false);
    xhr.send();
  },
  ...Object.fromEntries(
    ["text", "json", "arraybuffer", "blob", "document"].map((type) => [
      `responseType ${type}`,
      `({ xhr, url }) => { xhr.open("GET", url); xhr.responseType = "${type}"; xhr.send(); }`,
    ]),
  ),
};

test.each(Object.entries(SCENARIOS))("answers like a real request: %s", async (_name, scenario) => {
  const run = (url) => page.evaluate(record, { source: String(scenario), url, other: OTHER });
  const real = await run(REAL);
  expect(await run(DETECTION)).toEqual(real);
  expect(mirage.requested(`news.test${DETECTION}`)).toBe(false);
});

test("everything but open stays the browser's own", async () => {
  const replaced = await page.evaluate(() => {
    const own = Object.getOwnPropertyDescriptors(XMLHttpRequest.prototype);
    return Object.entries(own)
      .filter(([, { value, get }]) => {
        const method = value ?? get;
        return typeof method === "function" && !/\[native code\]/.test(method.toString());
      })
      .map(([name]) => name);
  });
  expect(replaced).toEqual(["open"]);
});

test("a page that forbids data: gets an error, as for a blocked request", async () => {
  const strict = await mirage.open("http://news.test/strict");
  const seen = await strict.evaluate(
    (url) =>
      new Promise((done) => {
        const xhr = new XMLHttpRequest();
        for (const type of ["load", "error"]) xhr.addEventListener(type, () => done(type));
        xhr.open("GET", url);
        xhr.send();
      }),
    DETECTION,
  );
  await strict.close();
  expect(seen).toBe("error");
  expect(mirage.requested(`news.test${DETECTION}`)).toBe(false);
});
