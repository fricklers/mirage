(function () {
  "use strict";

  const { DIALOG_SELECTOR, TEXT_ENTRY_SELECTOR, UNNAMED_CONSENT_SELECTOR } =
    globalThis.mirageContent.selectors;
  const { controlKind } = globalThis.mirageContent.labels;
  const {
    MAX_BANNER_TEXT_LENGTH,
    containerRole,
    hasConsentName,
    hasFrame,
    isConsentCustomElement,
    isHiddenBySite,
    isPageLevelConsent,
    isPreHidden,
    isWholePage,
    mentionsCookieUse,
    describePrompt,
    promptElement,
    toPrompt,
  } = globalThis.mirageContent.detection;

  const WATCHED_CHANGES = {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ["class", "id", "style", "hidden", "open"],
  };

  const AREA_SELECTOR = `${DIALOG_SELECTOR}, ${UNNAMED_CONSENT_SELECTOR}`;

  const BAR_CONTROL_SELECTOR = 'button, [role="button"], input[type="button"]';

  const areas = new Set();

  const platformAreas = new Set();

  const barTexts = new Map();

  function roleOf(el) {
    if (isWholePage(el)) return "none";
    const role = hasConsentName(el) ? containerRole(el) : "none";
    return role === "none" && isConsentCustomElement(el) ? "named" : role;
  }

  function track(el) {
    if (areas.has(el)) return false;
    areas.add(el);
    return true;
  }

  function isInsidePlatform(el) {
    return [...platformAreas].some((area) => area !== el && area.contains(el));
  }

  function findCookieText(control) {
    for (let cur = control.parentElement; cur && !isWholePage(cur); cur = cur.parentElement) {
      const text = cur.textContent || "";
      if (text.length > MAX_BANNER_TEXT_LENGTH) return null;
      if (mentionsCookieUse(text)) return cur;
    }
    return null;
  }

  function scanNames(elements) {
    let found = false;
    for (let index = 0; index < elements.length; index++) {
      const el = elements[index];
      const role = roleOf(el);
      if (role !== "none") found = track(el) || found;
      if (role !== "platform") continue;
      platformAreas.add(el);
      index += el.querySelectorAll("*").length;
    }
    return found;
  }

  function scanBars(controls) {
    let found = false;
    for (const control of controls) {
      if (controlKind(control) !== "accept" || isInsidePlatform(control)) continue;
      const text = findCookieText(control);
      if (!text) continue;
      barTexts.set(control, text);
      found = true;
    }
    return found;
  }

  function withRoot(root, selector) {
    const inner = [...root.querySelectorAll(selector)];
    return root !== document && root.matches(selector) ? [root, ...inner] : inner;
  }

  function scan(root) {
    const all = root.querySelectorAll("*");
    const named = scanNames(root === document ? all : [root, ...all]);
    const unnamed = withRoot(root, AREA_SELECTOR).filter((el) => !isInsidePlatform(el));
    const added = unnamed.map(track).includes(true);
    const bars = scanBars(withRoot(root, BAR_CONTROL_SELECTOR));
    return named || added || bars;
  }

  function touches(target, includeAncestors) {
    return [...areas, ...barTexts.values()].some(
      (area) => area.contains(target) || (includeAncestors && target.contains(area)),
    );
  }

  function absorb({ type, target, attributeName, addedNodes }) {
    if (type === "attributes") {
      const isRenamed = attributeName === "class" || attributeName === "id";
      const isNew = isRenamed && roleOf(target) !== "none" && track(target);
      return isNew || touches(target, true);
    }
    if (touches(target, false)) {
      if (!isInsidePlatform(target)) addedNodes.forEach(scanAdded);
      return true;
    }
    return [...addedNodes].map(scanAdded).includes(true);
  }

  function scanAdded(node) {
    return node.nodeType === Node.ELEMENT_NODE && scan(node);
  }

  function absorbMutations(records) {
    return records.map(absorb).includes(true);
  }

  function startTracking() {
    if (isPageLevelConsent()) areas.add(document.body);
    else scan(document);
  }

  function forgetTracked() {
    areas.clear();
    platformAreas.clear();
    barTexts.clear();
  }

  function forgetRemoved() {
    for (const known of [areas, platformAreas, barTexts]) {
      for (const el of known.keys()) if (!el.isConnected) known.delete(el);
    }
  }

  function findFloatingBanner(el) {
    for (let cur = el; cur && cur !== document.body; cur = cur.parentElement) {
      const { position } = document.defaultView.getComputedStyle(cur);
      if (position === "fixed" || position === "sticky") return cur;
    }
    return null;
  }

  function findFloatingBars() {
    const bars = new Set();
    for (const control of barTexts.keys()) {
      if (control.offsetHeight === 0) continue;
      const bar = findFloatingBanner(control);
      const text = bar?.textContent || "";
      if (text.length > MAX_BANNER_TEXT_LENGTH || !mentionsCookieUse(text)) continue;
      if (!bar.querySelector(TEXT_ENTRY_SELECTOR)) bars.add(bar);
    }
    return [...bars];
  }

  function inDocumentOrder(a, b) {
    return a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
  }

  function findPrompts() {
    if (isPageLevelConsent()) return [describePrompt(document.body)];
    forgetRemoved();
    const prompts = [...areas].sort(inDocumentOrder).map(toPrompt).filter(Boolean);
    const isCovered = (bar) =>
      prompts.some(({ element }) => element.contains(bar) || bar.contains(element));
    const bars = findFloatingBars().filter((bar) => !isCovered(bar));
    return [
      ...prompts,
      ...bars.map((element) => ({ ...describePrompt(element), isUnnamedBar: true })),
    ];
  }

  function findPreHiddenAreas() {
    return [...areas]
      .map(promptElement)
      .filter(
        (el) =>
          el &&
          isPreHidden(el) &&
          !isHiddenBySite(el) &&
          (hasFrame({ element: el }) || (el.textContent || "").trim().length > 0),
      );
  }

  function hasProbablePrompt() {
    return barTexts.size > 0 || findPrompts().length > 0 || findPreHiddenAreas().length > 0;
  }

  globalThis.mirageContent.tracking = {
    WATCHED_CHANGES,
    absorbMutations,
    findFloatingBars,
    findPreHiddenAreas,
    findPrompts,
    forgetTracked,
    hasProbablePrompt,
    startTracking,
  };
})();
