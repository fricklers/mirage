import { describe, expect, test } from "bun:test";

import { buildManagedFilterRules } from "../lib/filter-rules.js";
import { compileNetworkFilter } from "../lib/network-filters.js";
import { RULE_PRIORITY } from "../lib/rule-priorities.js";
import { buildUserRules } from "../lib/user-rules.js";
import staticRules from "../rules.json";

const ORDER = [
  "listBlock",
  "listAllow",
  "listImportantBlock",
  "listImportantAllow",
  "compatibility",
  "customBlock",
  "customRedirect",
  "sitePause",
  "customAllow",
];
const custom = (type) => ({ id: type, pattern: `||${type}.test^`, type, active: true });
const priorities = (rules) => [...new Set(rules.map(({ priority }) => priority))];

describe("rule priorities", () => {
  test("go from blocklists, over safeguards, to the user's own choices", () => {
    expect(Object.keys(RULE_PRIORITY).toSorted()).toEqual(ORDER.toSorted());
    const values = ORDER.map((name) => RULE_PRIORITY[name]);
    expect(values).toEqual([...new Set(values)].toSorted((a, b) => a - b));
  });

  test("static rules are below the compatibility exceptions", () => {
    expect(Math.max(...priorities(staticRules))).toBeLessThan(RULE_PRIORITY.compatibility);
  });

  test("list rules use the list priorities", () => {
    const compiled = (filter) => compileNetworkFilter(filter).priority;
    expect(compiled("||a.test/ads/")).toBe(RULE_PRIORITY.listBlock);
    expect(compiled("@@||a.test/ads/")).toBe(RULE_PRIORITY.listAllow);
    expect(compiled("||a.test/ads/$important")).toBe(RULE_PRIORITY.listImportantBlock);
    expect(compiled("@@||a.test/ads/$important")).toBe(RULE_PRIORITY.listImportantAllow);
    const { domainRules } = buildManagedFilterRules([
      { blocked: ["a.test"], exceptions: [], network: [] },
    ]);
    expect(priorities(domainRules)).toEqual([RULE_PRIORITY.listBlock]);
  });

  test("everything the user asked for is above the compatibility exceptions", () => {
    const { rules } = buildUserRules({
      allowlist: ["news.test"],
      customRules: [
        custom("block"),
        { ...custom("redirect"), redirectUrl: "https://to.test/" },
        custom("allow"),
      ],
    });
    expect(priorities(rules)).toEqual(
      ["compatibility", "sitePause", "customBlock", "customRedirect", "customAllow"].map(
        (name) => RULE_PRIORITY[name],
      ),
    );
  });
});
