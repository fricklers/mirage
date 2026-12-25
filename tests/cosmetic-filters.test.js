import { describe, expect, test } from "bun:test";

import {
  buildCosmeticIndex,
  compileCosmeticFilter,
  createCosmeticMatcher,
  hostnameLookupKeys,
  parseCosmeticFilters,
  selectorsToCss,
} from "../lib/cosmetic-filters.js";
import { compileProceduralSelector, watchedAttributes } from "../lib/procedural-filters.js";

const filtersFor = (...lines) => createCosmeticMatcher(buildCosmeticIndex(lines));
const matcherFor = (...lines) => {
  const filters = filtersFor(...lines);
  return (hostname) => filters(hostname).css;
};

describe("compileCosmeticFilter", () => {
  test.each([
    "#?#div:has-text(Ad)",
    "example.com#?#div:has-text(/[/)",
    "example.com#?#:has-text(Ad)",
    "example.com#?#div:has-text(Ad).x",
    "example.com#?#div:not(:has-text(Ad))",
    "example.com#?#div:xpath(//a)",
    "example.com##div:-abp-has(.ad)",
    "example.com##+js(noop)",
    "example.com##^script",
    "example.com##.ad {height: 1px}",
    "example.com##.ad}body{background:url(//evil.example)",
    "example.com##.ad/*",
    'example.com##[title="ad]',
    "example.com##.ad:not(.x",
    "example.com##.ad\\",
    "example.com##",
    "##body",
    "##*",
    "example.com##.ad;@import url(//evil.example)",
    "example.com##@media print",
    "example.com##.ad, @page",
    "example.com##.ad]",
    "example.com##:root",
    "example.com##HTML",
    "example.com##html.dark > body",
    "example.com##.ad, body.page",
    "example.com##html:has(.ad)",
    "example.com##body:not(.app)",
    "example.com##:is(.ad, body)",
    "example.com##:where(html)",
    "example.com##\\62 ody",
    "example.com#?#body:has-text(Ad)",
    "example.com#?#.ad:has-text(/(a+)+$/)",
    "example.com#?#.ad:has-text(/(a|a)*b/)",
    "example.com#?#.ad:has-text(/.*a.*b/)",
    "example.com#?#.ad:has-text(/(a)\\1/)",
    `example.com#?#.ad:has-text(/${"a".repeat(501)}/)`,
    "192.0.2.1##.ad",
    "||ads.example.com^",
    "! note ##.ad",
  ])("rejects %p", (line) => {
    expect(compileCosmeticFilter(line)).toBeNull();
  });

  test("accepts escaped and structural selectors", () => {
    for (const line of [
      "##.sm\\:ad",
      "##.\\[\\@media\\]",
      "a.com##div:has(> .ad)",
      "a.com##[id='x,y'] > a",
      'a.com##[style="top:0;left:0"]',
      "a.com##body > .ad",
      "a.com##html body:not(.app) #ad",
      "a.com##.body",
      "a.com##.ad:not(body)",
    ]) {
      expect(compileCosmeticFilter(line)?.kind).toBe("hide");
    }
  });
});

describe("cosmetic matcher", () => {
  test("applies site rules to subdomains only", () => {
    const css = matcherFor("news.com##.slot");
    expect(css("www.news.com")).toContain(".slot");
    expect(css("othernews.com")).toBe("");
    expect(css("com.example")).toBe("");
  });

  test("honours exceptions without affecting other sites", () => {
    const css = matcherFor("##.ad", "##.promo", "shop.com#@#.ad", "~blog.com##.side");
    expect(css("shop.com")).not.toContain(".ad");
    expect(css("shop.com")).toContain(".promo");
    expect(css("news.com")).toContain(".ad");
    expect(css("blog.com")).not.toContain(".side");
  });

  test("honours generichide and elemhide exceptions", () => {
    const css = matcherFor(
      "##.ad",
      "a.com##.slot",
      "b.com##.slot",
      "@@||a.com^$generichide",
      "@@||b.com^$elemhide",
    );
    expect(css("a.com")).toBe(".slot{display:none!important}");
    expect(css("b.com")).toBe("");
  });

  test("limits a hiding exception with a path to addresses that start with it", () => {
    const filters = filtersFor(
      "##.ad",
      "engine.com##.slot",
      "@@||engine.com/search?$generichide",
      "@@||shop.com/Offers/$elemhide",
    );
    const css = (host, path) => filters(host, path).css;
    expect(css("www.engine.com", "/search?q=ad")).toBe(".slot{display:none!important}");
    expect(css("www.engine.com", "/maps/search?q=ad")).toContain(".ad");
    expect(css("www.engine.com", "/")).toContain(".ad");
    expect(css("shop.com", "/offers/1")).toBe("");
    expect(css("shop.com", "/cart")).toContain(".ad");
  });

  test("matches wildcard suffixes including second-level ones", () => {
    const css = matcherFor("amazon.*##.sponsored");
    expect(css("www.amazon.de")).toContain(".sponsored");
    expect(css("www.amazon.co.uk")).toContain(".sponsored");
    expect(css("amazon.example.com")).toBe("");
    expect(hostnameLookupKeys("www.google.com")).toContain("www.google.*");
  });

  test("isolates complex selectors so one invalid rule cannot drop others", () => {
    expect(selectorsToCss([".a", "#b", "div:bogus(.x)"])).toBe(
      ".a,#b{display:none!important}\ndiv:bogus(.x){display:none!important}",
    );
  });
});

test("parseCosmeticFilters deduplicates and ignores network rules", () => {
  expect(parseCosmeticFilters("##.ad\n##.ad\n||x.com^\n@@||a.com^$generichide")).toEqual([
    "##.ad",
    "@@||a.com^$generichide",
  ]);
});

describe("procedural filters", () => {
  test("compiles nested text conditions into steps", () => {
    const filters = filtersFor("shop.com#?#.card:has(> a span:has-text(/^Ad$/i)) > .body");
    expect(filters("www.shop.com").procedural).toEqual([
      [
        [
          { type: "css", selector: ".card" },
          {
            type: "has",
            alternatives: [
              [
                { type: "css", selector: "> a span" },
                { type: "regex", source: "^Ad$", flags: "i" },
              ],
            ],
          },
          { type: "css", selector: "> .body" },
        ],
      ],
    ]);
    expect(filters("other.com").procedural).toEqual([]);
  });

  test("splits alternatives without breaking text that contains commas", () => {
    const [plan] = filtersFor("a.com#?#.x:has-text(Ad, promoted), .y:has-text(Ad)")(
      "a.com",
    ).procedural;
    expect(plan).toHaveLength(2);
    expect(plan[0][1]).toEqual({ type: "text", value: "Ad, promoted" });
  });

  test("keeps native :has() rules in plain CSS", () => {
    const { css, procedural } = filtersFor("a.com#?#div:has(> .ad)")("a.com");
    expect(css).toBe("div:has(> .ad){display:none!important}");
    expect(procedural).toEqual([]);
  });

  test("hands a frame a bounded number of text rules", () => {
    const lines = Array.from({ length: 60 }, (_, i) => `a.com#?#.x${i}:has-text(Ad)`);
    expect(filtersFor(...lines)("a.com").procedural).toHaveLength(50);
  });

  test("honours exceptions", () => {
    const filters = filtersFor("a.com#?#.x:has-text(Ad)", "b.a.com#@#.x:has-text(Ad)");
    expect(filters("a.com").procedural).toHaveLength(1);
    expect(filters("b.a.com").procedural).toHaveLength(0);
  });
});

describe("watchedAttributes", () => {
  const attributes = (...selectors) => watchedAttributes(selectors.map(compileProceduralSelector));

  test.each([
    [".card:has-text(Ad)", ["class"]],
    ["#feed > div:has-text(Ad)", ["id"]],
    ["div:has-text(Ad)", []],
    ['[data-Kind="a.b #c [d]"]:has-text(Ad)', ["data-kind"]],
    ["[ href *= 'x' i ]:has-text(Ad)", ["href"]],
    [String.raw`a\.b[role]:has-text(.not #these [either])`, ["role"]],
    [".card:has(> span[title]:has-text(Ad)), [style]:has-text(Ad)", ["class", "title", "style"]],
    ["div:not(.kept):has-text(Ad) > .body", ["class"]],
  ])("%s depends on %j", (selector, expected) => {
    expect(attributes(selector)).toEqual(expected);
  });

  test("names an attribute of several rules once", () => {
    expect(attributes(".a:has-text(Ad)", ".b#c:has-text(Ad)")).toEqual(["class", "id"]);
  });
});
