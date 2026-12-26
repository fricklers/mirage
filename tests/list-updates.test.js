import { describe, expect, test } from "bun:test";

import {
  MAX_COSMETIC_FILTERS_PER_LIST,
  MAX_FILTER_RULES,
  MAX_NETWORK_FILTERS_PER_LIST,
} from "../lib/dnr-limits.js";
import { buildManagedFilterRules } from "../lib/filter-rules.js";
import { assessListUpdate, isAcceptanceCurrent, parseFilterList } from "../lib/list-updates.js";
import { MANAGED_FILTER_LISTS } from "../lib/managed-lists.js";

const parse = (...lines) => parseFilterList(["||kept.example^", ...lines].join("\n"));
const fixture = (id) => Bun.file(new URL(`fixtures/${id}.txt`, import.meta.url)).text();

describe("filters Mirage cannot represent exactly", () => {
  test.each([
    ["||ads.example^$csp=script-src 'none'", "unsupported option"],
    ["||ads.example^$popup", "unsupported option"],
    ["/ads[0-9]+/", "regular expression"],
    ["||*/ads.js", "unsupported pattern"],
    ["||ads.example/a.js$domain=shop.example|~google.*", "unsupported domain"],
    ["||ads.example/a.js$domain=shop.example|google.*", "unsupported domain"],
    ["@@||ads.example/a.js$domain=shop.example|google.*", "unsupported domain"],
    ["||ads.example^$denyallow=a.example|~b.example", "unsupported domain"],
    ["/a", "too broad"],
    ["shop.example,~127.0.0.1##.ad", "unsupported domain"],
    ["shop.example##.ad:upward(2)", "unsupported selector"],
    ["shop.example#$#body { color: red }", "unsupported selector"],
    ["@@||shop.example/a/*b$generichide", "unsupported hiding exception"],
    ["@@||shop.example/a^$elemhide", "unsupported hiding exception"],
    ["@@||shop.*/search?$ghide", "unsupported hiding exception"],
    ["@@://localhost/$ehide", "unsupported hiding exception"],
    ["@@$generichide,domain=shop.example", "unsupported hiding exception"],
    ["@@||shop.example^$generichide,domain=a.example", "unsupported hiding exception"],
  ])("%s is skipped and counted", (line, reason) => {
    const { blocked, network, cosmetic, skipped } = parse(line);
    expect([blocked, network, cosmetic]).toEqual([["kept.example"], [], []]);
    expect(skipped).toEqual({ [reason]: 1 });
  });

  test("a comment, a repeated line, and an accepted filter count as nothing", () => {
    const lines = ["! note", "", "||kept.example^", "##.ad", "##.ad", "@@||a.example^$generichide"];
    expect(parse(...lines).skipped).toEqual({});
  });
});

describe("assessListUpdate", () => {
  const minimum = { domains: 30, network: 2, cosmetic: 2 };
  const domains = (count) => Array.from({ length: count }, (_, i) => `||ad${i}.example^`);
  const list = (count, ...lines) => parseFilterList([...domains(count), ...lines].join("\n"));
  const rest = ["||a.example/ad.js", "||b.example/ad.js", "##.ad", "##.promo"];
  const reasons = (previous, next) => assessListUpdate(previous, next, minimum, 0).reasons;

  test("accepts a first copy that reaches every minimum", () => {
    expect(reasons(null, list(30, ...rest))).toEqual([]);
  });

  test("holds a first copy below a minimum", () => {
    expect(reasons(null, list(29, ...rest.slice(1, 3)))).toEqual([
      "too-few-domains",
      "too-few-network",
      "too-few-cosmetic",
    ]);
  });

  test.each(["||github.com^", "||co.uk^", "||com.ar^", "||go.jp^", "||sch.uk^"])(
    "holds %s, packed or scoped",
    (target) => {
      expect(reasons(null, list(30, ...rest, target))).toEqual(["unsafe-domains"]);
      expect(reasons(null, list(30, ...rest, `${target}$script`))).toEqual(["unsafe-rules"]);
    },
  );

  test("compares with the previous copy", () => {
    expect(reasons(list(200, ...rest), list(30, ...rest))).toEqual([
      "large-shrink",
      "large-removal",
    ]);
  });
});

describe("a new broad exception", () => {
  const minimum = { domains: 1, network: 0, cosmetic: 0 };
  const known = "@@||known.example^$script";
  const assess = (...lines) => assessListUpdate(parse(known), parse(known, ...lines), minimum, 0);

  test.each(["@@||ads.example^", "@@||ads.example^$third-party", "@@0.0.0.0 ads.example"])(
    "%s is held and named",
    (line) => {
      const { ok, reasons, broadExceptions } = assess(line);
      expect({ ok, reasons }).toEqual({ ok: false, reasons: ["broad-exceptions"] });
      expect(broadExceptions).toContain("@@||ads.example^");
    },
  );

  test("known and narrow ones are not held", () => {
    expect(assess("@@||ads.example/player.js", "@@||ads.example^$domain=a.example").ok).toBe(true);
  });

  test("a first copy and an accepted update may contain them", () => {
    const next = parse("! Accepted by Mirage: 2026-12-23", "@@||ads.example^");
    const now = Date.parse("2026-12-23T00:00:01Z");
    expect(assessListUpdate(null, parse("@@||ads.example^"), minimum, now).ok).toBe(true);
    expect(assessListUpdate(parse(), next, minimum, now).ok).toBe(true);
  });
});

describe("an update accepted by hand", () => {
  const minimum = { domains: 1, network: 0, cosmetic: 0 };
  const line = "! Accepted by Mirage: 2026-12-23";
  const now = Date.parse("2026-12-23T00:00:01Z");
  const previous = parse(...Array.from({ length: 100 }, (_, i) => `||ad${i}.example^`));
  const reasons = (limits, ...lines) =>
    assessListUpdate(previous, parse(line, ...lines), limits, now).reasons;

  test("is not compared with the previous copy", () => {
    expect(parse(line).acceptedOn).toBe("2026-12-23");
    expect(reasons(minimum)).toEqual([]);
  });

  test.each([
    ["2026-12-23", true],
    ["2026-12-09", true],
    ["2026-12-08", false],
    ["2026-12-24", false],
    ["2099-01-01", false],
    ["2000-01-01", false],
    ["2026-11-31", false],
    ["2026-13-01", false],
  ])("the date %s skips the comparison: %p", (date, isSkipped) => {
    const domains = (name, count) =>
      Array.from({ length: count }, (_, i) => `||${name}${i}.example^`);
    const stored = parse(...domains("old", 10000));
    const next = parse(`! Accepted by Mirage: ${date}`, ...domains("new", 2000));
    expect(assessListUpdate(stored, next, minimum, now).reasons).toEqual(
      isSkipped ? [] : ["large-shrink", "large-removal"],
    );
  });

  test("is judged by the day in UTC, up to the last second", () => {
    expect(isAcceptanceCurrent("2026-12-09", Date.parse("2026-12-23T23:59:59Z"))).toBe(true);
    expect(isAcceptanceCurrent("2026-12-09", Date.parse("2026-12-24T00:00:00Z"))).toBe(false);
    expect(isAcceptanceCurrent("2026-02-30", Date.parse("2026-03-03T00:00:00Z"))).toBe(false);
  });

  test("passes every other check like any update", () => {
    expect(reasons(minimum, "||github.com^")).toEqual(["unsafe-domains"]);
    expect(reasons(minimum, "||github.com^$script")).toEqual(["unsafe-rules"]);
    expect(reasons({ ...minimum, domains: 2 })).toEqual(["too-few-domains"]);
    expect(parse(line, "##body").cosmetic).toEqual([]);
  });
});

describe("the managed sources", () => {
  test.each([
    ["easylist", { "unsupported hiding exception": 4, "document root": 1 }],
    ["easyprivacy", { "unsupported domain": 1, "unsupported option": 1 }],
  ])("%s compiles within the limits and names what it skips", async (id, skipped) => {
    const list = parseFilterList(await fixture(id));
    expect(list.skipped).toEqual(skipped);
    expect(list.network.length).toBeLessThanOrEqual(MAX_NETWORK_FILTERS_PER_LIST);
    expect(list.cosmetic.length).toBeLessThanOrEqual(MAX_COSMETIC_FILTERS_PER_LIST);
  });

  test("fit in the rule budget together", async () => {
    const lists = await Promise.all(
      MANAGED_FILTER_LISTS.map(async ({ id }) => parseFilterList(await fixture(id))),
    );
    const { domainRules, networkRules, droppedNetworkRules } = buildManagedFilterRules(lists);
    expect(droppedNetworkRules).toBe(0);
    expect(domainRules.length + networkRules.length).toBeLessThanOrEqual(MAX_FILTER_RULES);
    expect(networkRules.length).toBeGreaterThan(0);
  });
});
