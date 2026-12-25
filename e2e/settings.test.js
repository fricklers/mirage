import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  setDefaultTimeout,
  test,
} from "bun:test";

import { startHarness } from "./harness.js";

setDefaultTimeout(30000);

const easylist = {
  domains: ["ads.test", "tracker.test"],
  network: ["||cdn.test/ads/$script"],
  cosmetic: ["##.listed-ad"],
};
const SETTINGS = ["allowlist", "customRules", "filterListsConfig", "filterListCache"];
const isUserRule = ({ id }) => id >= 2000 && id < 5000;

let mirage;

beforeAll(async () => {
  mirage = await startHarness({ filters: { easylist }, pages: { "/": "<p>News</p>" } });
});

afterAll(async () => {
  await mirage?.stop();
});

const lists = async () => (await mirage.stored("filterListsConfig")).filterListsConfig;
const duringSync = async (change) => {
  mirage.holdDownloads();
  try {
    const sync = mirage.send({ type: "SYNC_FILTER_LISTS" });
    await mirage.downloadHeld();
    const answer = await change();
    expect(answer.ok).toBe(true);
    mirage.releaseDownloads();
    await sync;
    return answer;
  } finally {
    mirage.releaseDownloads();
  }
};

const addList = (name) =>
  mirage.send({ type: "ADD_FILTER_LIST", name, url: `https://127.0.0.1:9/${name}.txt` });

describe("changes made at the same time", () => {
  let before;

  beforeEach(async () => {
    before = await mirage.stored(SETTINGS);
  });

  test("four rules added at once are all stored and installed", async () => {
    const names = ["one", "two", "three", "four"];
    const answers = await mirage.options.evaluate(
      (all) =>
        Promise.all(
          all.map((name) =>
            chrome.runtime.sendMessage({
              type: "ADD_CUSTOM_RULE",
              pattern: `||${name}.test^`,
              ruleType: "block",
            }),
          ),
        ),
      names,
    );
    const { customRules } = await mirage.stored("customRules");
    const installed = (await mirage.installed()).rules.filter(isUserRule);
    for (const { id } of answers) await mirage.send({ type: "DELETE_CUSTOM_RULE", id });

    expect(answers.map(({ ok }) => ok)).toEqual([true, true, true, true]);
    const patterns = names.map((name) => `||${name}.test^`).sort();
    expect(customRules.map(({ pattern }) => pattern).sort()).toEqual(patterns);
    expect(
      installed
        .map(({ condition }) => condition.urlFilter)
        .filter(Boolean)
        .sort(),
    ).toEqual(patterns);
  });

  test("sites paused at once are all paused", async () => {
    const sites = ["one.test", "two.test", "three.test"];
    await mirage.options.evaluate(
      (all) =>
        Promise.all(
          all.map((domain) => chrome.runtime.sendMessage({ type: "ADD_TO_ALLOWLIST", domain })),
        ),
      sites,
    );
    const { allowlist } = await mirage.stored("allowlist");
    for (const domain of sites) await mirage.send({ type: "REMOVE_FROM_ALLOWLIST", domain });
    expect(allowlist.toSorted()).toEqual(sites.toSorted());
  });

  test("a list added during a slow sync is still there afterwards", async () => {
    const { id } = await duringSync(() => addList("added"));
    const names = (await lists()).map(({ name }) => name);
    await mirage.send({ type: "REMOVE_FILTER_LIST", id });
    expect(names).toContain("added");
    expect(names).toHaveLength(before.filterListsConfig.length + 1);
  });

  test("a list removed during a slow sync stays removed, with nothing left behind", async () => {
    const { id } = await addList("removed");
    const { filterListCache } = await mirage.stored("filterListCache");
    await mirage.store({
      filterListCache: {
        ...filterListCache,
        [id]: {
          ...filterListCache.easylist,
          blocked: ["leftover.test"],
          url: "https://127.0.0.1:9/removed.txt",
        },
      },
    });
    await duringSync(() => mirage.send({ type: "REMOVE_FILTER_LIST", id }));
    expect((await lists()).map((list) => list.id)).not.toContain(id);
    expect(Object.keys((await mirage.stored("filterListCache")).filterListCache)).not.toContain(id);
    expect(JSON.stringify((await mirage.installed()).rules)).not.toContain("leftover.test");
  });

  test("a list turned off during a slow sync stays off", async () => {
    const set = (active) => mirage.send({ type: "SET_FILTER_LIST_ACTIVE", id: "easylist", active });
    await duringSync(() => set(false));
    const { active } = (await lists()).find((list) => list.id === "easylist");
    const blocked = !(await mirage.loads("http://news.test/", "http://ads.test/a.js"));
    await set(true);
    expect(active).toBe(false);
    expect(blocked).toBe(false);
  });

  test("a site paused during a slow sync stays paused", async () => {
    await duringSync(() => mirage.send({ type: "ADD_TO_ALLOWLIST", domain: "news.test" }));
    const { allowlist } = await mirage.stored("allowlist");
    const loaded = await mirage.loads("http://news.test/", "http://ads.test/a.js");
    await mirage.send({ type: "REMOVE_FROM_ALLOWLIST", domain: "news.test" });
    expect(allowlist).toEqual(["news.test"]);
    expect(loaded).toBe(true);
  });
});

describe("custom rules with international names", () => {
  const add = (pattern) => mirage.send({ type: "ADD_CUSTOM_RULE", pattern, ruleType: "block" });
  const setActive = (value) => mirage.send({ type: "SET_ACTIVE", value });
  const dropRules = async () => {
    const { rules } = await mirage.send({ type: "GET_CUSTOM_RULES" });
    for (const { id } of rules) await mirage.send({ type: "DELETE_CUSTOM_RULE", id });
  };

  test("a rule added while Mirage is off works once it is on", async () => {
    const before = await mirage.installed();
    await setActive(false);
    const added = await add("||bücher.test^");
    const turnedOn = await setActive(true);
    const after = await mirage.installed();
    await dropRules();
    await setActive(true);

    expect(added.ok).toBe(true);
    expect(turnedOn.ok).toBe(true);
    expect(after.badge).toBe("");
    expect(after.rulesets).toEqual(before.rulesets);
    expect(after.scripts.toSorted()).toEqual(before.scripts.toSorted());
    expect(after.rules).toHaveLength(before.rules.length + 1);
    expect(after.rules.map(({ condition }) => condition.urlFilter)).toContain(
      "||xn--bcher-kva.test^",
    );
  });

  test("a pattern Chrome would refuse is refused at once, also while Mirage is off", async () => {
    await setActive(false);
    const answer = await add("||*ads.test^");
    await setActive(true);
    const { customRules } = await mirage.stored("customRules");
    await dropRules();
    expect(answer).toEqual({ ok: false, error: "Remove the * after ||." });
    expect(customRules).toEqual([]);
  });

  test("settings shows why a stored rule cannot be used", async () => {
    const rule = { type: "block", description: "", active: true };
    await mirage.store({
      customRules: [
        { ...rule, id: "old", pattern: "||bücher.test^" },
        { ...rule, id: "bad", pattern: "||*bad.test^" },
      ],
    });
    await setActive(false);
    await setActive(true);
    await mirage.options.reload();
    const row = mirage.options.locator("#rules li", { hasText: "||*bad.test^" });
    const detail = await row.locator(".is-problem").textContent();
    const { rules } = await mirage.installed();
    const { customRules } = await mirage.stored("customRules");
    await dropRules();

    expect(detail).toContain("Remove the * after ||.");
    expect(customRules.map(({ id }) => id)).toEqual(["old", "bad"]);
    expect(rules.map(({ condition }) => condition.urlFilter).filter(Boolean)).toContain(
      "||xn--bcher-kva.test^",
    );
  });
});
