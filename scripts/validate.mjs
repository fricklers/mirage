#!/usr/bin/env bun
// Validates manifest.json + rules.json shape. Fails fast on CI.

import { resolve } from "node:path";
import { MINIMUM_CHROME_VERSION } from "../lib/dnr-limits.js";
import { MANAGED_FILTER_LISTS } from "../lib/managed-lists.js";
import { PRODUCT_SURFACE_GROUPS } from "../lib/product-surfaces.js";
import { CSS_PATH, readPreHiddenSelectors, renderConsentCss } from "./consent-css.mjs";

const root = resolve(import.meta.dir, "..");
const DISPLAY_NAME = "Mirage Ad Blocker";
const FIRST_PARTY_TELEMETRY_HOSTS = new Set([
  "player-telemetry.vimeo.com",
  "fresnel-events.vimeocdn.com",
]);

function fail(msg) {
  console.error(`✖ ${msg}`);
  process.exit(1);
}
function ok(msg) {
  console.log(`✓ ${msg}`);
}
function sorted(values) {
  return [...values].sort();
}
function sameStringArray(a, b) {
  return (
    Array.isArray(a) &&
    a.length === b.length &&
    sorted(a).every((value, idx) => value === sorted(b)[idx])
  );
}

async function parseJson(path) {
  try {
    return await Bun.file(resolve(root, path)).json();
  } catch (err) {
    fail(`${path}: ${err.message}`);
  }
}

// ─── manifest.json ───────────────────────────────────────────
const manifest = await parseJson("manifest.json");
const packageJson = await parseJson("package.json");

if (manifest.manifest_version !== 3) fail("manifest.json: manifest_version must be 3");
if (manifest.name !== DISPLAY_NAME) {
  fail(`manifest.json: name must be "${DISPLAY_NAME}"`);
}
if (manifest.action?.default_title !== DISPLAY_NAME) {
  fail(`manifest.json: action.default_title must be "${DISPLAY_NAME}"`);
}
if (!/^\d+\.\d+\.\d+(\.\d+)?$/.test(manifest.version || ""))
  fail(`manifest.json: invalid version "${manifest.version}"`);
if (packageJson.version !== manifest.version) {
  fail(`package.json: version ${packageJson.version} must match manifest.json ${manifest.version}`);
}
if (typeof manifest.description !== "string" || manifest.description.length < 10)
  fail("manifest.json: description too short");
if (Number(manifest.minimum_chrome_version) !== MINIMUM_CHROME_VERSION) {
  fail(
    `manifest.json: minimum_chrome_version must be ${MINIMUM_CHROME_VERSION}, as in lib/dnr-limits.js`,
  );
}

const requiredIcons = ["16", "32", "48", "128"];
for (const size of requiredIcons) {
  if (!manifest.icons?.[size]) fail(`manifest.json: missing icons.${size}`);
}

if (!Array.isArray(manifest.permissions)) fail("manifest.json: permissions must be an array");

const knownPermissions = new Set([
  "declarativeNetRequest",
  "declarativeNetRequestWithHostAccess",
  "scripting",
  "alarms",
  "storage",
  "unlimitedStorage",
]);
for (const p of manifest.permissions) {
  if (!knownPermissions.has(p)) console.warn(`⚠ manifest.json: unknown permission "${p}"`);
}

ok(
  `manifest.json: ${manifest.name} v${manifest.version} (MV3, Chrome ${manifest.minimum_chrome_version}+)`,
);
ok("package.json: version matches manifest.json");

const optionsHtml = await Bun.file(resolve(root, "options.html")).text();
const popupHtml = await Bun.file(resolve(root, "popup.html")).text();
for (const [path, html] of [
  ["popup.html", popupHtml],
  ["options.html", optionsHtml],
]) {
  if (!html.includes(`<title>${DISPLAY_NAME}`)) {
    fail(`${path}: title must start with "${DISPLAY_NAME}"`);
  }
}
ok(`extension surfaces: display ${DISPLAY_NAME}`);

// ─── third-party notices ───────────────────────────────────
const thirdPartyNotices = await Bun.file(resolve(root, "THIRD_PARTY_NOTICES.md")).text();
for (const list of MANAGED_FILTER_LISTS) {
  if (!thirdPartyNotices.includes(list.name) || !thirdPartyNotices.includes(list.sourceUrl)) {
    fail(`THIRD_PARTY_NOTICES.md: missing ${list.name} attribution or source URL`);
  }
}
ok(`THIRD_PARTY_NOTICES.md: covers ${MANAGED_FILTER_LISTS.length} managed sources`);

const consentCss = await Bun.file(CSS_PATH).text();
if (consentCss !== renderConsentCss(consentCss, await readPreHiddenSelectors())) {
  fail("cookie-banners.css differs from content/consent-selectors.js; run: bun run consent:css");
}
ok("cookie-banners.css: same selectors as the consent scripts");

// ─── rules.json ─────────────────────────────────────────────
const rules = await parseJson("rules.json");

if (!Array.isArray(rules)) fail("rules.json: root must be an array");

const ids = new Set();
for (const [i, rule] of rules.entries()) {
  if (typeof rule?.id !== "number") fail(`rules.json: rule[${i}] missing numeric id`);
  if (ids.has(rule.id)) fail(`rules.json: duplicate id ${rule.id}`);
  ids.add(rule.id);
  if (typeof rule.priority !== "number") fail(`rules.json: rule[${i}] missing priority`);
  if (!rule.action?.type) fail(`rules.json: rule[${i}] missing action.type`);
  if (!rule.condition) fail(`rules.json: rule[${i}] missing condition`);
}

for (const rule of rules) {
  if (rule.id >= 2000)
    fail(`rules.json: static rule id ${rule.id} must be < 2000 (dynamic range starts at 2000)`);
}

for (const rule of rules) {
  const target = rule.condition.urlFilter?.match(/^\|\|[^/]+\^$/);
  if (rule.action.type === "block" && target && rule.condition.domainType !== "thirdParty") {
    const { hostname } = new URL(`https://${rule.condition.urlFilter.slice(2, -1)}`);
    if (!FIRST_PARTY_TELEMETRY_HOSTS.has(hostname)) {
      fail(`rules.json: rule ${rule.id} blocks ${hostname} on its own site; add domainType`);
    }
  }
}

ok(`rules.json: ${rules.length} static rules, all IDs unique and < 2000`);

const staticProductSurfaceScopes = [
  {
    urlFilter: "||doubleclick.net^",
    expected: PRODUCT_SURFACE_GROUPS.google,
  },
  {
    urlFilter: "||googlesyndication.com^",
    expected: PRODUCT_SURFACE_GROUPS.google,
  },
  {
    urlFilter: "||googleadservices.com^",
    expected: PRODUCT_SURFACE_GROUPS.google,
  },
  {
    urlFilter: "||googletagservices.com^",
    expected: PRODUCT_SURFACE_GROUPS.google,
  },
  {
    urlFilter: "||imasdk.googleapis.com^",
    expected: PRODUCT_SURFACE_GROUPS.google,
  },
  {
    urlFilter: "||outbrain.com^",
    expected: PRODUCT_SURFACE_GROUPS.outbrain,
  },
  {
    urlFilter: "||taboola.com^",
    expected: PRODUCT_SURFACE_GROUPS.taboola,
  },
  {
    urlFilter: "||connect.facebook.net^",
    expected: PRODUCT_SURFACE_GROUPS.meta,
  },
  {
    urlFilter: "||facebook.com/tr/",
    expected: PRODUCT_SURFACE_GROUPS.meta,
  },
  {
    urlFilter: "||clarity.ms^",
    expected: PRODUCT_SURFACE_GROUPS.microsoft,
  },
  {
    urlFilter: "||ads.twitter.com^",
    expected: PRODUCT_SURFACE_GROUPS.x,
  },
  {
    urlFilter: "||static.ads-twitter.com^",
    expected: PRODUCT_SURFACE_GROUPS.x,
  },
  {
    urlFilter: "||criteo.com^",
    expected: PRODUCT_SURFACE_GROUPS.criteo,
  },
];

for (const { urlFilter, expected } of staticProductSurfaceScopes) {
  const matching = rules.filter((rule) => rule.condition?.urlFilter === urlFilter);
  if (matching.length === 0) fail(`rules.json: missing scoped product-surface rule ${urlFilter}`);
  for (const rule of matching) {
    if (!sameStringArray(rule.condition.excludedInitiatorDomains, expected)) {
      fail(
        `rules.json: rule ${rule.id} ${urlFilter} excludedInitiatorDomains must match canonical product-surface group`,
      );
    }
  }
}

ok("rules.json: product-surface scoped exceptions match canonical groups");

// ─── declarative_net_request.rule_resources ────────────────
const resources = manifest.declarative_net_request?.rule_resources;
if (!Array.isArray(resources) || resources.length === 0) {
  fail("manifest.json: declarative_net_request.rule_resources missing");
}
for (const r of resources) {
  if (!r.id || !r.path) fail(`manifest.json: rule_resource entry missing id or path`);
}

ok(`manifest.json: references ${resources.length} rule resource(s)`);

console.log("\nAll validations passed.");
