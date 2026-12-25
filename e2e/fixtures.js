export const easylist = {
  domains: ["ads.test", "allowed-on-shop.test"],
  network: [
    "||cdn.test/ads/$script",
    "@@||allowed-on-shop.test^$script,domain=shop.test",
    "||firstparty.test/track.js$~third-party",
  ],
  cosmetic: [
    "##.generic-ad",
    "news.test##.site-ad",
    "shop.test#@#.generic-ad",
    "news.test#?#.card:has(> span:has-text(/^Sponsored$/))",
    "@@||news.test/search?$generichide",
    "busy.test#?#.deep:has-text(never on this page)",
    "busy.test#?#.card:has-text(Sponsored)",
    "cards.test#?#.card:has-text(Sponsored)",
    'cards.test#?#div[style="color:red"]:has-text(Promoted)',
  ],
};

const recordClicks = `
  <script>
    window.clicks = [];
    document.addEventListener("click", (event) => clicks.push(event.target.textContent), true);
  </script>`;

const bannerPage = (buttons, attributes = 'class="cookie-banner"') =>
  `<div ${attributes}>We use cookies ${buttons}</div>${recordClicks}`;

const ordinaryDialog = (text) => `
  <form id="order"><div role="dialog" id="dialog" style="position:fixed;top:0">${text}
    <button>Save</button><button type="button">Cancel</button></div></form>
  <script>
    window.clicks = [];
    window.submissions = 0;
    document.addEventListener("click", (event) => clicks.push(event.target.textContent), true);
    document.addEventListener("submit", (event) => {
      event.preventDefault();
      submissions++;
    });
  </script>`;

const purposeSwitch = (name, on, attributes = 'type="button"') =>
  `<button ${attributes} role="switch" class="toggle-switch" data-choice="${name}"
    aria-label="${name}" aria-checked="${on}"></button>`;

export const REFUSAL_SWITCHES = [
  "Disable personalized ads",
  "Keine personalisierte Werbung",
  "Not strictly necessary",
  "Disable all except essential cookies",
  "Only necessary cookies",
  "Allow more than necessary cookies",
];

const labelledCheckbox = (name, text) =>
  `<label><input type="checkbox" checked data-choice="choice" aria-label="${name}">${text}</label>`;

const checkboxRow = (name, visible) =>
  `<div><input type="checkbox" checked data-choice="choice" aria-label="${name}">${visible}</div>`;

export const CONFLICTING_ROWS = [
  ["Personalized ads", "Disable personalized ads"],
  ["Werbung", "Keine personalisierte Werbung"],
  ["Werbung", "<b>Werbung</b> deaktivieren"],
  ["Marketing", "<p>Marketing</p><p>Subscribe for €5</p>"],
  ["Marketing", "Marketing We measure which campaigns work."],
  ["Marketing", "<p>Marketing</p><p>We measure which campaigns work.</p>"],
  ["Marketing", "Marketing<br>We measure which campaigns work."],
  [
    "Marketing",
    "<div style='display:flex'><span>Marketing</span><span>We measure which campaigns work.</span></div>",
  ],
  ["Personalized ads", "<p>Personalized ads</p><p>Disable</p>"],
  ["Personalisierte Werbung", "<p>Personalisierte Werbung</p><p>Deaktivieren</p>"],
];

export const AGREEING_ROWS = [
  "Marketing",
  "<p>Marketing</p><p>Personalized advertising and analytics cookies</p>",
  "Marketing<br><span>Cookies for</span> <b>targeted ads</b>",
];

export const checkbox = (name) =>
  `<input type="checkbox" checked data-choice="${name}" aria-label="${name}">`;

const besideRefusal = `${checkbox("Personalized ads")}Disable personalized ads<br>
  ${checkbox("Marketing")}Marketing`;

export const SHARED_REFUSALS = {
  "in one parent": `<div>${besideRefusal}</div>`,
  "directly in the panel": besideRefusal,
  "on one line": `<div>${checkbox("Marketing")}Marketing
    ${checkbox("Personalized ads")}Disable personalized ads</div>`,
  "with the text in a block after it": `<div>${checkbox("Marketing")}<p>Marketing</p>
    ${checkbox("Personalized ads")}<p>Disable personalized ads</p></div>`,
  "on a later line": `<div>${checkbox("Personalized ads")}Personalized ads<br>Disable<br>
    ${checkbox("Marketing")}Marketing</div>`,
  "with an unfamiliar description": `<div>${checkbox("Personalized ads")}Personalized ads<br>
    We measure which campaigns work.<br>${checkbox("Marketing")}Marketing</div>`,
};

export const SHARED_PURPOSES = {
  "one line each": `${checkbox("Marketing")}Marketing<br>${checkbox("Statistics")}Statistics`,
  "one line for both": `Marketing ${checkbox("Marketing")} Statistics ${checkbox("Statistics")}`,
  "a known description under each": `${checkbox("Marketing")}Marketing<br>Cookies for targeted ads<br>
    ${checkbox("Statistics")}Statistics<p>Analytics and performance</p>`,
};

const sharedPages = (prefix, rows) =>
  Object.fromEntries(
    Object.entries(rows).map(([name, row]) => [
      `/${prefix}-${name.replaceAll(" ", "-")}`,
      preferencesPage(row),
    ]),
  );

export const MANY_SWITCHES = 400;

const manySwitches = Array.from(
  { length: MANY_SWITCHES },
  (_, index) =>
    `<input type="checkbox" checked data-choice="${index}" aria-label="Marketing">Marketing<br>`,
).join("");

export const CONFLICTING_SWITCHES = [
  ["Personalized ads", "Disable personalized ads"],
  ["Werbung", "Keine personalisierte Werbung"],
  ["Marketing", "Subscribe for €5 Marketing"],
];

const preferencesPage = (rows, script = "") => `
  <div class="cookie-banner" id="banner">We use cookies
    <button type="button">Accept all</button>
    <button type="button" class="manage-choices">Manage settings</button></div>
  <form class="consent"><input type="checkbox" id="unrelated" checked>Email me</form>
  <script>
    window.changes = [];
    window.saves = [];
    window.accepted = false;
    const isOn = (el) => (el.type === "checkbox" ? el.checked : el.ariaChecked === "true");
    window.choices = () =>
      Object.fromEntries(
        [...document.querySelectorAll("[data-choice]")].map((el) => [el.dataset.choice, isOn(el)]),
      );
    const [accept, manage] = document.querySelectorAll("#banner button");
    accept.addEventListener("click", () => (accepted = true));
    manage.addEventListener("click", () => {
      const panel = document.createElement("div");
      panel.id = "panel";
      panel.innerHTML = ${JSON.stringify(rows)} +
        '<button type="button" class="save-choices">Save choices</button>';
      document.querySelector("#banner").append(panel);
      panel.querySelector(".save-choices").addEventListener("click", () => saves.push(choices()));
      for (const el of panel.querySelectorAll("[data-choice]")) {
        el.addEventListener("click", () => {
          if (el.type !== "checkbox") el.ariaChecked = String(!isOn(el));
          changes.push(el.dataset.choice);
        });
      }
      ${script}
    }, { once: true });
  </script>`;

const scrollLockedPage = (banner) => `
  ${banner}
  <div style="height:5000px">Article</div>
  <script>
    window.clicks = [];
    document.addEventListener("click", (event) => clicks.push(event.target.textContent), true);
    const lock = () => {
      for (const el of [document.body, document.documentElement]) {
        el.style.overflow = "hidden";
        el.classList.add("cmp-modal-open");
      }
    };
    lock();
    setTimeout(lock, 700);
  </script>`;

const paidModal = (style = "") => `
  <div id="modal" class="popup-disagreed-cookies popup-cookies">${style}
    We use cookies on this site.
    <button>Accept and continue for free</button><button>Reject and subscribe</button>
  </div>
  <div style="height:5000px">Article</div>`;

const appShell = (rootStyle, bodyStyle) => `
  <style>${rootStyle}
    html, body { height: 100%; margin: 0 }
    #feed { height: 100vh; overflow-y: auto }</style>
  <div id="feed"><div style="height:5000px">Feed</div></div>
  <div class="cookie-banner">We use cookies <button>Accept</button></div>
  <script>document.body.style.cssText = ${JSON.stringify(bodyStyle)};</script>${recordClicks}`;

const fundingChoices = (vendors = "") => `
  <div class="fc-consent-root"><div class="fc-dialog" role="dialog">
    <p>Bu site çerezleri kullanır. We use cookies.</p>
    <button class="fc-button fc-cta-consent">Kabul et</button>
    <button class="fc-button fc-cta-manage-options">Seçenekleri yönet</button>${vendors}
  </div></div>`;

const vendorRow = (_, index) => `
  <div class="fc-consent-vendor" aria-label="Vendor ${index} details">
    <div><h3><span>Vendor</span> <span>${index}</span></h3></div>
    <div><p>Stores a <b>device</b> identifier and measures <i>content</i> for ${index} days.</p></div>
    <button class="fc-consent-vendor-more">Vendor ${index} policy</button>
    ${nested(
      3,
      `<label><span>Allow</span><input type="checkbox" role="switch"
      class="fc-preference-slider" aria-label="Vendor ${index} purposes"></label>`,
    ).replaceAll(/ id="[^"]*"/g, "")}
  </div>`;

export const nested = (depth, content) =>
  depth === 0
    ? content
    : `<div class="fc-layer fc-layer-${depth} fc-preference-container" id="fc-layer-${depth}">
        ${nested(depth - 1, content)}</div>`;

export const iubenda = (rejectLabel) => `
  <div id="iubenda-cs-banner" class="iubenda-cs-container" style="position:fixed;bottom:0">
    Utilizziamo i cookie. We use cookies.
    <button class="iubenda-cs-customize-btn">Personalizza</button>
    <button class="iubenda-cs-reject-btn">${rejectLabel}</button>
    <button class="iubenda-cs-accept-btn">Accetta</button>
  </div>`;

const cookieConsent = (reject) => `
  <div class="cc-window" style="position:fixed;bottom:0">We use cookies
    <a role="button" class="cc-allow">Allow cookies</a>${reject}</div>
  <script>
    window.clicks = [];
    window.submissions = 0;
    document.addEventListener("click", (event) => clicks.push(event.target.textContent), true);
    document.addEventListener("submit", (event) => {
      event.preventDefault();
      submissions++;
    });
  </script>`;

const recordCalls = `
  <script>
    window.calls = [];
    window.clicks = [];
    const drop = (selector) => document.querySelector(selector)?.remove();
    document.addEventListener("click", (event) => clicks.push(event.target.textContent), true);
  </script>`;

const oneTrustBanner = `
  <div id="onetrust-consent-sdk"><div id="onetrust-banner-sdk">We use cookies
    <button id="onetrust-accept-btn-handler">Accept All</button>
    <button id="onetrust-reject-all-handler" onclick="drop('#onetrust-banner-sdk')">Reject All</button>
  </div></div>`;

const oneTrustApi = `
  <script>
    window.OneTrust = {
      RejectAll: () => { calls.push("RejectAll"); drop("#onetrust-banner-sdk"); },
      Close: () => calls.push("Close"),
    };
  </script>`;

const tcfApi = `
  <script>
    window.__tcfapi = (command, version, callback) => {
      calls.push(command);
      if (command === "postCustomConsent") {
        setTimeout(() => { drop(".sp_message_container"); callback({}, true); }, 50);
      } else {
        setTimeout(() => callback({ eventStatus: "cmpuishown" }, true), 50);
      }
    };
  </script>`;

const iubendaApi = `
  <script>
    window._iub = { cs: { api: { rejectAll: () => {
      calls.push("rejectAll");
      drop("#iubenda-cs-banner");
    } } } };
  </script>`;

const lateBanner = (script) => `
  ${bannerPage("", 'class="story"')}
  <button>Reject this story</button>
  <script>
    setTimeout(() => {
      const banner = document.createElement("div");
      ${script}
    }, 700);
  </script>`;

const adPage = `
  <p id="content">content</p>
  <div class="generic-ad">generic</div>
  <div class="site-ad">site</div>
  <div class="card" id="sponsored"><span>Sponsored</span></div>
  <div class="card" id="organic"><span>Organic</span></div>`;

const busyPage = `
  <div class="card" id="sponsored">Sponsored</div>
  <div id="root"></div><p id="clock"></p>
  <script>
    let inner = document.querySelector("#root");
    for (let depth = 0; depth < 400; depth++) {
      inner = inner.appendChild(document.createElement("div"));
      inner.className = "deep";
    }
    inner.innerHTML = "<b>some text </b>".repeat(80000);
    setInterval(() => (document.querySelector("#clock").textContent = Date.now()), 50);
  </script>`;

const FRAME_CONTROLS = {
  "conflicting-reject": `<button class="sp_choice_type_13" aria-label="Reject all"
    onclick="parent.postMessage('reject', '*')">Accept all</button>`,
  "pressed-reject": `<button class="sp_choice_type_13" aria-pressed="true"
    onclick="parent.postMessage('reject', '*')">Reject all</button>`,
  "conflicting-options": `<button class="sp_choice_type_12" aria-label="Options"
    onclick="parent.postMessage('options', '*')">Accept all</button>`,
  "conflicting-later-reject": `<button class="sp_choice_type_12"
    onclick="parent.postMessage('options', '*'); document.querySelector('template').replaceWith(
      document.querySelector('template').content)">Options</button>
    <template><button class="sp_choice_type_13" aria-label="Reject all"
      onclick="parent.postMessage('reject', '*')">Accept all</button></template>`,
};

export const pages = {
  "cards.test/": `<div id="first" class="card">Sponsored</div><div id="second">Sponsored</div>
    <div id="styled" style="color:red">Promoted</div>`,
  "/": "<p>plain</p>",
  "/ads": adPage,
  "/search": adPage,
  "busy.test/": busyPage,
  "frame.test/": '<script src="http://ads.test/nested.js"></script>',
  "framed.test/": '<iframe src="http://frame.test/"></iframe>',
  "/fr-accept-only": bannerPage(
    '<button style="border:1px solid">Tout accepter</button><button>Informations</button>',
  ),
  "/unknown-accept": `${bannerPage(
    `<button onclick="consents.push('all')">Yes, I'm happy</button><button>Manage settings</button>`,
  )}<script>window.consents = [];</script>`,
  "/zh-accept": bannerPage("<button>全部接受</button><button>Settings</button>"),
  "/pay-or-accept": bannerPage(
    "<button>Continue with recommended settings</button><button>Reject and subscribe</button>",
  ),
  "/vendor-dialog": ordinaryDialog("Choose a vendor for this order"),
  "/privacy-dialog": ordinaryDialog("Update the privacy of this album"),
  "/tracker-dialog": ordinaryDialog("Rename this tracker"),
  "/invitation-dialog": ordinaryDialog("Cookie baking class").replace(
    "<button>Save</button>",
    '<button type="button">Accept</button><button type="button">Decline</button>',
  ),
  "/consent-form": ordinaryDialog("I agree to the treatment")
    .replace('id="order"', 'id="order" class="consent"')
    .replace("<button>Save</button>", "<button>Accept</button><button>Decline</button>"),
  "/cookie-form": ordinaryDialog("We use cookies").replace(
    "<button>Save</button>",
    "<button>Accept</button><button>Reject all</button>",
  ),
  "/wrapped-reject": bannerPage(
    '<div aria-label="Reject all"><button>Yes, I am happy</button><button>Reject all</button></div>',
  ),
  "/reject-en": bannerPage("<button>Yes, I'm happy</button><button>Reject all cookies</button>"),
  "/reject-nl": bannerPage("<button>Prima</button><button>Alles weigeren</button>"),
  "/reject-es": bannerPage("<button>Vale</button><button>Rechazar todas</button>"),
  "/reject-pl": bannerPage("<button>Jasne</button><button>Tylko niezbędne</button>"),
  "/reject-ja": bannerPage("<button>はい</button><button>すべて拒否</button>"),
  "/large-dialog": `${fundingChoices(nested(20, Array.from({ length: 700 }, vendorRow).join("")))}
    <script>
      setInterval(() => {
        const slot = document.createElement("div");
        slot.className = "ad-slot consent-aware";
        document.body.append(slot);
      }, 100);
    </script>`,
  "/locked-by-hidden-banner": scrollLockedPage(fundingChoices()),
  "/iubenda-pay": scrollLockedPage(iubenda("Rifiuta e abbonati")),
  "/iubenda-reject": scrollLockedPage(iubenda("Rifiuta")),
  "/iubenda-unknown-language": scrollLockedPage(iubenda("Refuzoj")),
  "/pay-or-manage": scrollLockedPage(`<div class="cookie-banner">We use cookies
    <button>Accept all</button><button class="manage-choices">Manage settings</button>
    <button>Reject and subscribe for €2.99</button></div>`),
  "/payment-purpose": preferencesPage(
    `<div>${purposeSwitch("marketing", true)}</div><div>${purposeSwitch("payment partners", true)}</div>`,
  ),
  "/one-switch": preferencesPage(`<div>${purposeSwitch("marketing", true)}</div>`),
  "/switches-off": preferencesPage(
    `<div>${purposeSwitch("marketing", false)}</div><div>${purposeSwitch("statistics", false)}</div>`,
  ),
  "/preferences": preferencesPage(`<div>
    <span>Strictly necessary <input type="checkbox" checked disabled></span>
    ${purposeSwitch("marketing", true)}${purposeSwitch("statistics", false)}
    <label class="toggle on"><input type="checkbox" data-choice="partners" checked>Partners</label>
    <label><input type="checkbox" data-choice="nonessential" checked>Non-essential cookies</label>
  </div>`),
  "/slow-preferences": preferencesPage(
    `<div>${purposeSwitch("marketing", true)}</div>`,
    `panel.remove();
     setTimeout(() => document.querySelector("#banner").append(panel), 2200);`,
  ).replace('class="cookie-banner"', 'class="cookie-bar" style="position:fixed;bottom:0"'),
  "/stubborn-switch": preferencesPage(
    `<div>${purposeSwitch("marketing", true)}</div>`,
    `const stubborn = panel.querySelector("[data-choice]");
     stubborn.addEventListener("click", () => setTimeout(() => (stubborn.ariaChecked = "true"), 50));`,
  ),
  "/unreadable-switch": preferencesPage(
    `<div>${purposeSwitch("marketing", true)}</div>
     <div><button type="button" class="toggle-pill" data-choice="mystery">Partners</button></div>`,
  ),
  "/locked-switch": preferencesPage(
    `<div>${purposeSwitch("statistics", true)}</div>
     <div>${purposeSwitch("marketing", true, 'type="button" disabled')}</div>`,
  ),
  ...Object.fromEntries(
    REFUSAL_SWITCHES.flatMap((name, index) =>
      [true, false].map((on) => [
        `/refusal-switch-${index}-${on}`,
        preferencesPage(`<div>${purposeSwitch(name, on)}</div>`),
      ]),
    ),
  ),
  "/adjustable-necessary": preferencesPage(
    `<div>${purposeSwitch("Strictly necessary", true)}</div>
     <div>${purposeSwitch("marketing", true)}</div>`,
  ),
  "/necessary-off": preferencesPage(
    `<div>${purposeSwitch("Strictly necessary", false)}</div>
     <div>${purposeSwitch("marketing", true)}</div>`,
  ),
  ...Object.fromEntries(
    CONFLICTING_SWITCHES.map(([name, text], index) => [
      `/conflicting-switch-${index}`,
      preferencesPage(labelledCheckbox(name, text)),
    ]),
  ),
  ...Object.fromEntries(
    CONFLICTING_ROWS.map(([name, visible], index) => [
      `/conflicting-row-${index}`,
      preferencesPage(checkboxRow(name, visible)),
    ]),
  ),
  ...Object.fromEntries(
    AGREEING_ROWS.map((visible, index) => [
      `/agreeing-row-${index}`,
      preferencesPage(checkboxRow("Marketing", visible)),
    ]),
  ),
  ...sharedPages("shared-refusal", SHARED_REFUSALS),
  ...sharedPages("shared-purposes", SHARED_PURPOSES),
  "/many-switches": preferencesPage(manySwitches),
  "/conflicting-labelledby": preferencesPage(
    `<span id="name">Marketing</span>
     <input type="checkbox" checked data-choice="choice" aria-labelledby="name"
       aria-label="Disable marketing">`,
  ),
  "/agreeing-names": preferencesPage(labelledCheckbox("Marketing", "Marketing")),
  "/aria-label-only": preferencesPage(labelledCheckbox("Marketing", "")),
  "/mixed-refusal": preferencesPage(
    `<div>${purposeSwitch("marketing", true)}</div>
     <div>${purposeSwitch("Disable personalized ads", true)}</div>`,
  ),
  "/unnamed-objection": preferencesPage(
    `<div>${purposeSwitch("marketing", true)}</div>
     <div><p>Object to legitimate interest</p>
       <button type="button" role="switch" data-choice="objection"
         aria-label="Legitimate interest" aria-checked="true"></button></div>`,
  ),
  "/objection": preferencesPage(
    `<div>${purposeSwitch("marketing", true)}</div>
     <label><input type="checkbox" data-choice="objection" checked>Object to legitimate interest</label>`,
  ),
  "/fr-continue": bannerPage(
    "<button>Tout accepter</button><button>Continuer sans accepter</button>",
  ),
  "/de-reject": bannerPage("<button>Alle akzeptieren</button><button>Ablehnen</button>"),
  "/custom-element": bannerPage("").replace(
    "<div",
    "<my-gdpr-prompt><button>Accept</button><button>Reject all</button></my-gdpr-prompt><div",
  ),
  "/video-site": `<ytd-consent-bump-v2-lightbox><div role="dialog">
      <select><option>en</option></select><p>We use cookies and data</p>
      <button>Reject all</button><button>Accept all</button><button>More options</button>
    </div></ytd-consent-bump-v2-lightbox>${recordClicks}`,
  "/dialog": bannerPage("<button>Accept</button><button>Decline</button>", 'role="dialog"'),
  "/toggles": `${bannerPage(`
    <button>Accept</button><button>Reject all</button>
    <section><input type="checkbox" id="marketing" checked>Marketing</section>
    <section><input type="checkbox" id="needed" checked>Strictly necessary</section>
    <section><button role="switch" aria-checked="true">Ads switch</button></section>
    <section><button class="toggle-pill">Ads toggle</button></section>
    <section><button class="pill">Learn more</button></section>`)}
    <div class="ot-cat-item"><input type="checkbox" id="onetrust-row" checked></div>
    <form><input type="checkbox" id="newsletter" checked>
      <button type="button" class="toggle-menu" role="switch" aria-checked="true">Menu</button></form>
    <script>
      window.changes = [];
      document.addEventListener("change", (event) => changes.push(event.target.id), true);
    </script>`,
  "/marked-page": `
    <script>
      const marks = new URLSearchParams(location.search);
      document[marks.get("on")].className = marks.get("class");
      window.clicks = [];
      document.addEventListener("click", (event) => clicks.push(event.target.textContent), true);
    </script>
    <p id="content">My shop</p>
    <button>Add to basket</button><button>Delete account</button>
    <input type="checkbox" id="newsletter" checked>
    <div class="cookie-bar" id="real" hidden>We use cookies
      <button>Accept</button><button>Reject all</button></div>
    <script>if (marks.has("banner")) document.getElementById("real").hidden = false;</script>`,
  "/rejected-banner": bannerPage(
    `<button>Accept all</button>
     <button onclick="this.closest('.cookie-banner').remove()">Reject all</button>`,
  ),
  "/reject-pressed": bannerPage(
    '<button>Accept all</button><button aria-pressed="true">Reject all</button>',
  ),
  "/reject-checked": bannerPage(
    '<button>Accept all</button><button role="radio" aria-checked="true">Reject all</button>',
  ),
  "/reject-not-pressed": bannerPage(
    '<button>Accept all</button><button aria-pressed="false">Reject all</button>',
  ),
  "/rejected-by-hiding": bannerPage(
    `<button>Accept all</button>
     <button onclick="this.closest('.cookie-banner').style.display = 'none'">Reject all</button>`,
  ),
  "/ignored-reject": bannerPage("<button>Accept all</button><button>Reject all</button>"),
  "/returning-banner": bannerPage(
    `<button>Accept all</button>
     <button onclick="const banner = this.closest('.cookie-banner');
       banner.replaceWith(banner.cloneNode(true))">Reject all</button>`,
  ),
  "/inline-notice": bannerPage(
    '<button>Accept</button><a href="/more">Read our policy</a>',
    'class="cookie-bar" id="notice"',
  ),
  "/vanishing-notice": `${bannerPage("<button>Accept</button>", 'class="cookie-bar" id="notice"')}
    <script>
      setTimeout(() => document.querySelector("#notice").remove(), 600);
      setTimeout(() => {
        const banner = document.createElement("div");
        banner.className = "cookie-banner";
        banner.innerHTML = "<button>Accept</button><button>Reject all</button>";
        banner.lastChild.addEventListener("click", () => banner.remove());
        document.body.append(banner);
      }, 3500);
    </script>`,
  "/locked-by-frame": scrollLockedPage(
    '<div class="cookie-banner"><iframe src="http://frame.test/"></iframe></div>',
  ),
  "/sign-in-dialog": `<dialog id="sign-in"><label>Email <input type="email"></label>
      <div class="cookie-notice">We use cookies to keep you signed in</div>
      <button type="button">Sign in</button></dialog>
    ${bannerPage("<button>Accept all</button>")}
    <script>document.querySelector("#sign-in").showModal();</script>`,
  "/wrapped-modal": `<dialog><div class="cookie-banner"><p>We use cookies</p>
      <button type="button">Accept all</button></div></dialog>
    <button id="outside" onclick="window.used = true">Outside</button>
    <script>document.querySelector("dialog").showModal();</script>`,
  "/locked-by-prompt-style": `${paidModal(
    "<style>.modal-is-open, html { overflow: hidden !important; }</style>",
  )}<script>document.body.className = "modal-is-open";</script>${recordClicks}`,
  "/locked-by-site-class": `
    <style>.site-frozen { overflow: hidden !important; height: 100% }</style>${paidModal()}
    <script>document.body.className = document.documentElement.className = "site-frozen";</script>
    ${recordClicks}`,
  "/locked-again-by-site-class": `<style>.site-frozen { overflow: hidden }</style>${paidModal()}
    <script>setTimeout(() => (document.body.className = "site-frozen"), 700);</script>
    ${recordClicks}`,
  "/app-shell": appShell("html, body { overflow: hidden }", ""),
  "/app-shell-inline": appShell("", "overflow: hidden"),
  "/reject-adds-classes": `${recordClicks}
    <div id="truste-consent-track" class="tc-track ta-display-block">We use cookies
      <button id="truste-consent-button">Accept all</button>
      <button id="truste-consent-required">Required only</button></div>
    <script>
      document.querySelector("#truste-consent-required").addEventListener("click", (event) => {
        event.target.parentElement.classList.add("tc-hide", "ta-hide", "ta-display-hide");
      });
      window.truste = { eu: { clickListener: () => clicks.push("preference centre") } };
    </script>`,
  "/trustarc-without-reject": `${recordClicks}
    <div id="truste-consent-track">We use cookies
      <button>Accept all</button><button>Manage options</button></div>
    <script>
      window.truste = { eu: { clickListener: () => clicks.push("preference centre") } };
    </script>`,
  "/clipped-banner": `${recordClicks}
    <div class="cookie-banner overflow-hidden">We use cookies <button>Accept</button>
      <button onclick="this.parentElement.classList.add('hidden-xs')">Reject all</button></div>`,
  "/api-cookiebot-custom": `${recordCalls}
    <div id="CybotCookiebotDialog" class="CybotCookiebotDialogActive" style="display:flex">
      We use cookies <button>Allow all</button><button>Show details</button></div>
    <script>
      window.Cookiebot = {
        submitCustomConsent: (...choices) => calls.push(choices.join()),
        hide: () => {
          calls.push("hide");
          const dialog = document.querySelector("#CybotCookiebotDialog");
          dialog.className = "";
          dialog.style.cssText = "display: none; opacity: 0";
        },
      };
    </script>`,
  "/brief-notice": `<script>
    setTimeout(() => {
      const notice = document.createElement("div");
      notice.className = "cookie-bar";
      notice.innerHTML = "We use cookies <button>Accept</button>";
      document.body.append(notice);
      setTimeout(() => notice.remove(), 800);
    }, 14000);
  </script>`,
  "/relocked": scrollLockedPage(fundingChoices()),
  "/modal-prompt": `<dialog class="cookie-banner"><p>We use cookies</p>
      <button type="button">Accept all</button></dialog>
    <button id="outside" onclick="window.used = true">Outside</button>
    <script>document.querySelector("dialog").showModal();</script>`,
  "/large-page": `
    <style>.gone { display: none }</style>
    <main>${Array.from(
      { length: 5000 },
      (_, index) => `<article class="story story-${index}"><h2 id="title-${index}">Title</h2>
        <p>Text</p><button>Share</button></article>`,
    ).join("")}</main>
    <script>
      const main = document.querySelector("main");
      let ticks = 0;
      setInterval(() => {
        ticks++;
        const story = document.createElement("article");
        story.className = "story";
        story.innerHTML = "<h2>New</h2><p>Text</p><button>Share</button>";
        main.append(story);
        main.children[ticks].style.opacity = String(1 - (ticks % 2) / 10);
        main.children[ticks].classList.toggle("read");
      }, 50);
    </script>`,
  ...Object.fromEntries(
    [
      ["hidden", "hidden", "banner.hidden = false"],
      ["class", 'class="cookie-bar gone"', "banner.className = 'cookie-bar'"],
      ["style", 'style="display:none"', "banner.style.display = 'block'"],
      ["parent", "", "banner.parentElement.classList.remove('gone')"],
    ].map(([name, attributes, reveal]) => [
      `/revealed-by-${name}`,
      `<style>.gone { display: none }</style>
      <section class="${name === "parent" ? "gone" : ""}">${bannerPage(
        "<button>Accept</button><button>Reject all</button>",
        `id="late" ${attributes.includes("class") ? "" : 'class="cookie-bar"'} ${attributes}`,
      )}</section>
      <script>
        const banner = document.querySelector("#late");
        window.reveal = () => { ${reveal}; };
      </script>`,
    ]),
  ),
  "/api-onetrust": recordCalls + oneTrustBanner + oneTrustApi + tcfApi,
  "/api-tcf": `${recordCalls}<div class="sp_message_container">We use cookies
    <button>Accept</button><button>Settings</button></div>${tcfApi}`,
  "/api-without-prompt": `${recordCalls}<div id="onetrust-consent-sdk"><div id="onetrust-pc-sdk"
    style="display:none"><button>Confirm my choices</button></div></div>
    ${oneTrustApi}${tcfApi}${iubendaApi}`,
  "/api-in-frame": `${recordCalls}${oneTrustBanner}<iframe src="/api-frame"></iframe>`,
  "/api-frame": `<script>
    window.OneTrust = { RejectAll: () => parent.calls.push("RejectAll in a frame") };</script>`,
  "/api-iubenda-pay": scrollLockedPage(
    `${recordCalls}${iubenda("Rifiuta e abbonati")}${iubendaApi}`,
  ).replace("window.clicks = [];", ""),
  "/api-iubenda": recordCalls + iubenda("Rifiuta") + iubendaApi,
  "/api-missing": `${recordCalls}${iubenda("Rifiuta")}<script>window._iub = {};</script>`,
  "/api-failing": `${recordCalls}${iubenda("Rifiuta")}<script>
    window._iub = { cs: { api: { rejectAll() { throw new Error("not ready"); } } } };</script>`,
  "/api-late": `${recordCalls}<script>
    window.Cookiebot = { decline: () => { calls.push("decline"); drop("#CybotCookiebotDialog"); } };
    setTimeout(() => {
      const dialog = document.createElement("div");
      dialog.id = "CybotCookiebotDialog";
      dialog.innerHTML = "We use cookies <button>Allow all</button><button>Show details</button>";
      document.body.append(dialog);
    }, 2000);
  </script>`,
  "/sourcepoint-pay": `${recordCalls}
    <script>
      window._sp_ = { gdpr: { rejectAll: () => calls.push("rejectAll") } };
      addEventListener("message", (event) => {
        if (typeof event.data === "string") calls.push(event.data);
      });
    </script>
    <div id="sp_message_container_1">
      <iframe src="http://cmp.test/pay.html?message_id=2"></iframe></div>`,
  "cmp.test/pay.html": `
    <button class="sp_choice_type_11" onclick="parent.postMessage('accept', '*')">I agree</button>
    <button class="sp_choice_type_12" onclick="parent.postMessage('options', '*')">Options</button>
    <button class="sp_choice_type_13" onclick="parent.postMessage('pay', '*')">
      Reject and subscribe</button>`,
  "/cc-order": `<form id="order"><button class="cc-deny">Cancel order</button></form>
    ${cookieConsent('<button class="cc-deny">Reject all</button>')}`,
  "/cc-inside-form": `<form id="order">
    ${cookieConsent('<button class="cc-deny">Refuzoj</button>')}</form>`,
  "/cc-hidden-reject": cookieConsent(
    '<a role="button" class="cc-deny" style="display:none">Refuzoj</a>',
  ),
  "/cc-hidden-by-style": `<style>.cc-window .cc-deny { display: none }</style>
    ${cookieConsent('<a role="button" class="cc-deny">Refuzoj</a>')}`,
  "/cc-hidden-label": cookieConsent(
    '<a role="button" class="cc-deny" style="display:none">Decline</a>',
  ),
  "/cc-mislabelled": cookieConsent('<a role="button" class="cc-deny">Accept all</a>'),
  "/cc-pressed": cookieConsent('<button class="cc-deny" aria-pressed="true">Refuzoj</button>'),
  "/cc-conflicting": cookieConsent(
    '<button class="cc-deny" aria-label="Reject all">Accept all</button>',
  ),
  "/cc-conflicting-labelledby": cookieConsent(
    '<span id="name">Accept all</span><button class="cc-deny" aria-labelledby="name">Reject all</button>',
  ),
  "/cc-unfamiliar": cookieConsent('<button class="cc-deny">Refuzoj</button>'),
  "/cc-second-reject": cookieConsent(
    '<a role="button" class="cc-deny" style="display:none">Refuzoj</a><a role="button" class="cc-deny">Rifuzi</a>',
  ),
  "/onetrust-panel-reject": `${recordCalls}
    <div id="onetrust-consent-sdk">
      <div id="onetrust-banner-sdk">We use cookies
        <button>Accept All</button>
        <button id="onetrust-pc-btn-handler"
          onclick="document.querySelector('#onetrust-pc-sdk').style.display = 'block'">
          Cookie Settings</button></div>
      <div id="onetrust-pc-sdk" style="display:none">
        <button class="ot-pc-refuse-all-handler" onclick="drop('#onetrust-consent-sdk')">Refuzoj</button>
        <input type="checkbox" checked aria-label="Marketing"></div></div>`,
  "/hidden-platform-save": preferencesPage(
    `<div>${purposeSwitch("marketing", true)}</div>
     <button type="button" class="save-preference-btn-handler" style="display:none"
       onclick="saves.push('hidden')">Save</button>`,
  ),
  "/sourcepoint-stuck": `${recordCalls}
    <script>addEventListener("message", ({ data }) => calls.push(data));</script>
    <div id="sp_message_container_1">
      <iframe src="http://cmp.test/index.html?message_id=4"></iframe></div>`,
  ...Object.fromEntries(
    Object.entries(FRAME_CONTROLS).flatMap(([name, controls]) => [
      [
        `/sourcepoint-${name}`,
        `${recordCalls}
        <script>addEventListener("message", ({ data }) => calls.push(data));</script>
        <div id="sp_message_container_1">
          <iframe src="http://cmp.test/${name}.html?message_id=1"></iframe></div>`,
      ],
      [`cmp.test/${name}.html`, controls],
    ]),
  ),
  "/sourcepoint-options": `${recordCalls}
    <script>
      addEventListener("message", (event) => {
        if (typeof event.data !== "string") return;
        calls.push(event.data);
        if (event.data === "reject") drop("#sp_message_container_1");
      });
    </script>
    <div id="sp_message_container_1">
      <iframe src="http://cmp.test/options.html?message_id=3"></iframe></div>`,
  "cmp.test/options.html": `
    <button class="sp_choice_type_11" onclick="parent.postMessage('accept', '*')">I agree</button>
    <button class="sp_choice_type_12" id="options">Options</button>
    <script>
      document.querySelector("#options").addEventListener("click", () => {
        parent.postMessage("options", "*");
        const reject = document.createElement("button");
        reject.className = "sp_choice_type_REJECT_ALL";
        reject.textContent = "Reject all";
        reject.addEventListener("click", () => parent.postMessage("reject", "*"));
        document.body.append(reject);
      });
    </script>`,
  "/cookieconsent": bannerPage("<button>Allow cookies</button>", 'class="cc-window"'),
  "/late-banner": lateBanner(`
    banner.className = "cookie-banner";
    banner.innerHTML = "<button>Accept</button><button>Reject all</button>";
    document.body.append(banner);`),
  "/late-buttons": lateBanner(`
    banner.className = "cookie-banner";
    document.body.append(banner);
    setTimeout(() => {
      banner.innerHTML = "<button>Accept</button><button>Reject all</button>";
    }, 700);`),
  "/late-name": lateBanner(`
    banner.innerHTML = "<button>Accept</button><button>Reject all</button>";
    document.body.append(banner);
    setTimeout(() => (banner.className = "cookie-banner"), 700);`),
  "/accept-or-settings": bannerPage(
    '<button>Yes, I agree</button><a href="/settings">No, take me to settings</a>',
    'id="prompt" style="position:fixed;bottom:0"',
  ),
  "/unrelated-toolbar": bannerPage(
    "<button>OK</button>",
    'id="prompt" style="position:fixed;bottom:0" hidden',
  )
    .replace("We use cookies", "Unsaved changes")
    .replace(" hidden", ""),
  "/sourcepoint-ignored": `
    <div id="sp_message_container_1">
      <iframe src="http://cmp.test/index.html?message_id=1"></iframe>
    </div>`,
  "cmp.test/index.html": `
    <button class="sp_choice_type_11" onclick="parent.postMessage('accept', '*')">I agree</button>
    <button class="sp_choice_type_13" onclick="parent.postMessage('reject', '*')">No</button>`,
};
