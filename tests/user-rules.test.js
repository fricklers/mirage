import { describe, expect, test } from "bun:test";

import { PRODUCT_SURFACE_DOMAINS } from "../lib/product-surfaces.js";
import { RULE_PRIORITY } from "../lib/rule-priorities.js";
import { buildUserRules, checkCustomRule } from "../lib/user-rules.js";

const block = (id, pattern, extra = {}) => ({ id, pattern, type: "block", active: true, ...extra });
const build = (stored) => {
  const { rules, owners, invalid } = buildUserRules(stored);
  return { rules: rules.slice(PRODUCT_SURFACE_DOMAINS.length), owners, invalid };
};

describe("checkCustomRule", () => {
  test("returns the rule with its pattern written for Chrome", () => {
    expect(checkCustomRule(block("a", "||bücher.example^")).rule.pattern).toBe(
      "||xn--bcher-kva.example^",
    );
  });

  test.each([
    [block("a", "||*bad^"), "Remove the *"],
    [{ ...block("a", "||a.test^"), type: "delete" }, "block, allow, or redirect"],
    [{ ...block("a", "||a.test^"), type: "redirect" }, "http:// or https://"],
    [null, "damaged"],
  ])("says why %j cannot be used", (rule, reason) => {
    expect(checkCustomRule(rule).reason).toContain(reason);
  });
});

describe("buildUserRules", () => {
  test("puts the product safeguards first, with ids from 2000", () => {
    const { rules } = buildUserRules({});
    expect(rules).toHaveLength(PRODUCT_SURFACE_DOMAINS.length);
    expect(rules[0].id).toBe(2000);
    expect(new Set(rules.map(({ id }) => id)).size).toBe(rules.length);
  });

  test("pauses a site with one rule for pages and one for other requests", () => {
    const { rules } = build({ allowlist: ["news.test", "not a site"] });
    expect(rules.map(({ action }) => action.type)).toEqual(["allowAllRequests", "allow"]);
    expect(rules[0].condition.requestDomains).toEqual(["news.test"]);
    expect(rules[1].condition.initiatorDomains).toEqual(["news.test"]);
  });

  test("builds each kind of custom rule and remembers whose it is", () => {
    const { rules, owners } = build({
      customRules: [
        block("b", "||b.test^"),
        block("a", "||a.test^", { type: "allow" }),
        block("r", "||r.test^", { type: "redirect", redirectUrl: "https://to.test/" }),
        block("off", "||off.test^", { active: false }),
      ],
    });
    expect(rules.map(({ priority, action }) => [priority, action.type])).toEqual([
      [RULE_PRIORITY.customBlock, "block"],
      [RULE_PRIORITY.customAllow, "allow"],
      [RULE_PRIORITY.customRedirect, "redirect"],
    ]);
    expect(rules.map(({ id }) => owners.get(id))).toEqual(["b", "a", "r"]);
  });

  test("leaves out rules that cannot work and says why", () => {
    const { rules, invalid } = build({
      customRules: [
        block("good", "||bücher.example^"),
        block("bad", "||*bad^"),
        block("off", "||*off^", { active: false }),
        "text",
      ],
    });
    expect(rules.map(({ condition }) => condition.urlFilter)).toEqual(["||xn--bcher-kva.example^"]);
    expect(invalid.map(({ id }) => id)).toEqual(["bad", "off", undefined]);
    expect(invalid[0].reason).toContain("Remove the *");
  });
});
