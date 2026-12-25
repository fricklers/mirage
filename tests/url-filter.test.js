import { describe, expect, test } from "bun:test";

import { normalizeUrlFilter } from "../lib/url-filter.js";

describe("normalizeUrlFilter", () => {
  test.each([
    ["||ads.example.com^", "||ads.example.com^"],
    ["  ||example.com^  ", "||example.com^"],
    ["/banner/*.gif", "/banner/*.gif"],
    ["|https://example.com/ad?x=1", "|https://example.com/ad?x=1"],
    ["Ads.Example.com", "Ads.Example.com"],
  ])("keeps %s", (pattern, expected) => {
    expect(normalizeUrlFilter(pattern)).toEqual({ urlFilter: expected });
  });

  test.each([
    ["||bücher.example^", "||xn--bcher-kva.example^"],
    ["||BÜCHER.example^", "||xn--bcher-kva.example^"],
    ["||ads.bücher.example/x", "||ads.xn--bcher-kva.example/x"],
    ["|https://bücher.example:8080/", "|https://xn--bcher-kva.example:8080/"],
    ["https://例え.テスト/", "https://xn--r8jz45g.xn--zckzah/"],
    ["||ads.*.bücher.example^", "||ads.*.xn--bcher-kva.example^"],
    ["||пример.рф^", "||xn--e1afmkfd.xn--p1ai^"],
  ])("writes the site name in %s the way Chrome matches it", (pattern, expected) => {
    expect(normalizeUrlFilter(pattern)).toEqual({ urlFilter: expected });
  });

  test.each([
    ["||example.com/größe", "||example.com/gr%C3%B6%C3%9Fe"],
    ["/werbung-für-dich/", "/werbung-f%C3%BCr-dich/"],
    ["&city=zürich", "&city=z%C3%BCrich"],
    ["||example.com^*?q=日本", "||example.com^*?q=%E6%97%A5%E6%9C%AC"],
    ["||bücher.example/größe", "||xn--bcher-kva.example/gr%C3%B6%C3%9Fe"],
    ["/ad-😀.png", "/ad-%F0%9F%98%80.png"],
  ])("percent-encodes the rest of the address in %s", (pattern, expected) => {
    expect(normalizeUrlFilter(pattern)).toEqual({ urlFilter: expected });
  });

  test.each([
    [undefined, "Enter an address pattern"],
    ["   ", "Enter an address pattern"],
    ["a".repeat(501), "500 characters"],
    [`/${"ü".repeat(100)}`, "500 characters"],
    ["||*example.com^", "Remove the * after ||"],
    ["||bad<script>^", "Remove"],
    ["||bad\u007fdomain^", "Remove"],
    ["||bad\ndomain^", "Remove"],
    ["||büch*.example^", "whole name"],
    ["bücher.example^", "Start the pattern with ||"],
    ["^bücher.example^", "Start the pattern with ||"],
    ["||ü\u0000.example^", "Remove"],
    ["/bad\ud800", "Remove"],
    [`||${"ü".repeat(80)}.example^`, "not a valid site name"],
  ])("refuses %j and says what to change", (pattern, reason) => {
    const answer = normalizeUrlFilter(pattern);
    expect(answer.urlFilter).toBeUndefined();
    expect(answer.reason).toContain(reason);
  });
});
