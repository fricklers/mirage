import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";

import { startHarness, waitFor } from "./harness.js";

setDefaultTimeout(30000);

const filters = {
  easylist: { domains: ["ads.test"], network: ["||cdn.test/ads/$script"], cosmetic: ["##.ad"] },
  custom: { domains: ["mine.test"], network: [], cosmetic: [] },
};
const DAY = 24 * 60 * 60 * 1000;
const STORED_COPIES = "filterListCache";
const HIDING_INDEX = "cosmeticIndex";
const NO_WORK = { downloads: 0, userRuleBuilds: 0, ruleBuilds: 0, hidingBuilds: 0, ruleUpdates: 0 };
const ONE_BUILD = { userRuleBuilds: 0, ruleBuilds: 1, hidingBuilds: 1, ruleUpdates: 1 };

let mirage;

const setList = (active) =>
  mirage.send({ type: "SET_FILTER_LIST_ACTIVE", id: "easyprivacy", active });
const refresh = () => mirage.send({ type: "SYNC_FILTER_LISTS" });
const isBlocked = async (url) => !(await mirage.loads("http://news.test/", url));
const addList = () =>
  mirage.send({ type: "ADD_FILTER_LIST", name: "Mine", url: "https://lists.test/custom.txt" });
const startBrowser = () => mirage.inWorker(() => chrome.runtime.onStartup.dispatch());

beforeAll(async () => {
  mirage = await startHarness({ filters, pages: { "/": "<p>News</p>" } });
});

afterAll(async () => {
  await mirage?.stop();
});

describe("a fresh install", () => {
  test("downloads each list once", async () => {
    await Bun.sleep(700);
    expect(await mirage.inWorker(() => globalThis.mirageWork.downloads)).toBe(2);
  });
});

describe("refreshing the lists", () => {
  test("only downloads them when nothing changed", async () => {
    const { writes, ...work } = await mirage.workDuring(refresh);
    expect(work).toEqual({ ...NO_WORK, downloads: 2 });
    expect(writes).toEqual(["filterListsConfig"]);
  });

  test("builds everything once when one list changed", async () => {
    mirage.publish({
      ...filters,
      easyprivacy: { domains: ["new.test"], network: [], cosmetic: [] },
    });
    const { writes, ...work } = await mirage.workDuring(refresh);
    expect(work).toEqual({ ...ONE_BUILD, downloads: 2 });
    expect(writes.filter((key) => [STORED_COPIES, HIDING_INDEX].includes(key)).sort()).toEqual([
      HIDING_INDEX,
      STORED_COPIES,
    ]);
    expect(await isBlocked("http://new.test/a.js")).toBe(true);
  });
});

describe("turning a list off and on", () => {
  test("uses the stored copy", async () => {
    const off = await mirage.workDuring(() => setList(false));
    expect(off).toMatchObject({ ...ONE_BUILD, downloads: 0 });
    expect(off.writes).not.toContain(STORED_COPIES);
    expect(await isBlocked("http://new.test/a.js")).toBe(false);

    const on = await mirage.workDuring(() => setList(true));
    expect(on).toMatchObject({ ...ONE_BUILD, downloads: 0 });
    expect(on.writes).not.toContain(STORED_COPIES);
    expect(await isBlocked("http://new.test/a.js")).toBe(true);
  });

  test("downloads that list when its last check is more than a day old", async () => {
    await setList(false);
    const { filterListsConfig } = await mirage.stored("filterListsConfig");
    await mirage.store({
      filterListsConfig: filterListsConfig.map((list) =>
        list.id === "easyprivacy" ? { ...list, lastChecked: Date.now() - 2 * DAY } : list,
      ),
    });
    expect(await mirage.workDuring(() => setList(true))).toMatchObject({
      ...ONE_BUILD,
      downloads: 1,
    });
  });
});

test("a custom list is downloaded when it is added, and nothing is when it is removed", async () => {
  let id;
  const added = await mirage.workDuring(async () => {
    mirage.holdDownloads();
    const answer = await addList();
    id = answer.id;
    expect(answer.protection).toMatchObject({ state: "applying", problems: [] });
    mirage.releaseDownloads();
    await waitFor(
      async () => (await mirage.overview()).protection.state === "on",
      "the added list to be applied",
    );
  });
  expect(added.downloads).toBe(1);
  expect(await mirage.listStatus(id)).toBe("user-managed");
  expect(await isBlocked("http://mine.test/a.js")).toBe(true);

  const removed = await mirage.workDuring(() => mirage.send({ type: "REMOVE_FILTER_LIST", id }));
  expect(removed).toMatchObject({ ...ONE_BUILD, downloads: 0 });
  expect(await isBlocked("http://mine.test/a.js")).toBe(false);
});

test("turning Mirage off builds nothing, and back on builds only the rules", async () => {
  const set = (value) => () => mirage.send({ type: "SET_ACTIVE", value });
  expect(await mirage.workDuring(set(false))).toMatchObject({ ...NO_WORK, ruleUpdates: 1 });
  expect(await mirage.workDuring(set(true))).toMatchObject({
    ...NO_WORK,
    userRuleBuilds: 1,
    ruleBuilds: 1,
    ruleUpdates: 1,
  });
});

describe("when the browser starts", () => {
  test("nothing is applied if Chrome still has everything", async () => {
    expect(await mirage.workDuring(startBrowser)).toEqual({ ...NO_WORK, writes: [] });
  });

  test("everything is applied once if Chrome lost the rules", async () => {
    await mirage.options.evaluate(async () => {
      const rules = await chrome.declarativeNetRequest.getDynamicRules();
      await chrome.declarativeNetRequest.updateDynamicRules({
        removeRuleIds: rules.map(({ id }) => id),
      });
    });
    const work = await mirage.workDuring(async () => {
      await startBrowser();
      await waitFor(async () => (await mirage.installed()).rules.length > 0, "the rules");
    });
    expect(work).toMatchObject({ ruleBuilds: 1, ruleUpdates: 1 });
    expect(await isBlocked("http://ads.test/a.js")).toBe(true);
  });
});
