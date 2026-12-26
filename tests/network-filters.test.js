import { describe, expect, test } from "bun:test";

import {
  DOMAINS_PER_FILTER_RULE,
  FIRST_FILTER_RULE_ID,
  MAX_FILTER_RULES,
} from "../lib/dnr-limits.js";
import { buildManagedFilterRules } from "../lib/filter-rules.js";
import {
  UNSAFE_TARGET,
  NETWORK_RULE_PRIORITY,
  compileNetworkFilter,
  isBroadException,
  parseNetworkFilters,
} from "../lib/network-filters.js";
import { assessFilterListUpdate, parseAbpList } from "../lib/parser.js";

describe("compileNetworkFilter", () => {
  test("preserves path, type, party, and site scope", () => {
    const rule = compileNetworkFilter(
      "||cdn.example.com/ads/$script,image,third-party,domain=news.com|~sports.news.com",
    );
    expect(rule).toEqual({
      priority: NETWORK_RULE_PRIORITY.block,
      action: { type: "block" },
      condition: {
        urlFilter: "||cdn.example.com/ads/",
        resourceTypes: ["script", "image"],
        domainType: "thirdParty",
        initiatorDomains: ["news.com"],
        excludedInitiatorDomains: ["sports.news.com"],
      },
    });
  });

  test("turns exceptions into allow rules that outrank blocks", () => {
    const rule = compileNetworkFilter("@@||tracker.example^$script,domain=shop.com");
    expect(rule.action.type).toBe("allow");
    expect(rule.priority).toBeGreaterThan(NETWORK_RULE_PRIORITY.block);
    expect(rule.condition.initiatorDomains).toEqual(["shop.com"]);
  });

  test("negated types never widen to main-frame navigation", () => {
    const { resourceTypes } = compileNetworkFilter("/banner-ads/*$~script").condition;
    expect(resourceTypes).not.toContain("script");
    expect(resourceTypes).not.toContain("main_frame");
    expect(resourceTypes).toContain("image");
  });

  test("keeps the supported types of a mixed popup rule", () => {
    const rule = compileNetworkFilter("||ads.example.com/go$popup,script");
    expect(rule.condition.resourceTypes).toEqual(["script"]);
  });

  test.each([
    "/ads[0-9]+/",
    "||ads.example.com^$popup",
    "||ads.example.com^$document",
    "||ads.example.com/a.js$redirect=noopjs",
    "||ads.example.com/a.js$unknown-option",
    "||ads.example.com/a.js$domain=google.*",
    "example.com##.ad",
    "example.com#%#//scriptlet('x')",
    "||*/ads.js",
    "||exämple.com/ads.js",
    "/a",
    "*$script",
    "||github.com^$image",
    "||co.uk^$script",
    "||com.ar^$script",
    "||com.ar/*",
    "||asn.au^$script",
    "||w*.com.ar^",
    "||kita.tokyo.jp^$script",
    "||sch.uk^$script",
    "*$domain=sch.uk",
    "/*.js",
    ".json$xmlhttprequest",
    "*$domain=com.ar",
    "/*.js$domain=github.com",
    "|https://$script,domain=shop.example|id.au",
    "/banner/ads.js$domain=com.ar",
    "*$domain=github.com",
    "|https://$domain=www.google.com",
    ".com.ar/",
    "://*.com.ar^",
    "|https://github.com/$script",
    "://github.com^$script",
    "github.com$script",
    "||git*.com^$script",
    "|https://$third-party",
    "http",
    "! comment",
    "",
  ])("rejects %p", (filter) => {
    expect(compileNetworkFilter(filter)).toBeNull();
  });
});

test("a broad rule on named sites is kept, and held where it covers a suffix or a critical site", () => {
  const skipped = (line) => {
    const reasons = [];
    compileNetworkFilter(line, (reason) => void reasons.push(reason));
    return reasons;
  };
  expect(skipped("*$script,domain=shop.example|shop.com.ar")).toEqual([]);
  expect(skipped("/banner/ads.js$domain=github.com")).toEqual([]);
  expect(skipped("*$domain=com.ar")).toEqual([UNSAFE_TARGET]);
  expect(skipped("*$domain=github.com")).toEqual([UNSAFE_TARGET]);
});

test("a scoped rule may name a critical domain when it covers only part of it", () => {
  for (const filter of [
    "||google.com/pagead/",
    "||github.com^$image,domain=shop.com",
    "@@||github.com^$image",
  ]) {
    expect(compileNetworkFilter(filter)).not.toBeNull();
  }
});

describe("filters that are not a plain whole-domain block", () => {
  test.each([
    ["||ads.example.com^$important", { urlFilter: "||ads.example.com^" }, "importantBlock"],
    ["|https://ads.example.com/", { urlFilter: "|https://ads.example.com/" }, "block"],
    [
      "|http://ads.example.com^$third-party",
      { urlFilter: "|http://ads.example.com^", domainType: "thirdParty" },
      "block",
    ],
  ])("%s keeps its scope and priority", (filter, condition, priority) => {
    const { blocked } = parseAbpList(filter);
    const [rule] = buildManagedFilterRules([
      { blocked, network: parseNetworkFilters(filter) },
    ]).networkRules;
    expect(blocked).toEqual([]);
    expect(rule.priority).toBe(NETWORK_RULE_PRIORITY[priority]);
    expect(rule.condition).toMatchObject(condition);
  });
});

describe("isBroadException", () => {
  test.each([
    "@@||ads.example^",
    "@@||ads.example^$third-party",
    "@@||ads.example^$script",
    "@@||ads.example",
    "@@||ads.example/*",
    "@@||ads.example^*/a",
    "@@||ads.*/banner/",
    "@@||ads.ex*ample.test^",
    "@@||ads.example*banner",
    "@@||ads.example:8443/",
    "@@||ads.example/*e*e*e*t",
    "@@||com.ar/banner/",
    "@@||ads.example^$domain=com.ar",
    "@@||ads.example^$domain=asn.au",
    "@@||ads.example^$domain=sch.uk",
    "@@||info^$script",
    "@@||co.uk/banner/",
    "@@|https://ads.example/banner/",
    "@@://ads",
    "@@/banner/ads.js",
    "@@||ads.example^$domain=~shop.example",
    "@@||ads.example^$domain=shop.example|co.uk",
  ])("%s is broad", (line) => {
    expect(isBroadException(line)).toBe(true);
  });

  test.each([
    "||ads.example^$script",
    "@@||ind.sh/view.php",
    "@@||ads.example/player.js",
    "@@||ads.example^*/player.js",
    "@@||ads.example^$~third-party",
    "@@||ads.*/events/$~third-party",
    "@@||ads.example^$domain=shop.example",
    "@@||shop.example^$generichide",
    "! @@||ads.example^",
  ])("%s is not", (line) => {
    expect(isBroadException(line)).toBe(false);
  });
});

describe("parseNetworkFilters", () => {
  test("splits a list with parseAbpList without losing or duplicating rules", () => {
    const text = [
      "||plain.example.com^",
      "||party.example.com^$third-party",
      "||path.example.com/ads.js",
      "||path.example.com/ads.js",
      "@@||plain.example.com^",
    ].join("\n");
    expect(parseAbpList(text).blocked).toEqual(["plain.example.com", "party.example.com"]);
    expect(parseNetworkFilters(text)).toEqual([
      "||path.example.com/ads.js",
      "@@||plain.example.com^",
    ]);
  });
});

describe("buildManagedFilterRules", () => {
  test("packs domains and assigns unique ids", () => {
    const blocked = Array.from({ length: 2500 }, (_, idx) => `d${idx}.example.com`);
    const built = buildManagedFilterRules([
      { blocked, exceptions: [], network: ["||a.example.com/x.js", "@@||b.example.com/y.js"] },
      { blocked, exceptions: [], network: ["||a.example.com/x.js"] },
    ]);
    expect(built.domainRules).toHaveLength(Math.ceil(2500 / DOMAINS_PER_FILTER_RULE));
    expect(built.domainRules.flatMap((rule) => rule.condition.requestDomains)).toEqual(blocked);
    expect(built.networkRules).toHaveLength(2);
    const ids = [...built.domainRules, ...built.networkRules].map((rule) => rule.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(Math.min(...ids)).toBe(FIRST_FILTER_RULE_ID);
  });

  test("drops blocks before exceptions when the budget runs out", () => {
    const network = Array.from({ length: 5 }, (_, idx) => `||x.example.com/${idx}.js`);
    const built = buildManagedFilterRules(
      [{ blocked: ["ads.example.com"], network: [...network, "@@||ok.example.com/a.js"] }],
      3,
    );
    expect(built.networkRules.map((rule) => rule.action.type)).toEqual(["allow", "block"]);
    expect(built.droppedNetworkRules).toBe(4);
  });

  test("never exceeds the managed rule budget", () => {
    const network = Array.from({ length: 40000 }, (_, idx) => `||x.example.com/${idx}.js`);
    const built = buildManagedFilterRules([{ blocked: ["ads.example.com"], network }]);
    expect(built.domainRules.length + built.networkRules.length).toBe(MAX_FILTER_RULES);
  });
});

test("update assessment holds a collapse in scoped rules", () => {
  const blocked = Array.from({ length: 30 }, (_, idx) => `d${idx}.example.com`);
  const result = assessFilterListUpdate(blocked, blocked, {
    previousNetworkCount: 1000,
    nextNetworkCount: 10,
  });
  expect(result.reasons).toEqual(["large-network-shrink"]);
});
