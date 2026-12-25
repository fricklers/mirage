import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  setDefaultTimeout,
  test,
} from "bun:test";

import { startHarness, waitFor } from "./harness.js";

setDefaultTimeout(30000);

const easylist = {
  domains: ["ads.test"],
  network: ["||cdn.test/ads/$script"],
  cosmetic: ["##.listed-ad", "frame.test#?#.card:has-text(Sponsored)"],
};
const pages = {
  "/": `<div class="listed-ad">Listed</div><div class="ad-banner">Built in</div>
    <div class="card">Sponsored</div>`,
  "/embeds": '<iframe src="http://frame.test/"></iframe>',
  "/sourcepoint": `<div id="sp_message_container_1">
      <iframe src="http://cmp.test/consent?message_id=1"></iframe>
    </div>
    <script>addEventListener("message", ({ data }) => (window.choice = data));</script>`,
  "/consent": `<button class="sp_choice_type_11"
    onclick="parent.postMessage('accept', '*')">I agree</button>
    <button class="sp_choice_type_13"
    onclick="parent.postMessage('reject', '*')">No</button>`,
  "/cookies": '<div class="cookie-banner">We use cookies <button>Reject all</button></div>',
};

const BAIT = '"adblock":false';

let mirage;

beforeAll(async () => {
  mirage = await startHarness({ filters: { easylist }, pages });
});

afterAll(async () => {
  await mirage?.stop();
});

afterEach(async () => {
  const { allowlist, cookieAllowlist } = await mirage.stored(["allowlist", "cookieAllowlist"]);
  for (const domain of allowlist) await mirage.send({ type: "REMOVE_FROM_ALLOWLIST", domain });
  for (const domain of cookieAllowlist) await mirage.send({ type: "COOKIE_BLOCK_SITE", domain });
});

const setGroup = (active) =>
  mirage.send({ type: "SET_COMPATIBILITY_GROUP_ACTIVE", id: "observability", active });
const visible = (page, selector) => page.locator(selector).isVisible();
const sun = (popup) => popup.locator("#sun");
const loadsAd = (pageUrl) => mirage.loads(pageUrl, "http://ads.test/a.js");
const pause = (domain) => mirage.send({ type: "ADD_TO_ALLOWLIST", domain });

const expectOnPage = async (url, quietMs, read, expected) => {
  const page = await mirage.open(url);
  await Bun.sleep(quietMs);
  const deadline = Date.now() + 10000;
  let seen = await read(page);
  while (!Bun.deepEquals(seen, expected) && Date.now() < deadline) {
    await Bun.sleep(100);
    seen = await read(page);
  }
  await page.close();
  expect(seen).toEqual(expected);
};

const expectAdsShown = (url, expected) =>
  expectOnPage(
    url,
    400,
    async (page) => [await visible(page, ".listed-ad"), await visible(page, ".ad-banner")],
    expected,
  );

const expectInFrame = (url, expected) =>
  expectOnPage(
    url,
    600,
    async (page) => {
      const frame = page.frames()[1];
      return {
        listed: await visible(frame, ".listed-ad"),
        text: await visible(frame, ".card"),
        builtIn: await visible(frame, ".ad-banner"),
        patched: (await frame.evaluate(async () => (await fetch("/fab.js")).text())).includes(BAIT),
      };
    },
    expected,
  );

const expectConsentChoice = (url, expected) =>
  expectOnPage(url, 1500, (page) => page.evaluate(() => window.choice ?? null), expected);

const expectBannerShown = (url, expected) =>
  expectOnPage(url, 1500, (page) => visible(page, ".cookie-banner"), expected);

describe("a paused site in the popup", () => {
  test("covers its subdomains, says which entry does it, and resumes that entry", async () => {
    await pause("news.test");
    expect(await loadsAd("http://sports.news.test/")).toBe(true);
    const popup = await mirage.openPopup("http://sports.news.test/");
    await popup.getByText("Paused for news.test").waitFor();
    await popup.getByText("Block ads on news.test").waitFor();
    await sun(popup).click();
    await popup.getByText("Blocking ads", { exact: true }).waitFor();
    await popup.close();
    expect((await mirage.stored("allowlist")).allowlist).toEqual([]);
    expect(await loadsAd("http://sports.news.test/")).toBe(false);
  });

  test("does not cover a site whose name only ends the same", async () => {
    await pause("news.test");
    const popup = await mirage.openPopup("http://xnews.test/");
    await popup.getByText("Blocking ads", { exact: true }).waitFor();
    await popup.close();
    expect(await loadsAd("http://xnews.test/")).toBe(false);
  });

  test("covers the name written with a final dot everywhere", async () => {
    await pause("news.test");
    const popup = await mirage.openPopup("http://news.test./");
    await popup.getByText("Paused on this site").waitFor();
    await popup.close();
    expect(await loadsAd("http://news.test./")).toBe(true);
    await expectAdsShown("http://news.test./", [true, true]);
  });
});

describe("a cookie exception in the popup", () => {
  test("covers subdomains, says which entry does it, and ends with that entry", async () => {
    await mirage.send({ type: "COOKIE_ALLOW_SITE", domain: "news.test" });
    const popup = await mirage.openPopup("http://sports.news.test/");
    await popup.getByText("Turned off for news.test").waitFor();
    expect(await popup.locator("#cookie-switch").isChecked()).toBe(false);
    await expectBannerShown("http://sports.news.test/cookies", true);
    await popup.locator("#cookie-switch").click();
    await waitFor(
      async () => (await mirage.stored("cookieAllowlist")).cookieAllowlist.length === 0,
      "the exception to end",
    );
    await waitFor(async () => !(await visible(popup, "#cookie-note")), "the note to go");
    expect(await popup.locator("#cookie-switch").isChecked()).toBe(true);
    await popup.close();
    await expectBannerShown("http://sports.news.test/cookies", false);
  });
});

describe("frames from another site", () => {
  test("have ads hidden and patches applied when nothing is paused", async () => {
    await expectInFrame("http://news.test/embeds", {
      listed: false,
      text: false,
      builtIn: false,
      patched: true,
    });
  });

  test("inside a paused page show listed ads, and keep what Chrome attaches by address", async () => {
    await pause("news.test");
    await expectInFrame("http://sports.news.test/embeds", {
      listed: true,
      text: true,
      builtIn: false,
      patched: true,
    });
  });

  test("from a paused site follow the page they are in, except what Chrome attaches by address", async () => {
    await pause("frame.test");
    await expectInFrame("http://news.test/embeds", {
      listed: false,
      text: false,
      builtIn: true,
      patched: false,
    });
  });

  test.each(["news.test", "sports.news.test", "news.test."])(
    "make no consent choice inside %s when it has a cookie exception",
    async (host) => {
      await expectConsentChoice(`http://${host}/sourcepoint`, "reject");
      await mirage.send({ type: "COOKIE_ALLOW_SITE", domain: "news.test" });
      await expectConsentChoice(`http://${host}/sourcepoint`, null);
    },
  );

  test("follow the page they are in, not a cookie exception for their own site", async () => {
    await mirage.send({ type: "COOKIE_ALLOW_SITE", domain: "cmp.test" });
    await expectConsentChoice("http://news.test/sourcepoint", "reject");
  });

  test("the service worker answers the consent question for frames in a tab only", async () => {
    expect(await mirage.send({ type: "GET_CONSENT_HANDLING" })).toEqual({
      ok: false,
      error: "not a page in a tab",
    });
  });
});

describe("a site where blocking would break the product", () => {
  const url = "http://app.sentry.io/";

  afterEach(async () => {
    await setGroup(true);
  });

  test("your own block rule wins there, a list still does not", async () => {
    const { id } = await mirage.send({
      type: "ADD_CUSTOM_RULE",
      pattern: "||custom.test^",
      ruleType: "block",
    });
    const custom = await mirage.loads(url, "http://custom.test/a.js");
    const listed = await loadsAd(url);
    await mirage.send({ type: "DELETE_CUSTOM_RULE", id });
    expect({ custom, listed }).toEqual({ custom: false, listed: true });
    await expectAdsShown(url, [true, true]);
  });

  test("the popup says Mirage holds back, names the group, and can turn it off", async () => {
    const popup = await mirage.openPopup(url);
    await popup.getByText("Not blocking ads here").waitFor();
    await popup.getByText("It belongs to the group Observability").waitFor();
    expect(await visible(popup, "#cookie-row")).toBe(true);
    await popup.getByText("Block ads on this whole group").waitFor();
    await sun(popup).click();
    await popup.getByText("Blocking ads", { exact: true }).waitFor();
    expect(await visible(popup, "#group-note")).toBe(false);
    await popup.close();

    expect(await loadsAd(url)).toBe(false);
    await expectAdsShown(url, [false, false]);
    const page = await mirage.open(url);
    const bait = await page.evaluate(async () => (await fetch("/fab.js")).text());
    await page.close();
    expect(bait).toContain(BAIT);

    const other = await mirage.openPopup("http://my.outbrain.com/");
    await other.getByText("It belongs to the group Outbrain").waitFor();
    await other.close();
    expect(await loadsAd("http://my.outbrain.com/")).toBe(true);
    expect(mirage.requested("my.outbrain.com/")).toBe(true);
  });

  test("a pause there is shown as a pause", async () => {
    await pause("sentry.io");
    const popup = await mirage.openPopup(url);
    await popup.getByText("Paused for sentry.io").waitFor();
    expect(await visible(popup, "#group-note")).toBe(false);
    await sun(popup).click();
    await popup.getByText("Not blocking ads here").waitFor();
    await popup.close();
  });

  test("each group has a switch in Settings", async () => {
    const { options } = mirage;
    await options.reload();
    await options.getByText("Where ads are left alone").click();
    const observability = options.getByRole("switch", { name: "Observability" });
    expect(await observability.isChecked()).toBe(true);
    await observability.click();
    await options.getByText("Observability: ads are now blocked").waitFor();
    expect((await mirage.stored("compatibilityGroupsOff")).compatibilityGroupsOff).toEqual([
      "observability",
    ]);
    expect(await loadsAd(url)).toBe(false);
    await waitFor(async () => !(await observability.isChecked()), "the switch to be off");
    await observability.click();
    await options.getByText("Observability: ads are left alone").waitFor();
    expect(await loadsAd(url)).toBe(true);
  });
});

describe("the settings page", () => {
  test("says when a listed site is also covered by another entry", async () => {
    await pause("news.test");
    await mirage.send({ type: "COOKIE_ALLOW_SITE", domain: "sports.news.test" });
    const row = mirage.options.locator("#sites li", { hasText: "sports.news.test" });
    await row.getByText("Cookie banners shown. Ads shown because of news.test").waitFor();
  });
});

describe("addresses that are not domain names", () => {
  test.each(["localhost", "127.0.0.1", "[::1]"])("%s can be paused and resumed", async (host) => {
    const url = `http://${host}/`;
    expect(await loadsAd(url)).toBe(false);
    const popup = await mirage.openPopup(url);
    await popup.getByText("Pause on this site").waitFor();
    await sun(popup).click();
    await popup.getByText("Paused on this site").waitFor();
    expect(await visible(popup, "#error")).toBe(false);
    expect(await loadsAd(url)).toBe(true);
    await expectAdsShown(url, [true, true]);

    await popup.locator("#cookie-switch").click();
    await waitFor(
      async () => (await mirage.stored("cookieAllowlist")).cookieAllowlist.includes(host),
      "the cookie exception",
    );
    await expectBannerShown(`${url}cookies`, true);

    await sun(popup).click();
    await popup.getByText("Blocking ads", { exact: true }).waitFor();
    await popup.close();
    expect(await loadsAd(url)).toBe(false);
  });

  test.each(["intranet", "foo_bar.test"])("%s has no control that would fail", async (host) => {
    const popup = await mirage.openPopup(`http://${host}/`);
    await popup.getByText("This address cannot be paused.").waitFor();
    expect(await sun(popup).isDisabled()).toBe(true);
    expect(await visible(popup, "#cookie-row")).toBe(false);
    await popup.close();
    expect((await pause(host)).ok).toBe(false);
  });
});
