import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";

import { buildContentScripts } from "../lib/content-scripts.js";
import { easylist, pages } from "./fixtures.js";
import { startHarness, waitFor } from "./harness.js";

setDefaultTimeout(30000);

let mirage;

beforeAll(async () => {
  mirage = await startHarness({ filters: { easylist }, pages });
});

afterAll(async () => {
  await mirage?.stop();
});

const RETRY_ALARM = "mirage-filter-list-retry";
const syncUntil = async (check, label) => {
  await mirage.send({ type: "SYNC_FILTER_LISTS" });
  await waitFor(check, label);
};

const clicksOn = async (path) => {
  const page = await mirage.open(`http://news.test${path}`);
  await waitFor(() => page.evaluate(() => clicks.length > 0), "a banner click");
  const clicks = await page.evaluate(() => window.clicks);
  await page.close();
  return clicks;
};

const visible = (page, selector) => page.locator(selector).isVisible();

describe("network blocking", () => {
  test.each([
    ["listed domain", "http://news.test/", "http://ads.test/a.js", false],
    ["unlisted domain", "http://news.test/", "http://library.test/a.js", true],
    ["blocked path", "http://news.test/", "http://cdn.test/ads/a.js", false],
    ["other path on the same host", "http://news.test/", "http://cdn.test/app.js", true],
    ["exception on its site", "http://shop.test/", "http://allowed-on-shop.test/a.js", true],
    ["exception elsewhere", "http://news.test/", "http://allowed-on-shop.test/a.js", false],
    ["first-party rule", "http://firstparty.test/", "http://firstparty.test/track.js", false],
    ["tracker's own site", "http://hotjar.com/", "http://static.hotjar.com/a.js", true],
    ["tracker on another site", "http://news.test/", "http://static.hotjar.com/a.js", false],
  ])("%s", async (_name, page, resource, expected) => {
    expect(await mirage.loads(page, resource)).toBe(expected);
  });

  test("blocks beacons", async () => {
    expect(await mirage.loads("http://news.test/", "http://ads.test/b", "beacon")).toBe(false);
    expect(await mirage.loads("http://news.test/", "http://library.test/b", "beacon")).toBe(true);
  });
});

describe("site pause", () => {
  test("covers the page and its frames, and ends cleanly", async () => {
    const loadsNested = async () => {
      await mirage.loads("http://framed.test/", "http://library.test/a.js");
      return mirage.requested("ads.test/nested.js");
    };
    expect(await loadsNested()).toBe(false);
    await mirage.send({ type: "ADD_TO_ALLOWLIST", domain: "framed.test" });
    expect(await mirage.loads("http://framed.test/", "http://ads.test/a.js")).toBe(true);
    expect(await loadsNested()).toBe(true);
    await mirage.send({ type: "REMOVE_FROM_ALLOWLIST", domain: "framed.test" });
    expect(await loadsNested()).toBe(false);
  });
});

describe("content script registration", () => {
  test("removes registrations left by an older version", async () => {
    const stale = ["mirage-content-main", "mirage-cookie-consent"];
    await mirage.inWorker(
      (ids) =>
        chrome.scripting.registerContentScripts(
          ids.map((id) => ({ id, matches: ["http://old.test/*"], js: ["content/cosmetic.js"] })),
        ),
      stale,
    );
    const registeredIds = () =>
      mirage.inWorker(async () =>
        (await chrome.scripting.getRegisteredContentScripts()).map(({ id }) => id).sort(),
      );
    expect(await registeredIds()).toEqual(expect.arrayContaining(stale));

    await mirage.send({ type: "ADD_TO_ALLOWLIST", domain: "old.test" });
    await mirage.send({ type: "REMOVE_FROM_ALLOWLIST", domain: "old.test" });
    const wanted = buildContentScripts({})
      .map(({ id }) => id)
      .sort();
    await waitFor(
      async () => (await registeredIds()).join() === wanted.join(),
      "exactly the wanted content scripts",
    );
  });
});

describe("site exceptions", () => {
  test("handles cookie banners again once the last cookie exception is removed", async () => {
    await mirage.send({ type: "COOKIE_ALLOW_SITE", domain: "news.test" });
    const excepted = await mirage.open("http://news.test/reject-en");
    await Bun.sleep(1500);
    expect(await excepted.evaluate(() => window.clicks)).toEqual([]);
    expect(await visible(excepted, ".cookie-banner")).toBe(true);
    await excepted.close();
    await mirage.send({ type: "COOKIE_BLOCK_SITE", domain: "news.test" });
    expect(await clicksOn("/reject-en")).toEqual(["Reject all cookies"]);
  });

  test("hides ads again once the last paused site is removed", async () => {
    await mirage.send({ type: "ADD_TO_ALLOWLIST", domain: "news.test" });
    const paused = await mirage.open("http://news.test/ads");
    await Bun.sleep(500);
    expect(await visible(paused, ".generic-ad")).toBe(true);
    await paused.close();
    await mirage.send({ type: "REMOVE_FROM_ALLOWLIST", domain: "news.test" });
    const resumed = await mirage.open("http://news.test/ads");
    await waitFor(async () => !(await visible(resumed, ".generic-ad")), "the ad to hide");
    await resumed.close();
  });

  test("a cookie exception leaves the anti-adblock patches in place, a pause removes them", async () => {
    const probe = async () => {
      const page = await mirage.open("http://news.test/");
      const body = await page.evaluate(async () => (await fetch("/fab.js")).text());
      await page.close();
      return body;
    };
    await mirage.send({ type: "COOKIE_ALLOW_SITE", domain: "news.test" });
    const withCookieException = await probe();
    await mirage.send({ type: "COOKIE_BLOCK_SITE", domain: "news.test" });
    await mirage.send({ type: "ADD_TO_ALLOWLIST", domain: "news.test" });
    const whilePaused = await probe();
    await mirage.send({ type: "REMOVE_FROM_ALLOWLIST", domain: "news.test" });
    expect(withCookieException).toContain('"adblock":false');
    expect(whilePaused).toBe("");
  });
});

describe("element hiding", () => {
  test("applies generic, site, and text rules", async () => {
    const page = await mirage.open("http://news.test/ads");
    await waitFor(async () => !(await visible(page, "#sponsored")), "the text rule");
    expect(await visible(page, "#content")).toBe(true);
    expect(await visible(page, "#organic")).toBe(true);
    expect(await visible(page, ".generic-ad")).toBe(false);
    expect(await visible(page, ".site-ad")).toBe(false);
    await page.close();
  });

  test("follows content that changes after load", async () => {
    const page = await mirage.open("http://news.test/ads");
    await waitFor(async () => !(await visible(page, "#sponsored")), "the text rule");
    await page.evaluate(() => {
      document.querySelector("#sponsored span").textContent = "Article";
      document.querySelector("#organic span").textContent = "Sponsored";
    });
    await waitFor(() => visible(page, "#sponsored"), "the reused card to return");
    await waitFor(async () => !(await visible(page, "#organic")), "the new ad to hide");
    await page.close();
  });

  test("follows an attribute that changes after load", async () => {
    const page = await mirage.open("http://cards.test/");
    await waitFor(async () => !(await visible(page, "#first")), "the card to hide");
    await page.evaluate(() => {
      document.querySelector("#first").className = "";
      document.querySelector("#second").className = "card";
    });
    await waitFor(() => visible(page, "#first"), "the old card to return");
    await waitFor(async () => !(await visible(page, "#second")), "the new card to hide");
    await page.close();
  });

  test("a text rule that reads the style keeps its element hidden until the site changes it", async () => {
    const page = await mirage.open("http://cards.test/");
    await waitFor(async () => !(await visible(page, "#styled")), "the styled ad to hide");
    const framesShown = await page.evaluate(async () => {
      const styled = document.querySelector("#styled");
      const shown = [];
      for (let frame = 0; frame < 90; frame++) {
        if (frame % 20 === 0) document.body.append(document.createElement("i"));
        await new Promise((done) => requestAnimationFrame(done));
        shown.push(styled.offsetHeight > 0);
      }
      return shown.filter(Boolean).length;
    });
    expect(framesShown).toBe(0);
    await page.evaluate(() => (document.querySelector("#styled").style.color = "blue"));
    await waitFor(() => visible(page, "#styled"), "the changed element to return");
    await page.close();
  });

  test("limits an exception for one address to that address", async () => {
    const page = await mirage.open("http://news.test/search?q=ad");
    await waitFor(async () => !(await visible(page, "#sponsored")), "the text rule");
    expect(await visible(page, ".site-ad")).toBe(false);
    expect(await visible(page, ".generic-ad")).toBe(true);
    await page.close();
  });

  test("honours exceptions and product dashboards", async () => {
    const shop = await mirage.open("http://shop.test/ads");
    const dashboard = await mirage.open("http://sentry.io/ads");
    await Bun.sleep(500);
    expect(await visible(shop, ".generic-ad")).toBe(true);
    expect(await visible(dashboard, ".generic-ad")).toBe(true);
    await Promise.all([shop.close(), dashboard.close()]);
  });
});

describe("settings", () => {
  test("changing one rule keeps every other rule", async () => {
    const blocked = (host, path = "/a.js") =>
      mirage.loads("http://news.test/", `http://${host}${path}`).then((loaded) => !loaded);
    const rule = (pattern) => mirage.send({ type: "ADD_CUSTOM_RULE", pattern, ruleType: "block" });

    const first = await rule("||mine-one.test^");
    const second = await rule("||mine-two.test^");
    await mirage.send({ type: "ADD_TO_ALLOWLIST", domain: "shop.test" });
    expect(await blocked("mine-one.test")).toBe(true);
    expect(await blocked("mine-two.test")).toBe(true);
    expect(await blocked("ads.test")).toBe(true);
    expect(await blocked("cdn.test", "/ads/a.js")).toBe(true);
    expect(await mirage.loads("http://shop.test/", "http://ads.test/a.js")).toBe(true);

    await mirage.send({ type: "DELETE_CUSTOM_RULE", id: first.id });
    await mirage.send({ type: "REMOVE_FROM_ALLOWLIST", domain: "shop.test" });
    expect(await blocked("mine-one.test")).toBe(false);
    expect(await blocked("mine-two.test")).toBe(true);
    expect(await blocked("ads.test")).toBe(true);
    expect(await mirage.loads("http://shop.test/", "http://ads.test/a.js")).toBe(false);

    await mirage.send({ type: "DELETE_CUSTOM_RULE", id: second.id });
    expect(await blocked("mine-two.test")).toBe(false);
  });

  test("adds a custom rule through the form", async () => {
    const { options } = mirage;
    await options.locator("#rule-details summary").click();
    await options.locator("#rule-pattern").fill("||custom.test^");
    await options.locator('#rule-form button[type="submit"]').click();
    await options.locator("#toast.is-visible", { hasText: "Rule added" }).waitFor();
    await waitFor(
      async () => (await mirage.stored("customRules")).customRules.length === 1,
      "the rule",
    );
    expect(await mirage.loads("http://news.test/", "http://custom.test/a.js")).toBe(false);
  });

  test("lists a paused site and removes it", async () => {
    const { options } = mirage;
    await mirage.send({ type: "ADD_TO_ALLOWLIST", domain: "news.test" });
    await options.reload();
    await options.getByRole("button", { name: "Remove news.test" }).click();
    await waitFor(async () => (await mirage.overview()).allowlist.length === 0, "the removal");
    await options.locator("#sites-empty").waitFor();
  });

  test("the sun turns Mirage off and on everywhere", async () => {
    const { options } = mirage;
    await options.getByRole("button", { name: "Turn off everywhere" }).click();
    await waitFor(async () => !(await mirage.overview()).active, "protection off");
    await options.getByRole("button", { name: "Turn Mirage on" }).click();
    await waitFor(async () => (await mirage.overview()).active, "protection on");
  });

  test("turning protection off stops everything and back on restores it", async () => {
    await mirage.send({ type: "SET_ACTIVE", value: false });
    expect(await mirage.options.evaluate(() => chrome.action.getBadgeText({}))).toBe("OFF");
    expect(await mirage.loads("http://news.test/", "http://ads.test/a.js")).toBe(true);
    const page = await mirage.open("http://news.test/ads");
    await Bun.sleep(500);
    expect(await visible(page, ".generic-ad")).toBe(true);
    await page.close();
    await mirage.send({ type: "SET_ACTIVE", value: true });
    expect(await mirage.loads("http://news.test/", "http://ads.test/a.js")).toBe(false);
  });
});

describe("popup", () => {
  test("pauses and resumes the current site", async () => {
    const popup = await mirage.openPopup("http://www.news.test/ads");
    expect(await popup.locator("#site").textContent()).toBe("news.test");
    await popup.getByRole("button", { name: "Pause on this site" }).click();
    await popup.getByText("Paused on this site").waitFor();
    expect((await mirage.overview()).allowlist).toEqual(["news.test"]);
    expect(await popup.locator("#reload").isVisible()).toBe(true);
    await popup.getByRole("button", { name: "Block ads on this site" }).click();
    await popup.getByText("Blocking ads").waitFor();
    expect((await mirage.overview()).allowlist).toEqual([]);
    await popup.close();
  });

  test("turns cookie handling off for the current site", async () => {
    const popup = await mirage.openPopup("http://news.test/");
    await popup.locator("#cookie-switch").click();
    await waitFor(
      async () => (await mirage.overview()).cookieAllowlist.length === 1,
      "the opt-out",
    );
    await waitFor(async () => !(await popup.locator("#cookie-switch").isChecked()), "the switch");
    await popup.locator("#cookie-switch").click();
    await waitFor(async () => (await mirage.overview()).cookieAllowlist.length === 0, "the opt-in");
    await popup.close();
  });

  test("offers no site controls on browser pages", async () => {
    const popup = await mirage.openPopup("chrome://extensions/");
    await popup.getByText("Mirage is on").waitFor();
    expect(await popup.locator("#sun").isDisabled()).toBe(true);
    expect(await popup.locator("#cookie-row").isVisible()).toBe(false);
    await popup.close();
  });
});

describe("managed updates", () => {
  test("keeps protection and schedules a retry during an outage", async () => {
    mirage.setServiceUp(false);
    await syncUntil(async () => (await mirage.alarmNames()).includes(RETRY_ALARM), "a retry");
    expect(await mirage.loads("http://news.test/", "http://ads.test/a.js")).toBe(false);
    mirage.setServiceUp(true);
    await syncUntil(async () => !(await mirage.alarmNames()).includes(RETRY_ALARM), "recovery");
  });

  test("holds an unsafe update, then applies the next good one", async () => {
    const next = { ...easylist, domains: [...easylist.domains, "new-ads.test"] };
    mirage.publish({ easylist: { ...next, domains: [...next.domains, "github.com"] } });
    await syncUntil(
      async () => (await mirage.listStatus("easylist")) === "quarantined",
      "the update to be held",
    );
    expect(await mirage.loads("http://news.test/", "http://new-ads.test/a.js")).toBe(true);
    expect(await mirage.loads("http://news.test/", "http://ads.test/a.js")).toBe(false);

    mirage.publish({ easylist: next });
    await syncUntil(async () => (await mirage.listStatus("easylist")) === "ok", "the update");
    expect(await mirage.loads("http://news.test/", "http://new-ads.test/a.js")).toBe(false);

    for (const line of ["*$domain=com.ar", "@@||new-a*ds.test^"]) {
      mirage.publish({ easylist: next });
      await syncUntil(async () => (await mirage.listStatus("easylist")) === "ok", "the update");
      mirage.publish({ easylist: { ...next, network: [...next.network, line] } });
      await syncUntil(
        async () => (await mirage.listStatus("easylist")) === "quarantined",
        `${line} to be held`,
      );
    }
    expect(await mirage.loads("http://news.test/", "http://new-ads.test/a.js")).toBe(false);
  });
});
