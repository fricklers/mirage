// Mirage Content Script — MAIN world injection
// Runs at document_start in the page's MAIN world (not isolated)
// so that patches to fetch/XHR/getComputedStyle affect page scripts.

(function () {
  "use strict";

  function replaceMethod(owner, name, value) {
    try {
      Object.defineProperty(owner, name, { value, writable: true, configurable: true });
    } catch {
      owner[name] = value;
    }
  }

  // ─── Anti-adblock compatibility: neutralize detection ─────────────────────
  //
  // We only synthesize responses for URLs that look like actual anti-adblock probes:
  // either the request goes to a known detection-service host, OR the request
  // is for a JS file whose basename matches a well-known anti-adblock script.
  //
  // CRITICAL: never substring-match generic words like "pagefair" or
  // "anti-adblock" against the full URL — that returns synthetic JSON for legit
  // Wikipedia/news/blog/search URLs that mention the topic.

  const DETECTION_HOSTS = new Set([
    "pagefair.com",
    "pagefair.net",
    "static.pagefair.com",
    "cdn.pagefair.com",
    "blockadblock.com",
    "detectadblock.com",
  ]);

  // Filenames (basename of URL path) that are well-known anti-adblock probes.
  const DETECTION_FILENAMES = new Set([
    "fuckadblock.js",
    "fuckadblock.min.js",
    "blockadblock.js",
    "blockadblock.min.js",
    "fab.js",
    "fab.min.js",
    "fab-detect.js",
    "detectadblock.js",
    "antiadblock.js",
    "anti-adblock.js",
    "adblock-detect.js",
    "adblock-detector.js",
    "adblock_detect.js",
    "adblock_detector.js",
    "adb-detect.js",
    "abdetect.js",
    "ad-block-check.js",
  ]);

  function isDetectionUrl(rawUrl) {
    if (typeof rawUrl !== "string" || rawUrl.length === 0) return false;
    let parsed;
    try {
      parsed = new URL(rawUrl, location.href);
    } catch {
      return false;
    }
    const host = parsed.hostname.toLowerCase();
    if (DETECTION_HOSTS.has(host)) return true;
    for (const h of DETECTION_HOSTS) {
      if (host.endsWith("." + h)) return true;
    }
    const path = parsed.pathname.toLowerCase();
    return DETECTION_FILENAMES.has(path.slice(path.lastIndexOf("/") + 1));
  }

  const SYNTHETIC_RESPONSE_BODY = JSON.stringify({
    blocked: false,
    adblock: false,
    detected: false,
  });

  // ─── Patch fetch ───────────────────────────────────────────────────────────

  const originalFetch = window.fetch;
  const patchedFetch = function (input, init) {
    let url = "";
    if (typeof input === "string") url = input;
    else if (input instanceof URL) url = input.href;
    else if (input && typeof input === "object" && input.url) url = input.url;

    if (isDetectionUrl(url)) {
      const signal = init?.signal || input?.signal;
      if (signal?.aborted) {
        return Promise.reject(new DOMException("The operation was aborted.", "AbortError"));
      }
      return Promise.resolve(
        new Response(SYNTHETIC_RESPONSE_BODY, {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      );
    }
    return originalFetch.apply(this, arguments);
  };
  replaceMethod(window, "fetch", patchedFetch);

  const originalXhrOpen = XMLHttpRequest.prototype.open;
  const SYNTHETIC_URL = `data:application/json,${encodeURIComponent(SYNTHETIC_RESPONSE_BODY)}`;
  replaceMethod(XMLHttpRequest.prototype, "open", function open(_method, url, ...rest) {
    if (!isDetectionUrl(String(url))) return originalXhrOpen.apply(this, arguments);
    return originalXhrOpen.call(this, "GET", SYNTHETIC_URL, ...rest);
  });

  // ─── Patch navigator.sendBeacon — suppress detection beacons ──────────────

  const originalBeacon = navigator.sendBeacon;
  if (typeof originalBeacon === "function") {
    const patchedBeacon = function (url, _data) {
      if (isDetectionUrl(String(url))) return true;
      return originalBeacon.apply(this, arguments);
    };
    replaceMethod(navigator, "sendBeacon", patchedBeacon);
  }

  // ─── getComputedStyle patch — clone values instead of Proxy ────────────────

  const BAIT_ID_RE = /^(ad|ads|advert|advertisement|google_ads|adsbox|ad-test|AdBlock)$/i;
  const BAIT_CLASS_RE =
    /(?:^|\s)(adsbox|ad-test|ad-placeholder|adbanner|ad-banner|adblock|adblocker|advertisement)(?:\s|$)/i;

  function isBaitElement(el) {
    if (!el) return false;
    if (el.id && BAIT_ID_RE.test(el.id)) return true;
    if (el.className && typeof el.className === "string" && BAIT_CLASS_RE.test(el.className))
      return true;
    return false;
  }

  const SPOOFED_PROPS = {
    display: "block",
    visibility: "visible",
    opacity: "1",
    height: "1px",
    width: "1px",
  };

  const originalGetComputedStyle = window.getComputedStyle;
  const patchedGCS = function (el, pseudoElt) {
    const style = originalGetComputedStyle.call(this, el, pseudoElt);

    if (isBaitElement(el)) {
      const syntheticStyle = Object.create(null);
      for (const key of Array.from(style)) {
        const spoofed = SPOOFED_PROPS[key];
        Object.defineProperty(syntheticStyle, key, {
          get: () => spoofed ?? style.getPropertyValue(key),
          enumerable: true,
          configurable: true,
        });
      }
      const methods = {
        getPropertyValue: (prop) => SPOOFED_PROPS[prop] ?? style.getPropertyValue(prop),
        length: style.length,
        item: (i) => style.item(i),
        getPropertyPriority: (prop) => style.getPropertyPriority(prop),
      };
      for (const [name, value] of Object.entries(methods)) {
        Object.defineProperty(syntheticStyle, name, { value, configurable: true });
      }
      return syntheticStyle;
    }
    return style;
  };
  replaceMethod(window, "getComputedStyle", patchedGCS);

  // ─── Anti-adblock wall bypass — narrow storage interception ────────────────

  const EXACT_DETECTION_KEYS = new Set([
    "adblock_detected",
    "adblocker_detected",
    "adblock",
    "adblocker",
    "ad_blocker_detected",
    "has_adblock",
    "hasAdBlock",
    "adBlockDetected",
    "adblockDetected",
    "isAdBlockActive",
    "isAdBlock",
    "adBlockEnabled",
    "adsBlocked",
    "fuckAdBlock",
    "fuckadblock",
    "blockAdBlock",
    "blockadblock",
    "adblock_active",
    "adblocker_active",
    "ad_block_detected",
    "adBlockerDetected",
    "ab_detected",
    "abDetected",
  ]);

  const originalStorageSetItem = Storage.prototype.setItem;
  replaceMethod(Storage.prototype, "setItem", function (k, _v) {
    if (typeof k === "string" && EXACT_DETECTION_KEYS.has(k)) return;
    return originalStorageSetItem.apply(this, arguments);
  });
})();
