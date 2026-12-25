(function () {
  "use strict";

  const PRE_HIDDEN_BANNER_SELECTORS = [
    "#onetrust-banner-sdk",
    "#onetrust-consent-sdk",
    "#CybotCookiebotDialog",
    "#CybotCookiebotDialogBodyUnderlay",
    '[id^="qc-cmp2"]',
    ".qc-cmp2-container",
    "#didomi-popup",
    "#didomi-notice",
    "#didomi-host",
    ".truste_box_overlay",
    "#truste-consent-track",
    ".osano-cm-dialog",
    ".osano-cm-window",
    ".cky-consent-container",
    ".klaro",
    "#klaro",
    ".cc-window",
    ".cc-banner",
    "#cookie-law-info-bar",
    "#cookie-notice",
    ".cookie-notice",
    "#cookieNotice",
    ".cookie-banner",
    "#cookie-banner",
    ".gdpr-banner",
    "#gdpr-banner",
    ".consent-banner",
    "#consent-banner",
    ".cookie-consent",
    "#cookie-consent",
    ".js-cookie-consent",
    '[data-testid="cookie-policy-manage-dialog"]',
    ".fc-consent-root",
    "#fc-consent-root",
    ".sp_message_container",
    "#sp_message_container",
    'div[id^="sp_message"]',
    'iframe[src*="privacy-mgmt"]',
    ".evidon-barrier",
    "#evidon-barrier",
    ".iubenda-cs-container",
    "#iubenda-cs-banner",
    ".termly-consent-banner",
    "#termly-consent-banner",
    '[class~="cookie-wall" i]',
    '[id="cookie-wall" i]',
    '[class~="cookiewall" i]',
    '[id="cookiewall" i]',
    '[class~="consent-overlay" i]',
    '[id="consent-overlay" i]',
    '[class~="cookie-popup" i]',
    '[id="cookie-popup" i]',
    '[class~="popup-cookies" i]',
    '[id="popup-cookies" i]',
    '[class~="cookie-modal" i]',
    '[id="cookie-modal" i]',
    '[class~="consent-modal" i]',
    '[id="consent-modal" i]',
    '[class~="cookie-dialog" i]',
    '[id="cookie-dialog" i]',
  ];

  const BANNER_SELECTORS = [
    ...PRE_HIDDEN_BANNER_SELECTORS,
    '[data-testid="GDPR"]',
    '[data-testid="gdpr-banner"]',
    '[data-testid="GDPR-banner"]',
  ];

  const OVERLAY_SELECTORS = [
    ".onetrust-pc-dark-filter",
    ".CybotCookiebotDialogBodyUnderlay",
    "#didomi-popup-backdrop",
    ".truste_overlay",
    ".osano-cm-dialog__backdrop",
    '[class~="consent-overlay" i]',
    '[class~="cookie-overlay" i]',
    '[class~="gdpr-overlay" i]',
    '[id="consent-overlay" i]',
  ];

  const PRE_HIDDEN_SELECTORS = [...new Set([...PRE_HIDDEN_BANNER_SELECTORS, ...OVERLAY_SELECTORS])];

  const PRE_HIDDEN_SELECTOR = [...BANNER_SELECTORS, ...OVERLAY_SELECTORS].join(", ");

  const SCROLL_LOCK_CLASSES = [
    "ot-overflow-hidden",
    "didomi-popup-open",
    "cookie-modal-open",
    "consent-modal-open",
    "sp-message-open",
    "cmp-modal-open",
  ];

  // Compound/boundary selectors only — never bare `[class*="cookie"]` etc,
  // which would match cookbook/recipe sites and medical/legal "consent" forms.
  // We require either (a) a hyphen-compound term (cookie-banner, gdpr-overlay)
  // or (b) a whole-word class via `~=` (e.g. `class="foo cookies bar"`).
  const CONSENT_CONTAINER_SELECTOR = [
    // Known CMP root containers — required so descendant scoping checks
    // (closest(CONSENT_CONTAINER_SELECTOR)) succeed inside major CMPs whose
    // root element has no generic "cookie"/"consent" class.
    "#onetrust-banner-sdk",
    "#onetrust-consent-sdk",
    "#onetrust-pc-sdk",
    "#CybotCookiebotDialog",
    "#CybotCookiebotDialogBody",
    "#didomi-popup",
    "#didomi-host",
    "#didomi-notice",
    ".qc-cmp2-container",
    '[id^="qc-cmp2"]',
    ".osano-cm-dialog",
    ".osano-cm-window",
    ".cky-consent-container",
    ".klaro",
    "#klaro",
    ".iubenda-cs-container",
    "#iubenda-cs-banner",
    ".fc-consent-root",
    "#fc-consent-root",
    ".sp_message_container",
    "#sp_message_container",
    'div[id^="sp_message"]',
    ".truste_box_overlay",
    "#truste-consent-track",
    ".evidon-barrier",
    "#evidon-barrier",
    ".termly-consent-banner",
    "#termly-consent-banner",
    "#ccc",
    'iframe[src*="privacy-mgmt"]',
    '[data-testid="GDPR"]',
    '[data-testid="gdpr-banner"]',
    '[data-testid="GDPR-banner"]',
    '[data-testid="cookie-policy-manage-dialog"]',
    "ytd-consent-bump-v2-lightbox",
    ".cc-window",
    ".cc-banner",
    "#cookie-law-info-bar",
    "#cookie-notice",
    "#cookieNotice",
    // Generic names must be complete class tokens or exact IDs. Substring
    // matching here captures unrelated settings/forms such as
    // `privacy-consent-settings` and turns normal UI into a click target.
    '[class~="cookie-banner" i]',
    '[id="cookie-banner" i]',
    '[class~="cookie-notice" i]',
    '[id="cookie-notice" i]',
    '[class~="cookie-consent" i]',
    '[id="cookie-consent" i]',
    '[class~="cookie-modal" i]',
    '[id="cookie-modal" i]',
    '[class~="cookie-dialog" i]',
    '[id="cookie-dialog" i]',
    '[class~="cookie-popup" i]',
    '[id="cookie-popup" i]',
    '[class~="popup-cookies" i]',
    '[id="popup-cookies" i]',
    '[class~="popup-cookie" i]',
    '[id="popup-cookie" i]',
    '[class~="cookie-wall" i]',
    '[id="cookie-wall" i]',
    '[class~="cookie-overlay" i]',
    '[id="cookie-overlay" i]',
    '[class~="cookie-bar" i]',
    '[id="cookie-bar" i]',
    '[class~="cookie-prompt" i]',
    '[id="cookie-prompt" i]',
    '[class~="cookies-banner" i]',
    '[id="cookies-banner" i]',
    '[class~="cookieconsent" i]',
    '[id="cookieconsent" i]',
    '[class~="consent-banner" i]',
    '[id="consent-banner" i]',
    '[class~="consent-modal" i]',
    '[id="consent-modal" i]',
    '[class~="consent-dialog" i]',
    '[id="consent-dialog" i]',
    '[class~="consent-popup" i]',
    '[id="consent-popup" i]',
    '[class~="consent-overlay" i]',
    '[id="consent-overlay" i]',
    '[class~="consent-prompt" i]',
    '[id="consent-prompt" i]',
    '[class~="consent-bar" i]',
    '[id="consent-bar" i]',
    '[class~="cmp-banner" i]',
    '[id="cmp-banner" i]',
    '[class~="gdpr-banner" i]',
    '[id="gdpr-banner" i]',
    '[class~="gdpr-modal" i]',
    '[id="gdpr-modal" i]',
    '[class~="gdpr-notice" i]',
    '[id="gdpr-notice" i]',
    '[class~="gdpr-overlay" i]',
    '[id="gdpr-overlay" i]',
    '[class~="gdpr-popup" i]',
    '[id="gdpr-popup" i]',
    '[class~="gdpr-prompt" i]',
    '[id="gdpr-prompt" i]',
    '[class~="cookies" i]',
    '[class~="cookie" i]',
    '[class~="consent" i]',
    '[class~="gdpr" i]',
  ].join(", ");

  const BROAD_CONTAINER_RE = /^\[(?:class~|id)=|^#cookie-?notice$/i;

  const PLATFORM_CONTAINER_SELECTOR = CONSENT_CONTAINER_SELECTOR.split(", ")
    .filter((selector) => !BROAD_CONTAINER_RE.test(selector))
    .join(", ");

  const CUSTOM_ELEMENT_CONSENT_TAG_RE =
    /(consent|cookie|gdpr|cmp(?:[-_]|$)|cookiebar|cookiebanner)/i;

  const COOKIE_PROMPT_NAME_RE =
    /^(?:popup-cookies?|cookies?-(?:banner|notice|consent|modal|dialog|popup|wall|overlay|bar|prompt)|cookieconsent|cookienotice|gdpr-(?:banner|modal|notice|overlay|popup|prompt)|cmp-banner|consent-(?:banner|bar))$/i;

  const COOKIE_PROMPT_TAG_RE =
    /(?:cookie|gdpr|cmp).*(?:banner|notice|consent|modal|dialog|popup|wall|overlay|bar|prompt)|consent-(?:banner|bar)/i;

  const CONSENT_NAME_HINT_RE =
    /cookie|consent|gdpr|cmp|onetrust|didomi|osano|klaro|iubenda|sp_message|truste|evidon|privacy-mgmt|cc-(?:window|banner)|(?:^|[#\s])ccc(?:$|\s)/i;

  const DIALOG_SELECTOR = '[role="dialog"], [role="alertdialog"], dialog';

  const UNNAMED_CONSENT_SELECTOR =
    '[data-testid="GDPR"], [data-testid="gdpr-banner"], [data-testid="GDPR-banner"], ' +
    '[data-testid="cookie-policy-manage-dialog"], iframe[src*="privacy-mgmt"]';

  const CONTROL_SELECTOR =
    'button, a[role="button"], [role="button"], input[type="button"], input[type="submit"], ' +
    '[aria-label]:not([aria-label=""])';

  const ACTION_SELECTOR = 'button, a, [role="button"], input';

  const TEXT_ENTRY_SELECTOR =
    'textarea, select, input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]):not([type="button"]):not([type="submit"])';

  const CHECKED_SELECTOR = 'input[type="checkbox"], [role="switch"], [role="checkbox"]';

  const SWITCH_SELECTOR = `${CHECKED_SELECTOR}, [aria-pressed]`;

  const UNREADABLE_CHOICE_SELECTOR = 'input[type="radio"], [role="radio"], select';

  const TOGGLE_CLASS_SELECTOR = '[class*="toggle" i]';

  const FIXED_CONTROL_SELECTOR = ':disabled, [aria-disabled="true"]';

  const PLATFORM_MANAGE_SELECTORS = [
    "#onetrust-pc-btn-handler",
    ".ot-sdk-show-settings",
    "#CybotCookiebotDialogBodyLevelButtonCustomize",
    "#CybotCookiebotDialogBodyLevelButtonDetails",
    ".cky-btn-customize",
    ".cc-settings",
    ".osano-cm-manage",
    ".iubenda-cs-customize-btn",
  ];

  const NAMED_MANAGE_SELECTOR =
    '[class*="manage" i], [class*="settings" i], [class*="customize" i], ' +
    '[class*="preferences" i], .didomi-components-button--link';

  const LABELLED_MANAGE_SELECTOR = [
    ".didomi-components-button--link",
    '[class*="cookie"] [class*="manage" i]',
    '[class*="cookie"] [class*="settings" i]',
    '[class*="cookie"] [class*="customize" i]',
    '[class*="consent"] [class*="manage" i]',
    '[class*="consent"] [class*="settings" i]',
    '[class*="consent"] [class*="customize" i]',
    '[class*="consent"] [class*="preferences" i]',
    '[class*="gdpr"] [class*="manage" i]',
    '[class*="gdpr"] [class*="settings" i]',
    '[class*="gdpr"] [class*="customize" i]',
  ].join(", ");

  const PLATFORM_REJECT_SELECTORS = [
    ".ot-pc-refuse-all-handler",
    '#onetrust-pc-sdk button[class*="reject" i]',
    '#onetrust-pc-sdk button[class*="refuse" i]',
    "#CybotCookiebotDialogBodyLevelButtonDeclineAll",
    "#CybotCookiebotDialogBodyLevelButtonLevelOptinDeclineAll",
    "#CybotCookiebotDialogBodyButtonDecline",
    ".cky-btn-reject",
    ".cc-deny",
    ".osano-cm-deny",
    ".osano-cm-denyAll",
    ".iubenda-cs-reject-btn",
  ];

  const PLATFORM_SAVE_SELECTOR = ".save-preference-btn-handler";

  const PREFERENCES_PANEL_SELECTOR =
    '#onetrust-pc-sdk, #CybotCookiebotDialog, [class*="cookie-preference"], ' +
    '[class*="consent-preference"], [class*="cookie-settings"], [class*="consent-settings"]';

  globalThis.mirageContent.selectors = {
    PRE_HIDDEN_SELECTORS,
    PRE_HIDDEN_SELECTOR,
    SCROLL_LOCK_CLASSES,
    CONSENT_CONTAINER_SELECTOR,
    PLATFORM_CONTAINER_SELECTOR,
    CUSTOM_ELEMENT_CONSENT_TAG_RE,
    COOKIE_PROMPT_NAME_RE,
    COOKIE_PROMPT_TAG_RE,
    CONSENT_NAME_HINT_RE,
    DIALOG_SELECTOR,
    UNNAMED_CONSENT_SELECTOR,
    CONTROL_SELECTOR,
    ACTION_SELECTOR,
    TEXT_ENTRY_SELECTOR,
    CHECKED_SELECTOR,
    SWITCH_SELECTOR,
    UNREADABLE_CHOICE_SELECTOR,
    TOGGLE_CLASS_SELECTOR,
    FIXED_CONTROL_SELECTOR,
    PLATFORM_MANAGE_SELECTORS,
    NAMED_MANAGE_SELECTOR,
    LABELLED_MANAGE_SELECTOR,
    PLATFORM_REJECT_SELECTORS,
    PLATFORM_SAVE_SELECTOR,
    PREFERENCES_PANEL_SELECTOR,
  };
})();
