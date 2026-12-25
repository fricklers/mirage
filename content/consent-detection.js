(function () {
  "use strict";

  const {
    ACTION_SELECTOR,
    CONSENT_CONTAINER_SELECTOR,
    CONSENT_NAME_HINT_RE,
    CONTROL_SELECTOR,
    COOKIE_PROMPT_NAME_RE,
    COOKIE_PROMPT_TAG_RE,
    CUSTOM_ELEMENT_CONSENT_TAG_RE,
    DIALOG_SELECTOR,
    LABELLED_MANAGE_SELECTOR,
    NAMED_MANAGE_SELECTOR,
    PLATFORM_CONTAINER_SELECTOR,
    PLATFORM_MANAGE_SELECTORS,
    PLATFORM_REJECT_SELECTORS,
    PRE_HIDDEN_SELECTOR,
    SWITCH_SELECTOR,
    TEXT_ENTRY_SELECTOR,
  } = globalThis.mirageContent.selectors;
  const { controlKind, describeControl } = globalThis.mirageContent.labels;
  const { platformOf } = globalThis.mirageContent.providers;

  function isWholePage(el) {
    return el === document.body || el === document.documentElement;
  }

  function closestInPage(el, selector) {
    const match = el?.closest?.(selector);
    return match && !isWholePage(match) ? match : null;
  }

  function hasLayout(el) {
    return (el.offsetWidth > 0 && el.offsetHeight > 0) || el.offsetParent !== null;
  }

  function isPreHidden(el) {
    // cookie-banners.css intentionally pre-hides these containers at
    // document_start. Treat their descendants as actionable so the fallback
    // can still click Reject instead of merely making the banner invisible.
    return Boolean(closestInPage(el, PRE_HIDDEN_SELECTOR));
  }

  function visibilityWithin(container) {
    let preHidden;
    return (el) => hasLayout(el) || (preHidden ??= isPreHidden(container));
  }

  function isVisible(el) {
    return hasLayout(el) || isPreHidden(el);
  }

  const HIDDEN_CLASS_RE =
    /(?:^|\s)(?:hidden|cc-invisible|cky-hide|ot-hide|cookie-notice-hidden|[\w-]+--hidden)(?:\s|$)/;

  const HIDING_CLASS_RE =
    /^(?!(?:.*[-_:])?(?:overflow|backface|scrollbar)[-_])(?:.*[-_])?(?:hide|hidden|invisible|closed|dismissed)$/i;

  function classNames(el) {
    return (el.getAttribute("class") || "").split(/\s+/).filter(Boolean);
  }

  function gainedHidingClass({ element, classesBefore }) {
    return classNames(element).some(
      (name) => HIDING_CLASS_RE.test(name) && !classesBefore.includes(name),
    );
  }

  function isCollapsedBySite(el) {
    for (let cur = el; cur; cur = cur.parentElement) {
      const { display } = document.defaultView.getComputedStyle(cur);
      if (display === "none" && !cur.matches(PRE_HIDDEN_SELECTOR)) return true;
    }
    return false;
  }

  function isHiddenBySite(el) {
    if (el.hidden === true || el.style?.display === "none") return true;
    if (HIDDEN_CLASS_RE.test(el.getAttribute("class") || "")) return true;
    return isCollapsedBySite(el.parentElement);
  }

  function isTransparent(el) {
    const { visibility, opacity } = document.defaultView.getComputedStyle(el);
    return visibility === "hidden" || opacity === "0";
  }

  const COOKIE_USE_CONTEXT_RE =
    /\buse[sd]?\b|\busing\b|\b(?:web ?)?sites?\b|privacy|consent|policy|browser|analytics|advertis|personali[sz]|preferen|settings|verwende|nutze|einsetz|webseite|einwillig|einstellung|datenschutz|utilis|utiliz|\busamos\b|\busiamo\b|\bsito\b|\bsitio\b|privacid|confidentialit|informativa|gebruik|używa|stron|prywatno|bruker|bruger|använd|webbplats|nettsted|websted|käyt|sivusto|použív|používa|stránk|kullan|gizlilik|site-ul|folos|webhely|használ|χρησιμοποι|использ|сайт|використ|使用|网站|網站|隐私|隱私|サイト|利用|プライバシー|사용|사이트|개인정보/i;

  const DEVICE_STORAGE_TEXT_RE = /\b(?:store|access)\b.{0,40}\binformation on (?:a|your) device/i;

  const SURVEYED_CHANGES = {
    subtree: true,
    childList: true,
    characterData: true,
    attributes: true,
    attributeFilter: ["id", "class", "role", "aria-label", "aria-labelledby", "value"],
  };

  const MAX_UNNAMED_PROMPT_TEXT_LENGTH = 4000;

  const MAX_REMEMBERED_TEXTS = 50;

  const MAX_REMEMBERED_NAMES = 5000;

  const COOKIE_TEXT_RE = /cookie|kakor|informasjonskaps|evästei|ciastecz|çerez|クッキー|쿠키/i;

  const MAX_BANNER_TEXT_LENGTH = 1500;

  // Page-level consent: the entire page IS the consent flow (no banner-shaped
  // container exists). Keep this to known vendor hosts; broad privacy.*, gdpr.*,
  // or cmp.* matching turns unrelated privacy dashboards into click targets.
  // On these hosts we treat <body> as the consent container so the generic
  // reject heuristic applies to visible buttons/forms on the consent page.
  const PAGE_LEVEL_CONSENT_HOSTS = new Set([
    "consent.google.com",
    "consent.youtube.com",
    "consent.yahoo.com",
    "guce.yahoo.com",
    "guce.oath.com",
  ]);

  function isPageLevelConsent() {
    return PAGE_LEVEL_CONSENT_HOSTS.has(location.hostname.toLowerCase());
  }

  function isTrustedContainer(el) {
    if (isPageLevelConsent() && isWholePage(el)) return true;
    return Boolean(closestInPage(el, PLATFORM_CONTAINER_SELECTOR));
  }

  function hasCookiePromptName(el) {
    if (el.localName.includes("-") && COOKIE_PROMPT_TAG_RE.test(el.localName)) return true;
    const names = `${el.getAttribute("id") || ""} ${el.getAttribute("class") || ""}`;
    return names.split(/\s+/).some((name) => COOKIE_PROMPT_NAME_RE.test(name));
  }

  const cookieUseByText = new Map();

  function mentionsCookieUse(text) {
    if (!cookieUseByText.has(text)) {
      if (cookieUseByText.size >= MAX_REMEMBERED_TEXTS) cookieUseByText.clear();
      cookieUseByText.set(
        text,
        DEVICE_STORAGE_TEXT_RE.test(text) ||
          (COOKIE_TEXT_RE.test(text) && COOKIE_USE_CONTEXT_RE.test(text)),
      );
    }
    return cookieUseByText.get(text);
  }

  function isConsentPrompt(el) {
    if (isTrustedContainer(el)) return true;
    const named = hasCookiePromptName(el);
    const text = el.textContent || "";
    if (!named) {
      if (el.querySelector(TEXT_ENTRY_SELECTOR)) return false;
      if (text.length > MAX_UNNAMED_PROMPT_TEXT_LENGTH && !el.matches(DIALOG_SELECTOR))
        return false;
    }
    const signs = [named, mentionsCookieUse(text), survey(el).offersChoice];
    return signs.filter(Boolean).length >= 2;
  }

  function hasConsentName(el) {
    return (
      CONSENT_NAME_HINT_RE.test(el.getAttribute("id") || "") ||
      CONSENT_NAME_HINT_RE.test(el.getAttribute("class") || "")
    );
  }

  function isConsentCustomElement(el) {
    return el.localName.includes("-") && CUSTOM_ELEMENT_CONSENT_TAG_RE.test(el.localName);
  }

  const containerRoles = new Map();

  function containerRole(el) {
    const name = [el.localName, el.getAttribute("id"), el.getAttribute("class")].join("|");
    if (!containerRoles.has(name)) {
      if (containerRoles.size >= MAX_REMEMBERED_NAMES) containerRoles.clear();
      const role = el.matches(PLATFORM_CONTAINER_SELECTOR) ? "platform" : "named";
      containerRoles.set(name, el.matches(CONSENT_CONTAINER_SELECTOR) ? role : "none");
    }
    return containerRoles.get(name);
  }

  let surveys = new WeakMap();

  const surveyObserver = new MutationObserver(() => {
    surveys = new WeakMap();
  });

  function forgetSurveys() {
    surveyObserver.disconnect();
    surveys = new WeakMap();
  }

  function survey(container) {
    if (!surveys.has(container)) {
      surveys.set(container, surveyControls(container));
      surveyObserver.observe(container, SURVEYED_CHANGES);
    }
    return surveys.get(container);
  }

  function surveyControls(container) {
    const controls = [...container.querySelectorAll(CONTROL_SELECTOR)].map((el) => ({
      el,
      ...describeControl(el),
    }));
    const kinds = new Set(controls.map(({ kind }) => kind));
    const elementsOfKind = (kind) =>
      controls.filter((control) => control.kind === kind).map(({ el }) => el);
    return {
      labelled: controls.filter(({ labelled }) => labelled).map(({ el }) => el),
      rejects: elementsOfKind("reject"),
      saves: elementsOfKind("save"),
      manages: findManageControls(container),
      offersChoice: ["accept", "reject", "manage"].filter((kind) => kinds.has(kind)).length >= 2,
      isPayOrConsent: isPayOrConsent(container, controls),
    };
  }

  function findManageControls(container) {
    const labelled = [...container.querySelectorAll(NAMED_MANAGE_SELECTOR)].filter(
      (el) => controlKind(el) === "manage" && el.matches(LABELLED_MANAGE_SELECTOR),
    );
    return [
      ...PLATFORM_MANAGE_SELECTORS.flatMap((selector) => [...container.querySelectorAll(selector)]),
      ...labelled,
    ];
  }

  function isAction(el) {
    return el.matches(ACTION_SELECTOR) && !el.matches(SWITCH_SELECTOR);
  }

  function isPayOrConsent(container, controls) {
    const platformRejects = isTrustedContainer(container)
      ? [...container.querySelectorAll(PLATFORM_REJECT_SELECTORS.join(", "))]
      : [];
    if (platformRejects.some((el) => describeControl(el).paid)) return true;
    const links = [...container.querySelectorAll("a")].map(describeControl);
    if ([...controls, ...links].some(({ paidRefusal }) => paidRefusal)) return true;
    const offersFreeReject =
      platformRejects.length > 0 || controls.some(({ kind }) => kind === "reject");
    return !offersFreeReject && controls.some(({ el, paid }) => paid && isAction(el));
  }

  function promptElement(area) {
    const platform = platformOf(area);
    if (!platform) return area;
    return [area, ...area.querySelectorAll(platform.prompt)].find(
      (el) => el.matches(platform.prompt) && !isHiddenBySite(el),
    );
  }

  function describePrompt(element, platform = null) {
    return { element, platform, classesBefore: classNames(element) };
  }

  function toPrompt(area) {
    const element = promptElement(area);
    if (!element || isHiddenBySite(element) || !isConsentPrompt(element)) return null;
    return describePrompt(element, platformOf(area));
  }

  function hasShownControls({ element }, atLeast = 1) {
    return survey(element).labelled.filter(visibilityWithin(element)).length >= atLeast;
  }

  function hasFrame({ element }) {
    return element.localName === "iframe" || element.querySelector("iframe") !== null;
  }

  function innermost(prompts) {
    return prompts.find(
      (outer) => !prompts.some((inner) => inner !== outer && outer.element.contains(inner.element)),
    );
  }

  function canHide(el) {
    if (isPageLevelConsent()) return false;
    return (
      isPreHidden(el) ||
      isTrustedContainer(el) ||
      hasCookiePromptName(el) ||
      isConsentCustomElement(el) ||
      el.matches(DIALOG_SELECTOR)
    );
  }

  function isGone(prompt) {
    const { element } = prompt;
    if (!element.isConnected || isHiddenBySite(element) || gainedHidingClass(prompt)) return true;
    const controls = survey(element).labelled;
    if (isPreHidden(element)) return controls.length === 0 && !hasFrame({ element });
    return isTransparent(element) || ![element, ...controls].some(hasLayout);
  }

  globalThis.mirageContent.detection = {
    MAX_BANNER_TEXT_LENGTH,
    hasConsentName,
    isConsentCustomElement,
    mentionsCookieUse,
    describePrompt,
    promptElement,
    toPrompt,
    isWholePage,
    isCollapsedBySite,
    isHiddenBySite,
    isPreHidden,
    visibilityWithin,
    isVisible,
    isPageLevelConsent,
    isTrustedContainer,
    canHide,
    containerRole,
    hasFrame,
    hasShownControls,
    innermost,
    isGone,
    survey,
    forgetSurveys,
  };
})();
