import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";

import {
  AGREEING_ROWS,
  CONFLICTING_ROWS,
  CONFLICTING_SWITCHES,
  REFUSAL_SWITCHES,
  SHARED_PURPOSES,
  SHARED_REFUSALS,
  easylist,
  pages,
} from "./fixtures.js";
import { startHarness, waitFor } from "./harness.js";

setDefaultTimeout(30000);

let mirage;

beforeAll(async () => {
  mirage = await startHarness({ filters: { easylist }, pages });
});

afterAll(async () => {
  await mirage?.stop();
});

const clicksOn = async (path) => {
  const page = await mirage.open(`http://news.test${path}`);
  await waitFor(() => page.evaluate(() => clicks.length > 0), "a banner click");
  const clicks = await page.evaluate(() => window.clicks);
  await page.close();
  return clicks;
};

const savedOn = async (path) => {
  const page = await mirage.open(`http://news.test${path}`);
  await waitFor(() => page.evaluate(() => saves.length > 0), "the saved preferences");
  return page;
};

const wheelUntil = async (page, isScrolled) => {
  await page.bringToFront();
  await page.mouse.move(300, 300);
  await waitFor(async () => {
    await page.mouse.wheel(0, 700);
    return page.evaluate(isScrolled);
  }, "the wheel to scroll the page");
};

const visible = (page, selector) => page.locator(selector).isVisible();

describe.concurrent("cookie banners", () => {
  test.each([
    "/custom-element",
    "/video-site",
    "/dialog",
    "/late-banner",
    "/late-buttons",
    "/late-name",
  ])("rejects once and touches nothing else on %s", async (path) => {
    const [click, ...others] = await clicksOn(path);
    expect(["Reject all", "Decline"]).toContain(click);
    expect(others).toEqual([]);
  });

  test("changes no toggles once a banner has been rejected", async () => {
    const page = await mirage.open("http://news.test/toggles");
    await waitFor(() => page.evaluate(() => clicks.length > 0), "the rejection");
    await mirage.consentOutcome(page);
    expect(await page.evaluate(() => window.clicks)).toEqual(["Reject all"]);
    expect(await page.evaluate(() => window.changes)).toEqual([]);
    expect(await page.locator("#newsletter").isChecked()).toBe(true);
    await page.close();
  });

  test.each([
    ["body", "home cookies"],
    ["body", "gdpr"],
    ["body", "cookie-notice"],
    ["documentElement", "cookie-banner"],
  ])("does not mistake a whole page for a banner: %s.%s", async (on, name) => {
    const query = `on=${on}&class=${encodeURIComponent(name)}`;
    const [plain, banner] = await Promise.all([
      mirage.open(`http://news.test/marked-page?${query}`),
      mirage.open(`http://news.test/marked-page?${query}&banner`),
    ]);
    await waitFor(() => banner.evaluate(() => clicks.length > 0), "the real banner");
    await Bun.sleep(1200);
    expect(await banner.evaluate(() => window.clicks)).toEqual(["Reject all"]);
    expect(await plain.evaluate(() => window.clicks)).toEqual([]);
    for (const page of [plain, banner]) {
      expect(await visible(page, "#content")).toBe(true);
      expect(await page.locator("#newsletter").isChecked()).toBe(true);
    }
    await Promise.all([plain.close(), banner.close()]);
  });

  test.each(["/unknown-accept", "/zh-accept", "/fr-accept-only", "/pay-or-accept"])(
    "activates nothing when no label is known to reject on %s",
    async (path) => {
      const page = await mirage.open(`http://news.test${path}`);
      await mirage.consentOutcome(page);
      expect(await page.evaluate(() => window.clicks)).toEqual([]);
      expect(await page.evaluate(() => window.consents ?? [])).toEqual([]);
      await page.close();
    },
  );

  test.each([
    "/vendor-dialog",
    "/privacy-dialog",
    "/tracker-dialog",
    "/invitation-dialog",
    "/consent-form",
  ])("never answers or submits the form on %s", async (path) => {
    const page = await mirage.open(`http://news.test${path}`);
    await Bun.sleep(3500);
    expect(await page.evaluate(() => window.clicks)).toEqual([]);
    expect(await page.evaluate(() => window.submissions)).toBe(0);
    expect(await visible(page, "#dialog")).toBe(true);
    await page.close();
  });

  test.each([
    "/revealed-by-hidden",
    "/revealed-by-class",
    "/revealed-by-style",
    "/revealed-by-parent",
  ])("waits for a banner the page shows later on %s", async (path) => {
    const page = await mirage.open(`http://news.test${path}`);
    await Bun.sleep(1200);
    expect(await page.evaluate(() => window.clicks)).toEqual([]);
    await page.evaluate(() => window.reveal());
    await waitFor(() => page.evaluate(() => clicks.length > 0), "the rejection");
    expect(await page.evaluate(() => window.clicks)).toEqual(["Reject all"]);
    await page.close();
  });

  test.each([
    ["/locked-by-hidden-banner", ".fc-consent-root"],
    ["/iubenda-pay", "#iubenda-cs-banner"],
    ["/pay-or-manage", ".cookie-banner"],
    ["/locked-by-frame", ".cookie-banner"],
  ])("makes no choice and leaves the page scrollable on %s", async (path, banner) => {
    const page = await mirage.open(`http://news.test${path}`);
    await mirage.consentOutcome(page);
    expect(await page.evaluate(() => window.clicks)).toEqual([]);
    expect(await visible(page, banner)).toBe(false);
    await wheelUntil(page, () => window.scrollY > 0);
    await page.close();
  });

  test.each([
    ["/iubenda-reject", "Rifiuta"],
    ["/iubenda-unknown-language", "Refuzoj"],
  ])("uses the platform's reject control once on %s", async (path, label) => {
    const page = await mirage.open(`http://news.test${path}`);
    await mirage.consentOutcome(page);
    expect(await page.evaluate(() => window.clicks)).toEqual([label]);
    await page.close();
  });

  test.each([
    ["the reject inside the prompt, not one in a form elsewhere", "/cc-order", ["Reject all"]],
    ["no reject that would submit a form around the prompt", "/cc-inside-form", []],
    ["no reject the site hides", "/cc-hidden-reject", []],
    ["no reject a stylesheet hides", "/cc-hidden-by-style", []],
    ["no hidden reject with a known label", "/cc-hidden-label", []],
    ["no reject that is already on", "/cc-pressed", []],
    ["no reject that is labelled as accepting", "/cc-mislabelled", []],
    ["no reject whose text contradicts its aria-label", "/cc-conflicting", []],
    ["no reject whose text contradicts its aria-labelledby", "/cc-conflicting-labelledby", []],
    ["a reject in an unfamiliar language", "/cc-unfamiliar", ["Refuzoj"]],
    ["the reject that is shown when another is hidden", "/cc-second-reject", ["Rifuzi"]],
  ])("a platform's reject selector uses %s", async (_name, path, clicks) => {
    const page = await mirage.open(`http://news.test${path}`);
    expect(await mirage.consentOutcome(page)).toBe("hidden");
    expect(await page.evaluate(() => window.clicks)).toEqual(clicks);
    expect(await page.evaluate(() => window.submissions)).toBe(0);
    await page.close();
  });

  test("uses OneTrust's reject in the preference center only after opening it", async () => {
    const page = await mirage.open("http://news.test/onetrust-panel-reject");
    expect(await mirage.consentOutcome(page)).toBe("rejected");
    const clicks = await page.evaluate(() => window.clicks.map((label) => label.trim()));
    expect(clicks).toEqual(["Cookie Settings", "Refuzoj"]);
    await page.close();
  });

  test("saves with the button that is shown, not a hidden one of a platform", async () => {
    const page = await savedOn("/hidden-platform-save");
    expect(await page.evaluate(() => window.saves)).toEqual([{ marketing: false }]);
    await page.close();
  });

  test("hides a cookie prompt whose reject button would submit a form, without using it", async () => {
    const page = await mirage.open("http://news.test/cookie-form");
    await waitFor(async () => !(await visible(page, "#dialog")), "the prompt to hide");
    expect(await page.evaluate(() => window.clicks)).toEqual([]);
    expect(await page.evaluate(() => window.submissions)).toBe(0);
    await page.close();
  });

  test("activates the reject button inside a labelled group, not its first button", async () => {
    expect(await clicksOn("/wrapped-reject")).toEqual(["Reject all"]);
  });

  test.each([
    ["/reject-en", "Reject all cookies"],
    ["/reject-nl", "Alles weigeren"],
    ["/reject-es", "Rechazar todas"],
    ["/reject-pl", "Tylko niezbędne"],
    ["/reject-ja", "すべて拒否"],
    ["/fr-continue", "Continuer sans accepter"],
    ["/de-reject", "Ablehnen"],
  ])("rejects exactly once on %s", async (path, label) => {
    const page = await mirage.open(`http://news.test${path}`);
    await mirage.consentOutcome(page);
    expect(await page.evaluate(() => window.clicks)).toEqual([label]);
    await page.close();
  });

  test("turns a switch off once and leaves a checkbox in another form alone", async () => {
    const page = await savedOn("/one-switch");
    expect(await page.evaluate(() => window.saves)).toEqual([{ marketing: false }]);
    expect(await page.evaluate(() => window.changes)).toEqual(["marketing"]);
    expect(await page.locator("#unrelated").isChecked()).toBe(true);
    await page.close();
  });

  test("waits for a slow preferences panel instead of hiding it halfway", async () => {
    const page = await savedOn("/slow-preferences");
    expect(await page.evaluate(() => window.saves)).toEqual([{ marketing: false }]);
    await page.close();
  });

  test("leaves switches that are already off alone", async () => {
    const page = await savedOn("/switches-off");
    expect(await page.evaluate(() => window.saves)).toEqual([
      { marketing: false, statistics: false },
    ]);
    expect(await page.evaluate(() => window.changes)).toEqual([]);
    await page.close();
  });

  test("saves every optional purpose as off, and keeps it that way", async () => {
    const page = await savedOn("/preferences");
    const allOff = {
      marketing: false,
      statistics: false,
      partners: false,
      nonessential: false,
    };
    expect(await page.evaluate(() => window.saves)).toEqual([allOff]);
    await mirage.consentOutcome(page);
    expect(await page.evaluate(() => window.saves)).toEqual([allOff]);
    expect((await page.evaluate(() => window.changes)).toSorted()).toEqual([
      "marketing",
      "nonessential",
      "partners",
    ]);
    expect(await page.evaluate(() => window.accepted)).toBe(false);
    await page.close();
  });

  test.each([
    ["/stubborn-switch", ["marketing"]],
    ["/unreadable-switch", ["marketing"]],
    ["/locked-switch", ["statistics"]],
    ["/unnamed-objection", ["marketing"]],
    ["/payment-purpose", ["marketing"]],
    ["/mixed-refusal", ["marketing"]],
    ["/necessary-off", ["marketing"]],
  ])("does not save a choice it cannot confirm is off on %s", async (path, changes) => {
    const page = await mirage.open(`http://news.test${path}`);
    await waitFor(() => page.evaluate(() => window.changes.length > 0), "the switch to change");
    await mirage.consentOutcome(page);
    expect(await page.evaluate(() => window.saves)).toEqual([]);
    expect(await page.evaluate(() => window.changes)).toEqual(changes);
    await page.close();
  });

  test.each(
    REFUSAL_SWITCHES.flatMap((name, index) => [true, false].map((on) => [name, on, index])),
  )('neither changes nor saves a "%s" switch that reads %s', async (name, on, index) => {
    const page = await mirage.open(`http://news.test/refusal-switch-${index}-${on}`);
    expect(await mirage.consentOutcome(page)).toBe("hidden");
    expect(await page.evaluate(() => window.choices())).toEqual({ [name]: on });
    expect(await page.evaluate(() => window.changes)).toEqual([]);
    expect(await page.evaluate(() => window.saves)).toEqual([]);
    await page.close();
  });

  test.each([
    ...CONFLICTING_SWITCHES.map((names, index) => [
      names.join(" / "),
      `/conflicting-switch-${index}`,
    ]),
    ...CONFLICTING_ROWS.map((names, index) => [
      `${names.join(" / ")} in its row`,
      `/conflicting-row-${index}`,
    ]),
    ["Marketing / Disable marketing", "/conflicting-labelledby"],
  ])("neither changes nor saves a switch named %s", async (_names, path) => {
    const page = await mirage.open(`http://news.test${path}`);
    expect(await mirage.consentOutcome(page)).toBe("hidden");
    expect(await page.evaluate(() => window.changes)).toEqual([]);
    expect(await page.evaluate(() => window.saves)).toEqual([]);
    await page.close();
  });

  test.each([
    "/agreeing-names",
    "/aria-label-only",
    ...AGREEING_ROWS.map((_visible, index) => `/agreeing-row-${index}`),
  ])("turns off and saves a switch whose names agree on %s", async (path) => {
    const page = await savedOn(path);
    expect(await page.evaluate(() => window.saves)).toEqual([{ choice: false }]);
    await page.close();
  });

  test.each(Object.keys(SHARED_REFUSALS))(
    "leaves a refusal switch alone when several share a parent: %s",
    async (name) => {
      const page = await mirage.open(
        `http://news.test/shared-refusal-${name.replaceAll(" ", "-")}`,
      );
      expect(await mirage.consentOutcome(page)).toBe("hidden");
      expect((await page.evaluate(() => window.choices()))["Personalized ads"]).toBe(true);
      expect(await page.evaluate(() => window.saves)).toEqual([]);
      await page.close();
    },
  );

  test.each(Object.keys(SHARED_PURPOSES))(
    "saves ordinary switches that share a parent as off: %s",
    async (name) => {
      const page = await savedOn(`/shared-purposes-${name.replaceAll(" ", "-")}`);
      expect(await page.evaluate(() => window.saves)).toEqual([
        { Marketing: false, Statistics: false },
      ]);
      await page.close();
    },
  );

  test("leaves a necessary switch on and saves the rest as off", async () => {
    const page = await savedOn("/adjustable-necessary");
    expect(await page.evaluate(() => window.saves)).toEqual([
      { "Strictly necessary": true, marketing: false },
    ]);
    expect(await page.evaluate(() => window.changes)).toEqual(["marketing"]);
    await page.close();
  });

  test("keeps an objection that is already set", async () => {
    const page = await savedOn("/objection");
    expect(await page.evaluate(() => window.saves)).toEqual([
      { marketing: false, objection: true },
    ]);
    await page.close();
  });

  test("hides accept-or-settings banners without consenting", async () => {
    const page = await mirage.open("http://news.test/accept-or-settings");
    expect(await mirage.consentOutcome(page)).toBe("hidden");
    expect(await visible(page, "#prompt")).toBe(false);
    expect(await page.evaluate(() => window.clicks)).toEqual([]);
    expect(page.url()).toBe("http://news.test/accept-or-settings");
    await page.close();
  });

  test("leaves unrelated floating controls alone", async () => {
    const page = await mirage.open("http://news.test/unrelated-toolbar");
    await Bun.sleep(3000);
    expect(await visible(page, "#prompt")).toBe(true);
    await page.close();
  });

  test.each([
    ["rejected", "/rejected-banner", ["Reject all"]],
    ["rejected", "/rejected-by-hiding", ["Reject all"]],
    ["hidden", "/reject-pressed", []],
    ["hidden", "/reject-checked", []],
    ["hidden", "/reject-not-pressed", ["Reject all"]],
    ["hidden", "/ignored-reject", ["Reject all"]],
    ["hidden", "/returning-banner", ["Reject all"]],
    ["hidden", "/fr-accept-only", []],
    ["hidden", "/iubenda-pay", []],
    ["unsupported", "/inline-notice", []],
    ["rejected", "/vanishing-notice", ["Reject all"]],
    ["absent", "/unrelated-toolbar", []],
    ["rejected", "/reject-adds-classes", ["Required only"]],
    ["hidden", "/trustarc-without-reject", []],
    ["hidden", "/clipped-banner", ["Reject all"]],
  ])("ends %s on %s", async (outcome, path, clicks) => {
    const page = await mirage.open(`http://news.test${path}`);
    expect(await mirage.consentOutcome(page)).toBe(outcome);
    expect(await page.evaluate(() => window.clicks)).toEqual(clicks);
    await page.close();
  });

  test.each(["/locked-by-prompt-style", "/locked-by-site-class", "/locked-again-by-site-class"])(
    "lets the wheel scroll the page after hiding a paid prompt on %s",
    async (path) => {
      const page = await mirage.open(`http://news.test${path}`);
      expect(await mirage.consentOutcome(page)).toBe("hidden");
      await Bun.sleep(1300);
      await wheelUntil(page, () => window.scrollY > 0);
      expect(await page.evaluate(() => window.clicks)).toEqual([]);
      await page.close();
    },
  );

  test.each(["/app-shell", "/app-shell-inline"])(
    "leaves a page that scrolls inside itself alone on %s",
    async (path) => {
      const page = await mirage.open(`http://news.test${path}`);
      expect(await mirage.consentOutcome(page)).toBe("hidden");
      await Bun.sleep(3300);
      await wheelUntil(page, () => document.querySelector("#feed").scrollTop > 0);
      expect(await page.evaluate(() => getComputedStyle(document.body).overflow)).toBe("hidden");
      await page.close();
    },
  );

  test("still finishes when a notice comes and goes as detection ends", async () => {
    const page = await mirage.open("http://news.test/brief-notice");
    expect(await mirage.consentOutcome(page, 20000)).toBe("absent");
    await page.close();
  });

  test("leaves an unsupported prompt exactly as the site made it", async () => {
    const page = await mirage.open("http://news.test/inline-notice");
    const before = await page.locator("#notice").evaluate((el) => el.outerHTML);
    expect(await mirage.consentOutcome(page)).toBe("unsupported");
    expect(await page.locator("#notice").evaluate((el) => el.outerHTML)).toBe(before);
    expect(await visible(page, "#notice")).toBe(true);
    await page.close();
  });

  test("stops unlocking scrolling a few seconds after hiding a banner", async () => {
    const page = await mirage.open("http://news.test/relocked");
    expect(await mirage.consentOutcome(page)).toBe("hidden");
    await Bun.sleep(4000);
    await page.evaluate(() => lock());
    await Bun.sleep(1200);
    expect(await page.evaluate(() => document.body.style.overflow)).toBe("hidden");
    await page.close();
  });

  test("keeps another dialog open when it hides a cookie notice inside it", async () => {
    const page = await mirage.open("http://news.test/sign-in-dialog");
    expect(await mirage.consentOutcome(page)).toBe("hidden");
    expect(await visible(page, "#sign-in input")).toBe(true);
    await page.close();
  });

  test.each(["/modal-prompt", "/wrapped-modal"])(
    "keeps the page usable behind %s",
    async (path) => {
      const page = await mirage.open(`http://news.test${path}`);
      expect(await mirage.consentOutcome(page)).toBe("hidden");
      await page.locator("#outside").click();
      expect(await page.evaluate(() => window.used)).toBe(true);
      await page.close();
    },
  );

  test.each(["/cookieconsent", "/locked-by-hidden-banner", "/sourcepoint-ignored"])(
    "never writes a consent record into the site's storage on %s",
    async (path) => {
      const page = await mirage.open(`http://news.test${path}`);
      await Bun.sleep(1500);
      expect(await page.evaluate(() => Object.keys(localStorage))).toEqual([]);
      await page.close();
    },
  );

  test("gives the page no sign of its state", async () => {
    const page = await mirage.open("http://news.test/ignored-reject");
    await mirage.consentOutcome(page);
    expect(
      await page.evaluate(() => [
        "mirageContent" in window,
        document.documentElement.getAttributeNames().join(),
        Object.keys(document.body.dataset).join(),
      ]),
    ).toEqual([false, expect.stringMatching(/^(style)?$/), ""]);
    await page.close();
  });

  test.each([
    [
      "one call for the platform whose prompt is shown",
      "/api-onetrust",
      "rejected",
      ["RejectAll", "Close"],
      [],
    ],
    ["one call through the TCF API", "/api-tcf", "rejected", ["postCustomConsent"], []],
    ["one call for a prompt that appears later", "/api-late", "rejected", ["decline"], []],
    [
      "Cookiebot's custom consent, then closes its dialog",
      "/api-cookiebot-custom",
      "rejected",
      ["false,false,false", "hide"],
      [],
    ],
    ["one call for Iubenda", "/api-iubenda", "rejected", ["rejectAll"], []],
    ["no call without a prompt", "/api-without-prompt", "absent", [], []],
    ["no call for an API inside a frame", "/api-in-frame", "rejected", [], ["Reject All"]],
    ["no call when rejecting costs money", "/api-iubenda-pay", "hidden", [], []],
    ["the reject control when the API is missing", "/api-missing", "hidden", [], ["Rifiuta"]],
    ["the reject control when the API fails", "/api-failing", "hidden", [], ["Rifiuta"]],
    ["a reject in a Sourcepoint frame once", "/sourcepoint-stuck", "hidden", ["reject"], []],
    ["no choice in a paid Sourcepoint frame", "/sourcepoint-pay", "hidden", [], []],
    ["no conflicting reject in a frame", "/sourcepoint-conflicting-reject", "hidden", [], []],
    ["no reject in a frame that is already on", "/sourcepoint-pressed-reject", "hidden", [], []],
    ["no conflicting options in a frame", "/sourcepoint-conflicting-options", "hidden", [], []],
    [
      "no conflicting reject after the options of a frame",
      "/sourcepoint-conflicting-later-reject",
      "hidden",
      ["options"],
      [],
    ],
    [
      "the options of a Sourcepoint frame",
      "/sourcepoint-options",
      "rejected",
      ["options", "reject"],
      [],
    ],
  ])("uses %s", async (_name, path, outcome, calls, clicks) => {
    const page = await mirage.open(`http://news.test${path}`);
    await Bun.sleep(5500);
    expect(await mirage.consentOutcome(page)).toBe(outcome);
    expect(await page.evaluate(() => window.calls)).toEqual(calls);
    expect(await page.evaluate(() => window.clicks)).toEqual(clicks);
    expect(await page.evaluate(() => typeof window.didomiOnReady)).toBe("undefined");
    await page.close();
  });

  test.serial("calls no consent API on a site with a cookie exception", async () => {
    await mirage.send({ type: "COOKIE_ALLOW_SITE", domain: "news.test" });
    const page = await mirage.open("http://news.test/api-onetrust");
    await Bun.sleep(3500);
    const calls = await page.evaluate(() => window.calls);
    await page.close();
    await mirage.send({ type: "COOKIE_BLOCK_SITE", domain: "news.test" });
    expect(calls).toEqual([]);
  });

  test("refuses consent API requests that do not come from a web page", async () => {
    const answer = await mirage.send({ type: "CONSENT_API_REJECT", platform: "onetrust" });
    expect(answer).toEqual({ ok: false, error: "not a page's top frame" });
  });
});
