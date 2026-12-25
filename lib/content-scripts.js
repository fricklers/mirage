import { MAX_EXCLUDE_DOMAINS } from "./dnr-limits.js";
import { compatibilityDomains } from "./product-surfaces.js";
import { isValidSite, siteToMatchPatterns } from "./site-policy.js";

export const CONSENT_SCRIPT_FILES = Object.freeze([
  "content/state-machine.js",
  "content/consent-selectors.js",
  "content/consent-labels.js",
  "content/consent-providers.js",
  "content/consent-detection.js",
  "content/consent-tracking.js",
  "content/consent-actions.js",
  "content/consent-preferences.js",
  "content/consent-lifecycle.js",
]);

const SOURCEPOINT_FRAME_FILES = Object.freeze([
  "content/state-machine.js",
  "content/consent-labels.js",
  "content/sourcepoint-frame.js",
]);

const YOUTUBE_SITES = Object.freeze(["youtube.com", "youtube-nocookie.com"]);

function toPatterns(sites) {
  return sites.flatMap(siteToMatchPatterns);
}

function userPatterns(sites) {
  const listed = Array.isArray(sites) ? sites : [];
  return toPatterns(listed.slice(0, MAX_EXCLUDE_DOMAINS).filter(isValidSite));
}

export function buildContentScripts({
  allowlist,
  cookieAllowlist,
  compatibilityGroupsOff,
  active,
}) {
  if (active === false) return [];
  const compatibility = toPatterns(compatibilityDomains(compatibilityGroupsOff));
  const adExclude = [...compatibility, ...userPatterns(allowlist)];
  const cookieExclude = userPatterns(cookieAllowlist);

  return [
    {
      id: "mirage-cosmetic-css",
      matches: ["<all_urls>"],
      excludeMatches: adExclude,
      css: ["cosmetic.css"],
      runAt: "document_start",
      allFrames: true,
    },
    {
      id: "mirage-cosmetic-filters",
      matches: ["http://*/*", "https://*/*"],
      excludeMatches: compatibility,
      js: ["content/state-machine.js", "content/cosmetic.js"],
      runAt: "document_start",
      allFrames: true,
    },
    {
      id: "mirage-cookie-banners-css",
      matches: ["<all_urls>"],
      excludeMatches: cookieExclude,
      css: ["cookie-banners.css"],
      runAt: "document_start",
      allFrames: false,
    },
    {
      id: "mirage-anti-adblock",
      matches: ["<all_urls>"],
      excludeMatches: adExclude,
      js: ["content/anti-adblock.js"],
      runAt: "document_start",
      allFrames: true,
      world: "MAIN",
    },
    {
      id: "mirage-youtube-ads",
      matches: toPatterns(YOUTUBE_SITES),
      excludeMatches: adExclude,
      js: ["content/youtube-ads.js"],
      runAt: "document_start",
      allFrames: true,
      world: "MAIN",
    },
    {
      id: "mirage-consent",
      matches: ["<all_urls>"],
      excludeMatches: cookieExclude,
      js: [...CONSENT_SCRIPT_FILES],
      runAt: "document_end",
      allFrames: false,
    },
    {
      id: "mirage-sourcepoint-frame",
      matches: ["*://*/*?message_id=*", "*://*/*&message_id=*"],
      js: [...SOURCEPOINT_FRAME_FILES],
      runAt: "document_end",
      allFrames: true,
    },
  ];
}
