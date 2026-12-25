import { describe, expect, test } from "bun:test";

import {
  LIST_PARTS,
  LIST_STATUS_TRANSITIONS,
  cachedEntry,
  isDue,
  mergeListSync,
  nextListStatus,
  normalizeFilterListCache,
} from "../lib/filter-list-state.js";

const list = (id, extra = {}) => ({
  id,
  url: `https://${id}.test/list.txt`,
  active: true,
  ...extra,
});
const entry = (id, domain = `${id}-ads.test`) => ({
  blocked: [domain],
  exceptions: [],
  network: [],
  cosmetic: [],
  domainCount: 1,
  url: `https://${id}.test/list.txt`,
  fingerprint: "f1",
});
const result = (id, extra = {}) => ({
  id,
  url: `https://${id}.test/list.txt`,
  status: { syncStatus: "ok", lastChecked: 5 },
  entry: entry(id, `${id}-new.test`),
  ...extra,
});
const merge = (stored, results) => mergeListSync(stored, { results });

describe("mergeListSync", () => {
  test("updates the status and the cache of a list that is still there", () => {
    const stored = { filterListsConfig: [list("a")], filterListCache: { a: entry("a") } };
    const { patch, touches } = merge(stored, [result("a")]);
    expect(patch.filterListsConfig[0]).toMatchObject({ syncStatus: "ok", lastChecked: 5 });
    expect(patch.filterListCache.a.blocked).toEqual(["a-new.test"]);
    expect(touches).toEqual(LIST_PARTS);
  });

  test("does not bring back a removed list or its cache", () => {
    const { patch } = merge(
      { filterListsConfig: [list("a")], filterListCache: { a: entry("a"), gone: entry("gone") } },
      [result("a"), result("gone")],
    );
    expect(patch.filterListsConfig.map(({ id }) => id)).toEqual(["a"]);
    expect(Object.keys(patch.filterListCache)).toEqual(["a"]);
  });

  test("keeps a list added meanwhile and a list turned off meanwhile", () => {
    const { patch } = merge(
      { filterListsConfig: [list("a", { active: false }), list("added")], filterListCache: {} },
      [result("a")],
    );
    expect(patch.filterListsConfig.map(({ id, active }) => [id, active])).toEqual([
      ["a", false],
      ["added", true],
    ]);
  });

  test("ignores a result for an address the list no longer uses", () => {
    const { patch } = merge(
      {
        filterListsConfig: [list("a", { url: "https://moved.test/list.txt" })],
        filterListCache: {},
      },
      [result("a")],
    );
    expect(patch.filterListsConfig[0].syncStatus).toBeUndefined();
    expect(patch).not.toHaveProperty("filterListCache");
  });

  test("stores only the status when no copy changed", () => {
    const stored = { filterListsConfig: [list("a")], filterListCache: { a: entry("a") } };
    const { patch, touches } = merge(stored, [
      result("a", { entry: undefined, status: { syncStatus: "using-cache" } }),
    ]);
    expect(patch).toEqual({ filterListsConfig: [list("a", { syncStatus: "using-cache" })] });
    expect(touches).toEqual([]);
  });

  test("is a change for protection when a first download fails", () => {
    const stored = {
      filterListsConfig: [list("a", { name: "A", syncStatus: "never-synced" })],
      filterListCache: {},
    };
    const failed = result("a", { entry: undefined, status: { syncStatus: "failed" } });
    expect(merge(stored, [failed]).touches).toEqual(LIST_PARTS);
  });

  test("survives storage with the wrong shape", () => {
    const stored = { filterListsConfig: "broken", filterListCache: [] };
    expect(merge(stored, [result("a")])).toEqual({ patch: { filterListsConfig: [] }, touches: [] });
  });
});

describe("list status", () => {
  const status = (syncStatus, outcome, { hasCopy = false, builtIn = true } = {}) =>
    nextListStatus({ id: "a", builtIn, syncStatus }, outcome, hasCopy);

  test("has one table", () => {
    const builtIn = ["ok", "using-cache", "quarantined", "failed"];
    expect(LIST_STATUS_TRANSITIONS).toEqual({
      "never-synced": ["ok", "user-managed", "failed"],
      ok: builtIn,
      "using-cache": [...builtIn, "user-managed"],
      quarantined: builtIn,
      failed: [...builtIn, "user-managed"],
      "user-managed": ["user-managed", "using-cache", "failed"],
    });
  });

  test.each([
    [undefined, "downloaded", {}, "ok"],
    ["ok", "unreachable", { hasCopy: true }, "using-cache"],
    ["ok", "held", { hasCopy: true }, "quarantined"],
    ["using-cache", "unreachable", {}, "failed"],
    [undefined, "held", {}, "failed"],
    ["never-synced", "downloaded", { builtIn: false }, "user-managed"],
    ["user-managed", "downloaded", { builtIn: false }, "user-managed"],
    ["failed", "downloaded", { builtIn: false }, "user-managed"],
  ])("%p, then %s with %p, is %s", (from, outcome, list, expected) => {
    expect(status(from, outcome, list)).toBe(expected);
  });
});

describe("isDue", () => {
  const day = 24 * 60 * 60 * 1000;
  const now = 100 * day;
  const checked = { active: true, lastSynced: now - 3 * day, lastChecked: now - day / 2 };
  test.each([
    ["a list without a copy", { lastSynced: null }, true],
    ["a list that is off", { active: false, lastSynced: null }, false],
    ["a built-in list checked today", { builtIn: true }, false],
    ["a built-in list checked yesterday", { builtIn: true, lastChecked: now - day }, true],
    ["a custom list checked yesterday", { builtIn: false, lastChecked: now - day }, false],
  ])("%s", (_name, change, expected) => {
    expect(isDue({ ...checked, ...change }, now)).toBe(expected);
  });
});

describe("cachedEntry", () => {
  test("follows a built-in list to a new address, but not a custom one", () => {
    const moved = { ...list("a"), url: "https://moved.test/list.txt" };
    const cache = { a: entry("a") };
    expect(cachedEntry(cache, { ...moved, builtIn: true })).toBe(cache.a);
    expect(cachedEntry(cache, moved)).toBeNull();
  });
});

describe("normalizeFilterListCache", () => {
  test("drops empty, malformed, and unknown entries", () => {
    const cache = {
      a: { ...entry("a"), blocked: ["a.test", "not a domain"], domainCount: "many" },
      empty: { blocked: [] },
      broken: "text",
      unknown: entry("unknown"),
    };
    const lists = [list("a"), list("empty"), list("broken")];
    expect(normalizeFilterListCache(cache, lists)).toEqual({
      a: { ...entry("a"), blocked: ["a.test"], domainCount: 1 },
    });
  });
});
