import { describe, expect, test } from "bun:test";

import {
  FIRST_FILTER_RULE_ID,
  MAX_CUSTOM_RULES,
  MAX_EXCLUDE_DOMAINS,
  MAX_FILTER_RULES,
  MAX_TOTAL_DYNAMIC_RULES,
  MAX_USER_RULE_ID,
  MINIMUM_CHROME_VERSION,
  RESERVED_NON_FILTER_DYNAMIC_RULES,
} from "../lib/dnr-limits.js";
import { MANAGED_FILTER_LISTS } from "../lib/managed-lists.js";
import { PRODUCT_SURFACE_DOMAINS } from "../lib/product-surfaces.js";

describe("Chrome dynamic-rule budget", () => {
  test("targets Chrome 123 safe dynamic-rule limits", () => {
    expect(MINIMUM_CHROME_VERSION).toBe(123);
    expect(MAX_TOTAL_DYNAMIC_RULES).toBe(30000);
    expect(MAX_FILTER_RULES).toBe(29000);
    expect(MAX_FILTER_RULES + RESERVED_NON_FILTER_DYNAMIC_RULES).toBe(MAX_TOTAL_DYNAMIC_RULES);
  });

  test("reserves headroom for safeguards and user configuration", () => {
    const maximumNonFilterRules =
      PRODUCT_SURFACE_DOMAINS.length + MAX_EXCLUDE_DOMAINS * 2 + MAX_CUSTOM_RULES;
    expect(maximumNonFilterRules).toBeLessThanOrEqual(RESERVED_NON_FILTER_DYNAMIC_RULES);
  });

  test("keeps user and managed rule ID ranges separate", () => {
    expect(FIRST_FILTER_RULE_ID).toBeGreaterThan(MAX_USER_RULE_ID);
  });
});

describe("managed list publication metadata", () => {
  test("uses unique HTTPS sources and preserves attribution", () => {
    const ids = new Set();
    for (const list of MANAGED_FILTER_LISTS) {
      expect(ids.has(list.id)).toBe(false);
      ids.add(list.id);
      expect(list.sourceUrl.startsWith("https://")).toBe(true);
      expect(list.url).toBe(`https://updates.mirageblocker.com/${list.id}.txt`);
      expect(list.attribution.length).toBeGreaterThan(0);
      expect(list.license).toBeTruthy();
    }
  });
});
