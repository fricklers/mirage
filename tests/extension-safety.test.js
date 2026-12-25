import { describe, expect, test } from "bun:test";
import vm from "node:vm";

import { CONSENT_SCRIPT_FILES } from "../lib/content-scripts.js";

const contentCode = await Bun.file(new URL("../content/anti-adblock.js", import.meta.url)).text();
const cookieConsentCode = (
  await Promise.all(
    CONSENT_SCRIPT_FILES.map((file) => Bun.file(new URL(`../${file}`, import.meta.url)).text()),
  )
).join("\n");

function createContentContext() {
  class FakeXHR {
    open() {}
    send() {}
    addEventListener() {}
    removeEventListener() {}
  }
  class FakeStorage {
    setItem() {}
  }

  const window = {
    fetch() {},
    getComputedStyle() {
      return { length: 0, getPropertyValue() {}, item() {}, getPropertyPriority() {} };
    },
  };
  const navigator = { sendBeacon: () => true };
  const document = {
    readyState: "loading",
    addEventListener() {},
    querySelector: () => null,
    querySelectorAll: () => [],
  };
  const context = vm.createContext({
    window,
    navigator,
    document,
    XMLHttpRequest: FakeXHR,
    Storage: FakeStorage,
    location: { href: "https://example.com/", hostname: "example.com" },
    URL,
    Response,
    DOMException,
    Event,
    setTimeout: () => 0,
  });

  vm.runInContext(contentCode, context, { filename: "anti-adblock.js" });
  return { context, window, navigator, FakeStorage };
}

function createClock() {
  const timers = new Map();
  let now = 0;
  let nextId = 1;
  return {
    setTimeout(callback, delay) {
      timers.set(nextId, { callback, at: now + delay });
      return nextId++;
    },
    clearTimeout: (id) => timers.delete(id),
    get pending() {
      return timers.size;
    },
    advance(ms) {
      const end = now + ms;
      for (;;) {
        const due = [...timers].filter(([, { at }]) => at <= end);
        if (due.length === 0) break;
        const [id, timer] = due.reduce((first, next) => (next[1].at < first[1].at ? next : first));
        now = timer.at;
        timers.delete(id);
        timer.callback();
      }
      now = end;
    },
  };
}

const isControlSelector = (selector) => selector.startsWith("button, a[role");

async function runCookieConsent(hostname, buttonText = "", options = {}) {
  let clicked = 0;
  const clickedLabels = [];
  let removed = 0;
  let containerLookups = 0;
  let documentQueries = 0;
  const countLookup = (selector) => {
    if (selector.includes("cookie-banner")) containerLookups++;
  };
  const clock = createClock();
  const classList = { remove() {}, contains: () => false };
  const root = {
    tagName: "BODY",
    localName: "body",
    getAttribute: () => null,
    classList,
    style: {},
    matches: () => false,
    querySelector: () => null,
    querySelectorAll: (selector) => (isControlSelector(selector) ? buttons : []),
  };
  const documentElement = { tagName: "HTML", classList, style: {} };
  const bannerName = options.platformReject ? "iubenda-cs-container" : "cookie-banner";
  const banner = {
    isConnected: true,
    contains: (node) => node === banner || buttons.includes(node),
    tagName: "DIV",
    localName: "div",
    textContent: "Cookie preferences",
    style: { setProperty() {} },
    getAttribute: (name) => (name === "class" ? bannerName : null),
    matches(selector) {
      countLookup(selector);
      return selector.includes(bannerName);
    },
    closest: (selector) => (banner.matches(selector) ? banner : null),
    querySelector: () => null,
    querySelectorAll(selector) {
      if (selector.includes(".iubenda-cs-reject-btn")) return buttons.slice(-1);
      return isControlSelector(selector) ? buttons : [];
    },
  };
  const makeButton = (label) => ({
    tagName: "BUTTON",
    localName: "button",
    parentElement: root,
    offsetWidth: options.hiddenByMirage ? 0 : 100,
    offsetHeight: options.hiddenByMirage ? 0 : 30,
    offsetParent: options.hiddenByMirage ? null : root,
    textContent: label,
    value: "",
    getAttribute(name) {
      if (name === "class") return "consent-row";
      return name === "aria-label" ? "" : null;
    },
    matches(selector) {
      countLookup(selector);
      return selector.startsWith("button, a");
    },
    closest(selector) {
      countLookup(selector);
      return options.hiddenByMirage && selector.includes(bannerName) ? banner : null;
    },
    querySelector: () => null,
    click() {
      clicked++;
      clickedLabels.push(label);
    },
  });
  const buttons = [buttonText].flat().filter(Boolean).map(makeButton);
  const removable = {
    tagName: "DIV",
    localName: "div",
    contains: (node) => node === removable,
    textContent: "",
    style: { setProperty() {} },
    getAttribute: () => null,
    matches: () => false,
    closest: () => null,
    querySelectorAll: () => [],
    click() {},
    dispatchEvent() {},
    remove() {
      removed++;
    },
  };
  const document = {
    body: root,
    documentElement,
    defaultView: { getComputedStyle: () => ({ backgroundColor: "transparent" }) },
    querySelector(selector) {
      documentQueries++;
      const isPlatformReject = selector.startsWith(".iubenda-cs-reject-btn");
      if (options.platformReject && isPlatformReject) return buttons.at(-1);
      return options.platformReject && selector.startsWith(".iubenda-cs-container") ? banner : null;
    },
    querySelectorAll(selector) {
      documentQueries++;
      if (selector === "*") return options.hiddenByMirage ? [banner, ...buttons] : buttons;
      return isControlSelector(selector) ? buttons : [removable];
    },
  };
  const mutationCallbacks = [];
  let observing = 0;
  class FakeMutationObserver {
    constructor(callback) {
      mutationCallbacks.push(callback);
    }
    observe() {
      this.isActive = true;
      observing++;
    }
    disconnect() {
      if (this.isActive) observing--;
      this.isActive = false;
    }
  }

  const context = vm.createContext({
    chrome: {
      runtime: { sendMessage: options.sendMessage ?? (async () => ({ ok: true, called: false })) },
      storage: {
        local: {
          get: async () => ({ active: true, cookieAllowlist: [] }),
        },
      },
    },
    document,
    location: { href: `https://${hostname}/`, hostname },
    MutationObserver: FakeMutationObserver,
    Node: { ELEMENT_NODE: 1, DOCUMENT_POSITION_FOLLOWING: 4 },
    URL,
    Event,
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
  });

  await vm.runInContext(cookieConsentCode, context, { filename: "consent-scripts.js" });
  await Bun.sleep(0);
  return {
    clickedLabels,
    get clicked() {
      return clicked;
    },
    get containerLookups() {
      return containerLookups;
    },
    get documentQueries() {
      return documentQueries;
    },
    get observing() {
      return observing;
    },
    get state() {
      return context.mirageContent.lifecycle.state;
    },
    get removed() {
      return removed;
    },
    clock,
    addNode(node) {
      const record = { type: "childList", target: root, addedNodes: [node] };
      for (const callback of mutationCallbacks) callback([record]);
    },
    changeAttribute(target, attributeName) {
      const record = { type: "attributes", target, attributeName, addedNodes: [] };
      for (const callback of mutationCallbacks) callback([record]);
    },
  };
}

const fakeElement = (localName, className, children = []) => ({
  nodeType: 1,
  localName,
  getAttribute: (name) => (name === "class" ? className : null),
  matches: (selector) => selector.includes(`"${className}"`),
  contains: (node) => children.includes(node),
  querySelectorAll: (selector) => (selector === "*" ? children : []),
});

describe("MAIN-world compatibility wrappers", () => {
  test("leave wrapped browser APIs writable and configurable", () => {
    const { context, window, navigator, FakeStorage } = createContentContext();
    const targets = [
      [window, "fetch"],
      [window, "getComputedStyle"],
      [navigator, "sendBeacon"],
      [FakeStorage.prototype, "setItem"],
    ];

    for (const [owner, key] of targets) {
      const descriptor = Object.getOwnPropertyDescriptor(owner, key);
      expect(descriptor?.writable).toBe(true);
      expect(descriptor?.configurable).toBe(true);
    }

    expect(() =>
      vm.runInContext('"use strict"; window.fetch = function replacement() {};', context),
    ).not.toThrow();
  });
});

const constantSource = (name) => {
  const start = cookieConsentCode.indexOf(`const ${name} =`);
  return cookieConsentCode.slice(start, cookieConsentCode.indexOf(";\n", start) + 1);
};

const platformReject = (label) =>
  runCookieConsent("example.com", ["Accetta", label], {
    hiddenByMirage: true,
    platformReject: true,
  });

const containerLookups = async (controls) => {
  const labels = Array.from({ length: controls }, (_, index) => `Vendor ${index}`);
  const run = await runCookieConsent("example.com", labels, { hiddenByMirage: true });
  run.clock.advance(9500);
  expect(run.clickedLabels).toEqual([]);
  return run.containerLookups;
};

describe("cookie consent safety boundaries", () => {
  test("does not treat arbitrary privacy subdomains as full-page consent flows", async () => {
    const run = await runCookieConsent("privacy.example.com", "Reject deletion request");
    expect(run.clicked).toBe(0);
  });

  test("keeps known full-page consent hosts working", async () => {
    const run = await runCookieConsent("consent.google.com", "Reject all");
    expect(run.clicked).toBe(1);
  });

  test.each([
    "Tout accepter",
    "Aceptar todo",
    "Accetta tutti",
    "Alles accepteren",
    "Yes, I'm happy",
    "全部接受",
    "Informations",
    "Save",
    "Submit",
    "Continue",
    "Confirm",
    "Next",
    "Reject and subscribe",
    "Decline invitation",
    "Don't reject",
    "No rechazar",
    "Non rifiutare",
    "Nicht ablehnen",
    "不拒绝",
    "Accept necessary and marketing",
    "Only necessary and marketing",
    "Accept all, not only necessary",
    "Continue with recommended settings",
  ])("takes no action on the label %p", async (label) => {
    const run = await runCookieConsent("example.com", ["Accept all", label], {
      hiddenByMirage: true,
    });
    expect(run.clickedLabels).toEqual([]);
  });

  test.each([
    "Reject all",
    "REJECT ALL",
    "Decline",
    "Reject non-essential cookies",
    "Reject all except necessary",
    "I don’t agree",
    "Do not consent",
    "Only necessary",
    "Use necessary cookies only",
    "Accept only essential cookies",
    "Accept necessary cookies",
    "Alle ablehnen",
    "Ablehnen",
    "Continuer sans accepter",
    "Nur notwendige Cookies",
    "Nur erforderliche Cookies akzeptieren",
    "Tout refuser",
    "Uniquement les cookies nécessaires",
    "Rechazar todas las cookies",
    "Solo necesarias",
    "Rifiuta tutti",
    "Solo cookie necessari",
    "Rejeitar todos",
    "Apenas necessários",
    "Alleen noodzakelijke cookies",
    "Odrzuć wszystkie",
    "Tümünü reddet",
    "Kun nødvendige",
    "Avvisa alla",
    "Hylkää kaikki",
    "Odmítnout vše",
    "Отклонить все",
    "Только необходимые",
    "すべて拒否する",
    "全部拒绝",
    "모두 거부",
  ])("rejects with the label %p", async (label) => {
    const run = await runCookieConsent("example.com", ["Accept all", label], {
      hiddenByMirage: true,
    });
    expect(run.clickedLabels).toEqual([label]);
  });

  test("looks containers up per consent area, not per control", async () => {
    const few = await containerLookups(20);
    expect(few).toBeLessThan(150);
    expect(await containerLookups(2000)).toBe(few);
  });

  test.each([
    "Reject and subscribe",
    "Reject and pay",
    "Decline and purchase a pass",
    "Reject for €1.99",
    "Continue without accepting for 2,99 € per month",
    "Rifiuta e abbonati",
    "Rifiuta e acquista",
    "Ablehnen und abonnieren",
    "Ablehnen und kostenpflichtig weiterlesen",
    "Refuser et s'abonner",
    "Refuser et s’abonner",
    "Refuser et payer",
    "Rechazar y suscribirse",
    "Rechazar y pagar",
    "Rejeitar e assinar",
    "Weigeren en abonneren",
    "Odrzuć i zapłać",
    "Odrzuć i subskrybuj",
    "Reddet ve abone ol",
    "Afvis og køb abonnement",
    "Avvisa och prenumerera",
    "Hylkää ja tilaa",
    "Odmítnout a předplatit",
    "Отклонить и подписаться",
    "拒否して購読する",
    "拒绝并订阅",
    "거부하고 구독",
  ])("does not use a platform reject control labelled %p", async (label) => {
    expect((await platformReject(label)).clickedLabels).toEqual([]);
  });

  test.each(["Rifiuta", "Refuzoj", "Only necessary", "Refuzoj platformojn"])(
    "uses a platform reject control labelled %p",
    async (label) => {
      expect((await platformReject(label)).clickedLabels).toEqual([label]);
    },
  );

  test("finishes when the extension was reloaded under the page", async () => {
    const run = await runCookieConsent("example.com", ["Accetta", "Rifiuta"], {
      hiddenByMirage: true,
      platformReject: true,
      sendMessage() {
        throw new Error("Extension context invalidated.");
      },
    });
    run.clock.advance(20000);
    expect(run.clickedLabels).toEqual(["Rifiuta"]);
    expect(run.state).toBe("hidden");
    expect(run.observing).toBe(0);
  });

  test("does not remove page elements after retries find no consent UI", async () => {
    const run = await runCookieConsent("example.com");
    run.clock.advance(20000);
    expect(run.removed).toBe(0);
  });

  test("rescans only when an added element could be a banner", async () => {
    const run = await runCookieConsent("example.com");
    const scheduled = run.clock.pending;

    run.addNode(fakeElement("article", "story-card", [fakeElement("button", "save")]));
    expect(run.clock.pending).toBe(scheduled);

    run.addNode(fakeElement("div", "wrapper", [fakeElement("div", "cookie-bar")]));
    expect(run.clock.pending).toBe(scheduled + 1);
  });

  test("never searches the whole page again when there is no banner", async () => {
    const run = await runCookieConsent("example.com");
    const afterFirstPass = run.documentQueries;
    expect(afterFirstPass).toBeGreaterThan(0);
    for (let second = 0; second < 15; second++) {
      for (let count = 0; count < 20; count++) {
        run.addNode(fakeElement("article", "story-card", [fakeElement("button", "save")]));
        run.changeAttribute(fakeElement("article", "story-card"), "class");
        run.changeAttribute(fakeElement("article", "story-card"), "style");
      }
      run.clock.advance(1000);
    }
    expect(run.documentQueries).toBe(afterFirstPass);
  });

  test("the quick name check covers every known banner selector", () => {
    const [selectors, hint] = vm.runInNewContext(`(() => {
      ${constantSource("CONSENT_CONTAINER_SELECTOR")}
      ${constantSource("CONSENT_NAME_HINT_RE")}
      return [CONSENT_CONTAINER_SELECTOR.split(", "), CONSENT_NAME_HINT_RE];
    })()`);
    expect(selectors.length).toBeGreaterThan(80);
    expect(selectors.filter((selector) => !hint.test(selector))).toEqual([]);
  });
});
