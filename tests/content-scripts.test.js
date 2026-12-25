import { describe, expect, test } from "bun:test";

import { buildContentScripts } from "../lib/content-scripts.js";
import { PRODUCT_SURFACE_DOMAINS } from "../lib/product-surfaces.js";
import { CONSENT_API_PLATFORMS } from "../background/consent-api.js";
import { RELEASE_FILES } from "../scripts/release-files.mjs";
import {
  CSS_PATH,
  readConsentModules,
  readPreHiddenSelectors,
  renderConsentCss,
} from "../scripts/consent-css.mjs";

const byId = (settings) =>
  Object.fromEntries(buildContentScripts(settings).map((script) => [script.id, script]));

describe("content script registration", () => {
  test("registers nothing while protection is off", () => {
    expect(buildContentScripts({ active: false })).toEqual([]);
  });

  test("ships every registered file", () => {
    const files = buildContentScripts({}).flatMap(({ js = [], css = [] }) => [...js, ...css]);
    expect(files.length).toBeGreaterThan(10);
    expect(files.filter((file) => !RELEASE_FILES.includes(file))).toEqual([]);
  });

  test("keeps paused sites out of ad hiding and cookie exceptions out of consent", () => {
    const scripts = byId({ allowlist: ["paused.test"], cookieAllowlist: ["cookies.test"] });
    const paused = "*://paused.test/*";
    const cookies = "*://cookies.test/*";
    expect(scripts["mirage-cosmetic-css"].excludeMatches).toContain(paused);
    expect(scripts["mirage-cosmetic-css"].excludeMatches).not.toContain(cookies);
    expect(scripts["mirage-consent"].excludeMatches).toContain(cookies);
    expect(scripts["mirage-consent"].excludeMatches).not.toContain(paused);
    expect(scripts["mirage-cosmetic-css"].excludeMatches).toContain(
      `*://${PRODUCT_SURFACE_DOMAINS[0]}/*`,
    );
  });

  test("always states the exclusions, so an update can clear old ones", () => {
    for (const script of buildContentScripts({})) {
      if (script.id === "mirage-sourcepoint-frame") continue;
      expect(script.excludeMatches).toBeInstanceOf(Array);
    }
    expect(byId({})["mirage-consent"].excludeMatches).toEqual([]);
  });

  test("keeps the anti-adblock patches on sites with a cookie exception", () => {
    const scripts = byId({ allowlist: ["paused.test"], cookieAllowlist: ["cookies.test"] });
    expect(scripts["mirage-anti-adblock"].excludeMatches).toContain("*://paused.test/*");
    expect(scripts["mirage-anti-adblock"].excludeMatches).not.toContain("*://cookies.test/*");
  });
});

describe("YouTube video ads", () => {
  test("the script runs on YouTube and its embeds only, and a pause removes it", () => {
    const script = byId({ allowlist: ["youtube.com"] })["mirage-youtube-ads"];
    expect(script.matches).toEqual([
      "*://youtube.com/*",
      "*://*.youtube.com/*",
      "*://youtube-nocookie.com/*",
      "*://*.youtube-nocookie.com/*",
    ]);
    expect(script.excludeMatches).toContain("*://*.youtube.com/*");
  });
});

describe("consent platforms", () => {
  test("the page scripts and the service worker know the same reject APIs", async () => {
    const { providers } = await readConsentModules([
      "content/consent-selectors.js",
      "content/consent-providers.js",
    ]);
    const withApi = providers.PLATFORMS.filter(({ hasApi }) => hasApi).map(({ id }) => id);
    expect(withApi.toSorted()).toEqual(CONSENT_API_PLATFORMS.toSorted());
  });
});

describe("consent stylesheet", () => {
  test("hides exactly the selectors the consent scripts know", async () => {
    const css = await Bun.file(CSS_PATH).text();
    const listed = css
      .match(/:is\(([^]*?)\n\) \{/)[1]
      .split(",\n")
      .map((selector) => selector.trim());
    const selectors = await readPreHiddenSelectors();
    expect(listed).toEqual(selectors);
    expect(selectors.length).toBeGreaterThan(60);
    expect(renderConsentCss(css, selectors)).toBe(css);
    expect(renderConsentCss(css, [...selectors, ".new-banner"])).toContain("  .new-banner\n) {");
  });
});
