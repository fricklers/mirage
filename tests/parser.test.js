import { describe, expect, test } from "bun:test";

import {
  VALID_RULE_TYPES,
  assessFilterListUpdate,
  domainToMatchPatterns,
  isBoolean,
  isLikelyFilterListContentType,
  isValidDomain,
  isValidHttpUrl,
  looksLikeFilterListText,
  mergeFilterListDomains,
  parseAbpList,
  sanitizeUrlFilter,
} from "../lib/parser.js";

// ─── isValidDomain ──────────────────────────────────────────────────────────

describe("isValidDomain", () => {
  test("accepts simple TLDs", () => {
    expect(isValidDomain("example.com")).toBe(true);
    expect(isValidDomain("a.io")).toBe(true);
    expect(isValidDomain("news.ycombinator.com")).toBe(true);
  });

  test("accepts multi-label domains and hyphens", () => {
    expect(isValidDomain("sub-domain.example.co.uk")).toBe(true);
    expect(isValidDomain("my-site-123.example.com")).toBe(true);
  });

  test("accepts browser-normalized domains with punycode TLDs", () => {
    expect(isValidDomain("example.xn--p1ai")).toBe(true);
    expect(isValidDomain("xn--e1afmkfd.xn--p1ai")).toBe(true);
  });

  test("rejects malformed punycode TLDs", () => {
    expect(isValidDomain("example.xn--")).toBe(false);
    expect(isValidDomain("example.xn---p1ai")).toBe(false);
  });

  test("rejects non-strings", () => {
    expect(isValidDomain(null)).toBe(false);
    expect(isValidDomain(undefined)).toBe(false);
    expect(isValidDomain(123)).toBe(false);
    expect(isValidDomain({})).toBe(false);
    expect(isValidDomain([])).toBe(false);
  });

  test("rejects empty and overly-long strings", () => {
    expect(isValidDomain("")).toBe(false);
    expect(isValidDomain("a".repeat(254) + ".com")).toBe(false);
  });

  test("rejects domains without a TLD", () => {
    expect(isValidDomain("localhost")).toBe(false);
    expect(isValidDomain("just-a-name")).toBe(false);
  });

  test("rejects domains with invalid characters", () => {
    expect(isValidDomain("bad domain.com")).toBe(false);
    expect(isValidDomain("bad_domain.com")).toBe(false);
    expect(isValidDomain("bad/path.com")).toBe(false);
    expect(isValidDomain("bad:port.com")).toBe(false);
  });

  test("rejects leading/trailing hyphens", () => {
    expect(isValidDomain("-example.com")).toBe(false);
    expect(isValidDomain("example-.com")).toBe(false);
  });

  test("rejects IP addresses (doesn't match TLD pattern)", () => {
    expect(isValidDomain("192.168.1.1")).toBe(false);
  });
});

// ─── isBoolean ──────────────────────────────────────────────────────────────

describe("isBoolean", () => {
  test("accepts true and false", () => {
    expect(isBoolean(true)).toBe(true);
    expect(isBoolean(false)).toBe(true);
  });

  test("rejects truthy/falsy non-booleans", () => {
    expect(isBoolean(0)).toBe(false);
    expect(isBoolean(1)).toBe(false);
    expect(isBoolean("")).toBe(false);
    expect(isBoolean("true")).toBe(false);
    expect(isBoolean(null)).toBe(false);
    expect(isBoolean(undefined)).toBe(false);
  });
});

// ─── sanitizeUrlFilter ──────────────────────────────────────────────────────

describe("sanitizeUrlFilter", () => {
  test("trims and returns a clean pattern", () => {
    expect(sanitizeUrlFilter("  ||example.com^  ")).toBe("||example.com^");
    expect(sanitizeUrlFilter("||ads.example.com^")).toBe("||ads.example.com^");
  });

  test("rejects non-strings", () => {
    expect(sanitizeUrlFilter(null)).toBe(null);
    expect(sanitizeUrlFilter(undefined)).toBe(null);
    expect(sanitizeUrlFilter(42)).toBe(null);
  });

  test("rejects empty strings and whitespace-only", () => {
    expect(sanitizeUrlFilter("")).toBe(null);
    expect(sanitizeUrlFilter("   ")).toBe(null);
  });

  test("rejects patterns longer than 500 chars", () => {
    expect(sanitizeUrlFilter("a".repeat(501))).toBe(null);
    expect(sanitizeUrlFilter("a".repeat(500))).toBe("a".repeat(500));
  });

  test("rejects patterns containing control characters", () => {
    expect(sanitizeUrlFilter("||bad\x00domain^")).toBe(null);
    expect(sanitizeUrlFilter("||bad\x1fdomain^")).toBe(null);
    expect(sanitizeUrlFilter("||bad\ndomain^")).toBe(null);
  });

  test("rejects patterns with HTML-injection-y characters", () => {
    expect(sanitizeUrlFilter("||bad<script>^")).toBe(null);
    expect(sanitizeUrlFilter("||bad>domain^")).toBe(null);
    expect(sanitizeUrlFilter('||bad"domain^')).toBe(null);
    expect(sanitizeUrlFilter("||bad{domain}^")).toBe(null);
    expect(sanitizeUrlFilter("||bad`domain^")).toBe(null);
    expect(sanitizeUrlFilter("||bad\\domain^")).toBe(null);
  });
});

// ─── isValidHttpUrl ─────────────────────────────────────────────────────────

describe("isValidHttpUrl", () => {
  test("accepts http and https URLs", () => {
    expect(isValidHttpUrl("http://example.com")).toBe(true);
    expect(isValidHttpUrl("https://example.com/path?q=1")).toBe(true);
  });

  test("rejects other schemes", () => {
    expect(isValidHttpUrl("javascript:alert(1)")).toBe(false);
    expect(isValidHttpUrl("data:text/plain,hi")).toBe(false);
    expect(isValidHttpUrl("file:///etc/passwd")).toBe(false);
    expect(isValidHttpUrl("ftp://example.com")).toBe(false);
  });

  test("rejects malformed URLs", () => {
    expect(isValidHttpUrl("not a url")).toBe(false);
    expect(isValidHttpUrl("://example.com")).toBe(false);
  });

  test("rejects non-strings and overly long strings", () => {
    expect(isValidHttpUrl(null)).toBe(false);
    expect(isValidHttpUrl(123)).toBe(false);
    expect(isValidHttpUrl("https://" + "a".repeat(3000) + ".com")).toBe(false);
  });
});

// ─── filter-list response helpers ───────────────────────────────────────────

describe("filter-list response helpers", () => {
  test("accept likely text filter-list content types", () => {
    expect(isLikelyFilterListContentType("text/plain; charset=utf-8")).toBe(true);
    expect(isLikelyFilterListContentType("application/octet-stream")).toBe(true);
    expect(isLikelyFilterListContentType("")).toBe(true);
    expect(isLikelyFilterListContentType(null)).toBe(true);
  });

  test("reject HTML content types and bodies", () => {
    expect(isLikelyFilterListContentType("text/html; charset=utf-8")).toBe(false);
    expect(isLikelyFilterListContentType("application/xhtml+xml")).toBe(false);
    expect(looksLikeFilterListText("<!doctype html><html></html>")).toBe(false);
    expect(looksLikeFilterListText("  <html><body>not a list</body></html>")).toBe(false);
    expect(looksLikeFilterListText("[Adblock Plus 2.0]\n||ads.example.com^")).toBe(true);
  });
});

// ─── domainToMatchPatterns ──────────────────────────────────────────────────

describe("domainToMatchPatterns", () => {
  test("builds host + subdomain match patterns", () => {
    expect(domainToMatchPatterns("example.com")).toEqual([
      "*://example.com/*",
      "*://*.example.com/*",
    ]);
  });
});

describe("constants", () => {
  test("VALID_RULE_TYPES contains the expected set", () => {
    for (const t of ["block", "allow", "redirect"]) {
      expect(VALID_RULE_TYPES.has(t)).toBe(true);
    }
    expect(VALID_RULE_TYPES.has("hide")).toBe(false);
    expect(VALID_RULE_TYPES.has("bogus")).toBe(false);
  });
});

// ─── parseAbpList ───────────────────────────────────────────────────────────

describe("parseAbpList", () => {
  test("returns empty arrays for empty or non-string input", () => {
    expect(parseAbpList("")).toEqual({ blocked: [], exceptions: [] });
    expect(parseAbpList(null)).toEqual({ blocked: [], exceptions: [] });
    expect(parseAbpList(undefined)).toEqual({ blocked: [], exceptions: [] });
  });

  test("parses standard domain-anchor rules", () => {
    const { blocked, exceptions } = parseAbpList("||ads.example.com^\n||tracker.net^");
    expect(blocked).toEqual(["ads.example.com", "tracker.net"]);
    expect(exceptions).toEqual([]);
  });

  test("treats ||domain (no ^) the same as ||domain^", () => {
    const { blocked } = parseAbpList("||ads.example.com");
    expect(blocked).toEqual(["ads.example.com"]);
  });

  test("skips path-scoped domain-anchor rules", () => {
    const { blocked } = parseAbpList("||example.com/ads/banner.js\n||keep.me^");
    expect(blocked).toEqual(["keep.me"]);
  });

  test("leaves URL-anchor rules to the network compiler", () => {
    const { blocked } = parseAbpList(
      "|https://ads.example.com/\n|https://ads.example.com/track\n||keep.me^",
    );
    expect(blocked).toEqual(["keep.me"]);
  });

  test("parses bare-host lines", () => {
    const { blocked } = parseAbpList("ads.example.com\ntracker.net");
    expect(blocked).toEqual(["ads.example.com", "tracker.net"]);
  });

  test("parses single-host hosts-file lines", () => {
    const { blocked } = parseAbpList("0.0.0.0 ads.example.com\n127.0.0.1 tracker.net");
    expect(blocked).toEqual(["ads.example.com", "tracker.net"]);
  });

  test("skips comments and headers", () => {
    const list = `
! Title: My Filter List
! Version: 1
[Adblock Plus 2.0]
||real-ad.com^
! another comment
||other-ad.com^
`;
    const { blocked } = parseAbpList(list);
    expect(blocked).toEqual(["real-ad.com", "other-ad.com"]);
  });

  test("captures exception rules separately", () => {
    const { blocked, exceptions } = parseAbpList("||ads.com^\n@@||good.com^\n@@||okay.net^");
    expect(blocked).toEqual(["ads.com"]);
    expect(exceptions).toEqual(["good.com", "okay.net"]);
  });

  test("accepts third-party host-only modifiers", () => {
    const { blocked } = parseAbpList("||ads.example.com^$third-party");
    expect(blocked).toEqual(["ads.example.com"]);
  });

  test("skips unsupported modifiers instead of widening their scope", () => {
    const list = [
      "||tracker.net^$domain=a.com|b.com",
      "||pixel.co^$script,image",
      "||keep.me^",
    ].join("\n");
    const { blocked } = parseAbpList(list);
    expect(blocked).toEqual(["keep.me"]);
  });

  test("drops rules with unsupported modifiers", () => {
    const list = [
      "||ads.example.com^$csp=default-src 'self'",
      "||tracker.net^$redirect=noop.js",
      "||pixel.co^$rewrite=abp-resource:noopjs",
      "||query.com^$removeparam=utm_source",
      "||replace.io^$replace=/foo/bar/",
      "||disabled.net^$badfilter",
      "||keep.me^",
    ].join("\n");
    const { blocked } = parseAbpList(list);
    expect(blocked).toEqual(["keep.me"]);
  });

  test("skips element-hiding rules (##, #@#, #?#, #$#)", () => {
    const list = [
      "example.com##.ad-banner",
      "example.com#@#.whitelisted-ad",
      "example.com#?#:has(.ad)",
      "example.com#$#+js(aopr)",
      "||real-ad.com^",
    ].join("\n");
    const { blocked } = parseAbpList(list);
    expect(blocked).toEqual(["real-ad.com"]);
  });

  test("skips regex rules", () => {
    const { blocked } = parseAbpList("/ads[0-9]+.js/\n||real-ad.com^");
    expect(blocked).toEqual(["real-ad.com"]);
  });

  test("deduplicates repeated domains", () => {
    const { blocked } = parseAbpList("||ads.com^\n||ads.com^\n||ads.com");
    expect(blocked).toEqual(["ads.com"]);
  });

  test("lowercases hostnames", () => {
    const { blocked } = parseAbpList("||ADS.EXAMPLE.COM^\n||Tracker.Net^");
    expect(blocked).toEqual(["ads.example.com", "tracker.net"]);
  });

  test("drops entries that don't look like valid domains", () => {
    const list = ["||not_a_domain^", "||just-word^", "||.com^", "||real.com^"].join("\n");
    const { blocked } = parseAbpList(list);
    expect(blocked).toEqual(["real.com"]);
  });

  test("parses a mixed real-world-ish list", () => {
    const list = `
[Adblock Plus 3.0]
! Title: Mixed
! Homepage: https://example.org
||doubleclick.net^
||googlesyndication.com^$third-party
|http://www.google-analytics.com/
||ads-with-path.com/track.js
facebook.com##.feed-ad
@@||good-site.com^
/^https?:\\/\\/regex-rule/
||bad-modifier.com^$redirect=noop.js
example.net
`;
    const { blocked, exceptions } = parseAbpList(list);
    expect(blocked).toEqual(["doubleclick.net", "googlesyndication.com", "example.net"]);
    expect(exceptions).toEqual(["good-site.com"]);
  });

  test("handles CRLF line endings", () => {
    const { blocked } = parseAbpList("||a.com^\r\n||b.com^\r\n");
    expect(blocked).toEqual(["a.com", "b.com"]);
  });

  test("skips malformed domain anchors", () => {
    const list = ["||^", "||.com^", "||^$third-party", "||keep.me^"].join("\n");
    const { blocked } = parseAbpList(list);
    expect(blocked).toEqual(["keep.me"]);
  });

  test("skips exception rules with no host (@@$modifier)", () => {
    const { blocked, exceptions } = parseAbpList("@@$domain=foo.com\n||block.me^");
    expect(blocked).toEqual(["block.me"]);
    expect(exceptions).toEqual([]);
  });

  test("rejects domains over the 253-character limit", () => {
    const tooLong = "a".repeat(250) + ".com";
    expect(tooLong.length).toBeGreaterThan(253);
    const { blocked } = parseAbpList(`||${tooLong}^\n||keep.me^`);
    expect(blocked).toEqual(["keep.me"]);
  });

  test("handles UTF-8 BOM on the first line (stripped by trim)", () => {
    const { blocked } = parseAbpList("﻿||leading-bom.com^\n||after-bom.com^");
    expect(blocked).toEqual(["leading-bom.com", "after-bom.com"]);
  });

  test("skips URL anchors with non-HTTP schemes", () => {
    const { blocked } = parseAbpList("|ws://a.com/\n|file:///etc/passwd\n||keep.me^");
    // Current implementation only recognises |http(s), so ws:// and file:// fall through
    // and are tried against the bare-host regex (which rejects them). This documents
    // the behavior so future changes don't accidentally start matching ws://.
    expect(blocked).toEqual(["keep.me"]);
  });

  test("skips bare-host lines with stray tokens", () => {
    const { blocked } = parseAbpList("example.com extra stuff\n||keep.me^");
    expect(blocked).toEqual(["keep.me"]);
  });

  test("skips lines containing both cosmetic and network markers", () => {
    const { blocked } = parseAbpList("example.com##||bad\n||keep.me^");
    expect(blocked).toEqual(["keep.me"]);
  });

  test("skips scoped modifier rules regardless of modifier values", () => {
    const list = [
      "||ads.example.com^$domain=redirect-me.com",
      "||tracker.net^$domain=csp-service.com|replace-all.io",
      "||genuine-redirect.com^$redirect=noop.js",
      "||keep.me^",
    ].join("\n");
    const { blocked } = parseAbpList(list);
    expect(blocked).toEqual(["keep.me"]);
  });

  test("skips negated modifiers like ~third-party", () => {
    const { blocked } = parseAbpList("||ads.example.com^$~third-party");
    expect(blocked).toEqual([]);
  });

  test("skips wildcard host patterns", () => {
    const { blocked } = parseAbpList("||*.example.com^\n||keep.me^");
    expect(blocked).toEqual(["keep.me"]);
  });
});

// ─── mergeFilterListDomains ─────────────────────────────────────────────────

describe("mergeFilterListDomains", () => {
  test("round-robins across lists instead of letting the first list consume the cap", () => {
    const merged = mergeFilterListDomains(
      [
        { blocked: ["a.com", "b.com", "c.com"], exceptions: [] },
        { blocked: ["x.com", "y.com", "z.com"], exceptions: [] },
      ],
      4,
    );
    expect(merged).toEqual(["a.com", "x.com", "b.com", "y.com"]);
  });

  test("deduplicates, and applies an exception to every list", () => {
    const merged = mergeFilterListDomains(
      [
        { blocked: ["ads.com", "tracker.com"], exceptions: ["shared.com"] },
        { blocked: ["ads.com", "shared.com", "pixel.net"], exceptions: [] },
      ],
      10,
    );
    expect(merged).toEqual(["ads.com", "pixel.net", "tracker.com"]);
  });

  test("applies a list's own exceptions before merging", () => {
    const merged = mergeFilterListDomains(
      [
        { blocked: ["ads.com", "shared.com"], exceptions: ["shared.com"] },
        { blocked: ["pixel.net"], exceptions: [] },
      ],
      10,
    );
    expect(merged).toEqual(["ads.com", "pixel.net"]);
  });

  test("rejects invalid cache entries", () => {
    const merged = mergeFilterListDomains(
      [{ blocked: ["bad_domain.com", "Valid.com", 42], exceptions: [] }],
      10,
    );
    expect(merged).toEqual(["valid.com"]);
  });
});

// ─── filter-list update safety ──────────────────────────────────────────────

describe("filter-list update safety", () => {
  const unsafe = (domains) => assessFilterListUpdate([], domains).unsafeDomains;

  test("reports broad and critical domains as unsafe", () => {
    expect(unsafe(["com.ar", "or.jp", "ind.sh", "ads.com.ar"])).toEqual(["com.ar", "or.jp"]);
    expect(unsafe(["co.uk", "tracker.example.com", "github.com"])).toEqual(["co.uk", "github.com"]);
  });

  test("reports major sites but not their ad and tracking hosts as unsafe", () => {
    expect(
      unsafe([
        "google.com",
        "www.youtube.com",
        "cloudfront.net",
        "adservice.google.com",
        "d111111abcdef8.cloudfront.net",
      ]),
    ).toEqual(["google.com", "www.youtube.com", "cloudfront.net"]);
  });

  test("accepts a normal incremental update", () => {
    const previous = Array.from({ length: 30 }, (_, i) => `ad${i}.example.com`);
    const assessment = assessFilterListUpdate(previous, [...previous, "new.example.com"]);
    expect(assessment.ok).toBe(true);
    expect(assessment.addedCount).toBe(1);
    expect(assessment.removedCount).toBe(0);
  });

  test("rejects near-empty updates after an existing baseline", () => {
    const previous = Array.from({ length: 100 }, (_, i) => `old-${i}.example.com`);
    const assessment = assessFilterListUpdate(previous, ["one.example.com"]);
    expect(assessment.ok).toBe(false);
    expect(assessment.reasons).toContain("large-shrink");
    expect(assessment.reasons).toContain("large-removal");
  });

  test("uses total source counts for growth checks when stored snapshots are capped", () => {
    const previous = Array.from({ length: 3000 }, (_, i) => `old-${i}.example.com`);
    const next = Array.from({ length: 3000 }, (_, i) => `new-${i}.example.com`);
    const assessment = assessFilterListUpdate(previous, next, {
      previousTotal: 10000,
      nextTotal: 50000,
    });
    expect(assessment.ok).toBe(false);
    expect(assessment.reasons).toContain("large-growth");
  });

  test("rejects unsafe domains even on first sync", () => {
    const assessment = assessFilterListUpdate([], ["ads.example.com", "co.uk"]);
    expect(assessment.ok).toBe(false);
    expect(assessment.reasons).toContain("unsafe-domains");
    expect(assessment.unsafeDomains).toEqual(["co.uk"]);
  });
});
