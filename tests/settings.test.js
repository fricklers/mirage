import { describe, expect, test } from "bun:test";

import { MAX_CUSTOM_RULES, MAX_EXCLUDE_DOMAINS } from "../lib/dnr-limits.js";
import * as settings from "../lib/settings.js";

const run = ({ reduce }, stored, args) => reduce(stored, args);
const sites = (count) => Array.from({ length: count }, (_, index) => `site${index}.test`);

describe("turning Mirage on and off", () => {
  test("stores a boolean and nothing else", () => {
    expect(run(settings.setActive, { active: true }, { value: false }).patch).toEqual({
      active: false,
    });
    expect(run(settings.setActive, {}, { value: true }).patch).toEqual({ active: true });
    expect(run(settings.setActive, { active: true }, { value: true })).toEqual({});
    expect(run(settings.setActive, {}, { value: "yes" }).error).toBe("value must be boolean");
  });
});

describe.each([
  ["allowlist", settings.pauseSite, settings.resumeSite, "Allowlist is full"],
  ["cookieAllowlist", settings.allowCookies, settings.blockCookies, "Cookie allowlist is full"],
])("%s", (key, add, remove, full) => {
  test("adds a site once", () => {
    expect(run(add, { [key]: ["a.test"] }, { domain: "b.test" }).patch).toEqual({
      [key]: ["a.test", "b.test"],
    });
    expect(run(add, { [key]: ["a.test"] }, { domain: "a.test" })).toEqual({});
    expect(run(add, { [key]: "broken" }, { domain: "a.test" }).patch).toEqual({
      [key]: ["a.test"],
    });
  });

  test("removes a site and entries that are not sites", () => {
    const stored = { [key]: ["a.test", 7, "b.test"] };
    expect(run(remove, stored, { domain: "a.test" }).patch).toEqual({ [key]: ["b.test"] });
  });

  test("refuses invalid sites and more than the limit", () => {
    expect(run(add, {}, { domain: "not a site" }).error).toBe("invalid domain");
    expect(run(remove, {}, { domain: 5 }).error).toBe("invalid domain");
    const stored = { [key]: sites(MAX_EXCLUDE_DOMAINS) };
    expect(run(add, stored, { domain: "one-more.test" }).error).toContain(full);
  });
});

describe("custom rules", () => {
  const rule = { id: "r1", createdAt: "now", pattern: " ||ads.test^ ", ruleType: "block" };

  test("adds a rule", () => {
    const { patch, result } = run(settings.addCustomRule, { customRules: [{ id: "r0" }] }, rule);
    expect(result).toEqual({ id: "r1" });
    expect(patch.customRules).toEqual([
      { id: "r0" },
      {
        id: "r1",
        pattern: "||ads.test^",
        type: "block",
        active: true,
        createdAt: "now",
      },
    ]);
  });

  test("stores a site name the way Chrome matches it", () => {
    const added = run(settings.addCustomRule, {}, { ...rule, pattern: "||bücher.example^" });
    expect(added.patch.customRules[0].pattern).toBe("||xn--bcher-kva.example^");
  });

  test("checks a stored rule again before turning it on", () => {
    const customRules = [
      { id: "old", pattern: "||bücher.example^", type: "block", active: false },
      { id: "bad", pattern: "||*bad.test^", type: "block", active: false },
      { id: "on", pattern: "||*bad.test^", type: "block", active: true },
    ];
    const set = (id, active) => run(settings.setCustomRuleActive, { customRules }, { id, active });
    expect(set("old", true).patch.customRules[0]).toMatchObject({
      active: true,
      pattern: "||xn--bcher-kva.example^",
    });
    expect(set("bad", true).error).toBe("Remove the * after ||.");
    expect(set("on", false).patch.customRules[2].active).toBe(false);
  });

  test("keeps the address of a redirect", () => {
    const redirect = { ...rule, ruleType: "redirect", redirectUrl: " https://a.test/ " };
    const { patch } = run(settings.addCustomRule, {}, redirect);
    expect(patch.customRules[0].redirectUrl).toBe("https://a.test/");
  });

  test("refuses bad input and more than the limit", () => {
    const refused = (change, stored = {}) =>
      run(settings.addCustomRule, stored, { ...rule, ...change }).error;
    expect(refused({ pattern: "" })).toBeTruthy();
    expect(refused({ pattern: "||*ads.test^" })).toBe("Remove the * after ||.");
    expect(refused({ pattern: "<script>" })).toBeTruthy();
    expect(refused({ ruleType: "delete" })).toBe("invalid rule type");
    expect(refused({ ruleType: "redirect", redirectUrl: "javascript:1" })).toContain("http");
    expect(refused({}, { customRules: Array(MAX_CUSTOM_RULES).fill({}) })).toBe(
      "Too many custom rules",
    );
  });

  test("turns one rule on or off, and removes one rule", () => {
    const customRules = [
      { id: "a", pattern: "||a.test^", type: "block", active: true },
      { id: "b", pattern: "||b.test^", type: "block", active: true },
    ];
    const off = run(settings.setCustomRuleActive, { customRules }, { id: "a", active: false });
    expect(off.patch.customRules.map(({ active }) => active)).toEqual([false, true]);
    const removed = run(settings.deleteCustomRule, { customRules }, { id: "a" });
    expect(removed.patch.customRules).toEqual([customRules[1]]);
    expect(run(settings.setCustomRuleActive, { customRules }, { id: "a" }).error).toBe(
      "invalid args",
    );
    expect(run(settings.deleteCustomRule, {}, {}).error).toBe("invalid id");
  });
});

describe("filter lists", () => {
  const list = { id: "l1", createdAt: "now", name: " Mine ", url: "https://a.test/list.txt" };
  const builtIn = { id: "easylist", url: "https://e.test/", builtIn: true, active: true };
  const mine = { id: "l1", url: "https://a.test/list.txt", builtIn: false, active: true };

  test("adds a list", () => {
    const { patch, result } = run(settings.addFilterList, { filterListsConfig: [builtIn] }, list);
    expect(result).toEqual({ id: "l1" });
    expect(patch.filterListsConfig[0]).toEqual(builtIn);
    expect(patch.filterListsConfig[1]).toMatchObject({
      name: "Mine",
      active: true,
      builtIn: false,
    });
  });

  test("refuses bad input, a duplicate, and more than the limit", () => {
    const refused = (change, filterListsConfig = []) =>
      run(settings.addFilterList, { filterListsConfig }, { ...list, ...change }).error;
    expect(refused({ name: "" })).toBe("invalid name");
    expect(refused({ name: "x".repeat(81) })).toBe("invalid name");
    expect(refused({ url: "http://a.test/" })).toBe("URL must start with https://");
    expect(refused({}, [mine])).toBe("List with this URL already exists");
    expect(refused({}, Array(settings.MAX_FILTER_LISTS).fill({ url: "" }))).toBe(
      "Too many filter lists",
    );
  });

  test("turning a list off stores that and nothing else", () => {
    const stored = { filterListsConfig: [builtIn, mine] };
    expect(run(settings.setFilterListActive, stored, { id: "l1", active: false }).patch).toEqual({
      filterListsConfig: [builtIn, { ...mine, active: false }],
    });
  });

  test("removes only lists the user added, with their cache", () => {
    const stored = {
      filterListsConfig: [builtIn, mine],
      filterListCache: { l1: { blocked: ["ads.test"], url: mine.url } },
    };
    const { patch } = run(settings.removeFilterList, stored, { id: "l1" });
    expect(patch.filterListsConfig).toEqual([builtIn]);
    expect(patch.filterListCache).toEqual({});
    expect(run(settings.removeFilterList, stored, { id: "easylist" }).error).toBe(
      "cannot remove built-in list",
    );
    expect(run(settings.removeFilterList, stored, { id: "other" }).error).toBe("not found");
  });
});

describe("nextRevisions", () => {
  test("counts every change and remembers it for each part the change touches", () => {
    expect(settings.nextRevisions({}, ["scripts"])).toEqual({
      settingsRevision: 1,
      partRevisions: { scripts: 1 },
    });
    const stored = { settingsRevision: 4, partRevisions: { scripts: 3, userRules: 4 } };
    expect(settings.nextRevisions(stored, ["userRules"])).toEqual({
      settingsRevision: 5,
      partRevisions: { scripts: 3, userRules: 5 },
    });
    expect(settings.nextRevisions({ settingsRevision: "x", partRevisions: "x" }, [])).toEqual({
      settingsRevision: 1,
      partRevisions: {},
    });
  });
});
