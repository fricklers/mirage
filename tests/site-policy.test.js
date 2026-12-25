import { describe, expect, test } from "bun:test";

import { buildContentScripts } from "../lib/content-scripts.js";
import { allowCookies, pauseSite, resumeSite } from "../lib/settings.js";
import { coveringSite, isValidSite, siteToMatchPatterns } from "../lib/site-policy.js";
import { buildUserRules } from "../lib/user-rules.js";

const ADDRESSES = ["localhost", "127.0.0.1", "192.168.1.10", "[::1]"];

describe("isValidSite", () => {
  test.each(["news.test", "app.localhost", "xn--bcher-kva.example", ...ADDRESSES])(
    "accepts %s",
    (site) => {
      expect(isValidSite(site)).toBe(true);
    },
  );

  test.each([
    "com",
    "intranet",
    "::1",
    "1.10",
    "256.1.1.1",
    "127.1",
    "[::0001]",
    "a b.test",
    "foo_bar.test",
    "http://news.test",
    "",
    null,
    7,
  ])("refuses %p", (site) => {
    expect(isValidSite(site)).toBe(false);
  });
});

describe("coveringSite", () => {
  test.each([
    ["news.test", ["news.test"], "news.test"],
    ["sports.news.test", ["shop.test", "news.test"], "news.test"],
    ["a.b.news.test", ["news.test", "b.news.test"], "b.news.test"],
    ["news.test.", ["news.test"], "news.test"],
    ["app.localhost", ["localhost"], "localhost"],
    ["127.0.0.1", ["127.0.0.1"], "127.0.0.1"],
    ["[::1]", ["[::1]"], "[::1]"],
  ])("%s in %j is covered by %s", (hostname, sites, entry) => {
    expect(coveringSite(hostname, sites)).toBe(entry);
  });

  test.each([
    ["xnews.test", ["news.test"]],
    ["news.test", ["sports.news.test"]],
    ["news.test", ["test", "com", "", null]],
    ["192.168.1.10", ["1.10", "168.1.10"]],
    ["news.test", undefined],
    [null, ["news.test"]],
  ])("%s in %j is not covered", (hostname, sites) => {
    expect(coveringSite(hostname, sites)).toBeNull();
  });
});

describe("what a site becomes in Chrome", () => {
  test("names match with their subdomains, IP addresses only themselves", () => {
    expect(siteToMatchPatterns("localhost")).toEqual(["*://localhost/*", "*://*.localhost/*"]);
    expect(siteToMatchPatterns("127.0.0.1")).toEqual(["*://127.0.0.1/*"]);
    expect(siteToMatchPatterns("[::1]")).toEqual(["*://[::1]/*"]);
  });

  test.each(ADDRESSES)("%s can be paused, resumed, and given a cookie exception", (domain) => {
    expect(pauseSite.reduce({}, { domain })).toEqual({ patch: { allowlist: [domain] } });
    expect(resumeSite.reduce({ allowlist: [domain, "news.test"] }, { domain })).toEqual({
      patch: { allowlist: ["news.test"] },
    });
    expect(allowCookies.reduce({}, { domain })).toEqual({ patch: { cookieAllowlist: [domain] } });

    const { rules } = buildUserRules({ allowlist: [domain] });
    expect(rules.some(({ condition }) => condition.requestDomains?.includes(domain))).toBe(true);
    const stylesheet = buildContentScripts({ allowlist: [domain] }).find(
      ({ id }) => id === "mirage-cosmetic-css",
    );
    expect(stylesheet.excludeMatches).toContain(`*://${domain}/*`);
  });
});
