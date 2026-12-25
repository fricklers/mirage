(function () {
  "use strict";

  const NYTIMES_PROMPT =
    '[data-testid="GDPR"], [data-testid="gdpr-banner"], [data-testid="GDPR-banner"], ' +
    '[data-testid="cookie-policy-manage-dialog"]';

  const SOURCEPOINT_CONTAINER =
    '.sp_message_container, #sp_message_container, div[id^="sp_message"]';

  const SOURCEPOINT_PROMPT = `${SOURCEPOINT_CONTAINER}, iframe[src*="privacy-mgmt"]`;

  const PLATFORMS = Object.freeze(
    [
      {
        id: "nytimes",
        root: NYTIMES_PROMPT,
        prompt: NYTIMES_PROMPT,
        reject: [
          '[data-testid="GDPR-CTA-reject"]',
          '[data-testid="gdpr-reject-all"]',
          '[data-testid="cookie-policy-manage-dialog-reject-all"]',
        ],
        plainRefusal: "no",
      },
      {
        id: "youtube",
        root: "ytd-consent-bump-v2-lightbox",
        prompt: "ytd-consent-bump-v2-lightbox",
        reject: [],
      },
      {
        id: "onetrust",
        hasApi: true,
        root: "#onetrust-consent-sdk, #onetrust-banner-sdk, #onetrust-pc-sdk",
        prompt: "#onetrust-banner-sdk",
        reject: ["#onetrust-reject-all-handler"],
        manage: "a, button",
      },
      {
        id: "cookiebot",
        hasApi: true,
        root: "#CybotCookiebotDialog",
        prompt: "#CybotCookiebotDialog",
        reject: [
          "#CybotCookiebotDialogBodyButtonDecline",
          "#CybotCookiebotDialogBodyLevelButtonDecline",
          "#CybotCookiebotDialogBodyLevelButtonLevelOptinDeclineAll",
        ],
      },
      {
        id: "quantcast",
        hasApi: true,
        root: '[id^="qc-cmp2"], .qc-cmp2-container',
        prompt: '[id^="qc-cmp2"], .qc-cmp2-container',
        reject: [],
      },
      {
        id: "didomi",
        hasApi: true,
        root: "#didomi-host, #didomi-popup, #didomi-notice",
        prompt: "#didomi-popup, #didomi-notice",
        reject: [
          "#didomi-notice-disagree-button",
          ".didomi-continue-without-agreeing",
          '[class*="didomi"] button[class*="disagree"]',
        ],
      },
      {
        id: "trustarc",
        root: ".truste_box_overlay, #truste-consent-track",
        prompt: ".truste_box_overlay, #truste-consent-track",
        reject: ["#truste-consent-required"],
      },
      {
        id: "osano",
        hasApi: true,
        root: ".osano-cm-window, .osano-cm-dialog",
        prompt: ".osano-cm-dialog",
        reject: [".osano-cm-deny", ".osano-cm-denyAll", '[class*="osano"] button[class*="deny"]'],
      },
      {
        id: "cookieyes",
        root: ".cky-consent-container",
        prompt: ".cky-consent-container",
        reject: [".cky-btn-reject"],
      },
      {
        id: "klaro",
        hasApi: true,
        root: ".klaro, #klaro",
        prompt: ".klaro, #klaro",
        reject: [".klaro .cn-decline", ".klaro .cm-btn-decline", '.klaro button[class*="decline"]'],
      },
      {
        id: "cookieconsent",
        root: ".cc-window, .cc-banner",
        prompt: ".cc-window, .cc-banner",
        reject: [".cc-deny"],
      },
      {
        id: "iubenda",
        hasApi: true,
        root: "#iubenda-cs-banner, .iubenda-cs-container",
        prompt: "#iubenda-cs-banner, .iubenda-cs-container",
        reject: [".iubenda-cs-reject-btn"],
      },
      {
        id: "fundingchoices",
        root: ".fc-consent-root, #fc-consent-root",
        prompt: ".fc-consent-root, #fc-consent-root",
        reject: [".fc-cta-do-not-consent", ".fc-button-deny", '[data-fc="reject"]'],
      },
      {
        id: "sourcepoint",
        hasApi: true,
        root: SOURCEPOINT_PROMPT,
        prompt: SOURCEPOINT_PROMPT,
        reject: [],
        usesFrames: true,
      },
      {
        id: "civic",
        hasApi: true,
        root: "#ccc",
        prompt: "#ccc-notify, #ccc-module",
        reject: [],
      },
    ].map(Object.freeze),
  );

  function platformOf(el) {
    return PLATFORMS.find(({ root }) => el.matches(root)) ?? null;
  }

  globalThis.mirageContent.providers = { PLATFORMS, platformOf };
})();
