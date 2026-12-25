import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";

import { startHarness, waitFor } from "./harness.js";

setDefaultTimeout(60000);

const RETRY_ALARM = "mirage-filter-list-retry";
const filters = {
  easylist: { domains: ["ads.test"], network: ["||cdn.test/ads/$script"], cosmetic: [] },
};
const textOf = (...rules) => `[Adblock Plus 2.0]\n${rules.join("\n")}\n`;

let mirage;

const start = async (options) => {
  mirage = await startHarness({ filters, pages: { "/": "<p>News</p>" }, ...options });
};
const protection = async () => (await mirage.overview()).protection;
const settled = (state) =>
  waitFor(async () => {
    const now = await protection();
    return now.state === state && now;
  }, `protection to be ${state}`);
const isBlocked = async (url) => !(await mirage.loads("http://news.test/", url));

afterEach(async () => {
  await mirage?.stop();
  mirage = null;
});

describe("a fresh install", () => {
  test("says what is missing while the list server is down, and trying again repairs it", async () => {
    await start({ listServer: { up: false }, waitForLists: false });
    expect(await settled("degraded")).toMatchObject({
      canRetry: true,
      problems: [
        "Mirage has no usable copy of EasyList and EasyPrivacy, so it blocks less than it should.",
      ],
    });
    expect((await mirage.installed()).badge).toBe("!");

    const popup = await mirage.openPopup("http://news.test/");
    await popup.getByText("Partly protected").waitFor();
    mirage.setServiceUp(true);
    await popup.getByRole("button", { name: "Try again" }).click();
    await popup.getByText("Blocking ads").waitFor();
    await popup.close();
    expect((await protection()).state).toBe("on");
    expect(await isBlocked("http://ads.test/a.js")).toBe(true);
  });

  test("is still applying while the first download runs", async () => {
    await start({ listServer: { held: true }, waitForLists: false });
    await mirage.downloadHeld();
    const popup = await mirage.openPopup("http://news.test/");
    await popup.getByText("Mirage is updating").waitFor();
    await popup.close();
    expect(await protection()).toMatchObject({ state: "applying", problems: [] });
    mirage.releaseDownloads();
    await settled("on");
    expect(await isBlocked("http://ads.test/a.js")).toBe(true);
  });

  test("names the one list that failed and uses the other", async () => {
    const lists = new Map([["/easylist.txt", textOf("||ads.test^", "||cdn.test/ads/$script")]]);
    await start({ lists, waitForLists: false });
    expect((await settled("degraded")).problems).toEqual([
      "Mirage has no usable copy of EasyPrivacy, so it blocks less than it should.",
    ]);
    expect(await isBlocked("http://ads.test/a.js")).toBe(true);
    expect(await mirage.listStatus("easyprivacy")).toBe("failed");
  });
});

describe("a stored copy", () => {
  test("an offline upgrade removes the retired list and its installed rules", async () => {
    await start();
    const keys = ["filterListsConfig", "filterListCache"];
    const { filterListsConfig, filterListCache } = await mirage.stored(keys);
    const retired = {
      ...filterListsConfig[0],
      id: "peter-lowe",
      name: "Retired",
      url: "https://old.test/list.txt",
    };
    await mirage.store({
      filterListsConfig: [...filterListsConfig, retired],
      filterListCache: {
        ...filterListCache,
        [retired.id]: { url: retired.url, blocked: ["retired.test"], domainCount: 1 },
      },
    });
    await mirage.send({ type: "RETRY_PROTECTION" });
    expect(await isBlocked("http://retired.test/a.js")).toBe(true);

    mirage.setServiceUp(false);
    await mirage.updateExtension();
    await waitFor(
      async () => (await mirage.listStatus("easylist")) === "using-cache",
      "offline upgrade",
    );
    const stored = await mirage.stored(keys);
    expect(stored.filterListsConfig.map(({ id }) => id)).toEqual(["easylist", "easyprivacy"]);
    expect(stored.filterListCache).not.toHaveProperty(retired.id);
    expect(await isBlocked("http://retired.test/a.js")).toBe(false);
    expect(await isBlocked("http://ads.test/a.js")).toBe(true);
    expect((await protection()).state).toBe("on");
  });

  test("stays in use when an update of Mirage moves the list and the server is down", async () => {
    await start();
    const older = "https://older.test/easylist.txt";
    const { filterListsConfig, filterListCache } = await mirage.stored([
      "filterListsConfig",
      "filterListCache",
    ]);
    await mirage.store({
      filterListsConfig: filterListsConfig.map((list) =>
        list.id === "easylist" ? { ...list, url: older } : list,
      ),
      filterListCache: {
        ...filterListCache,
        easylist: { ...filterListCache.easylist, url: older },
      },
    });
    mirage.setServiceUp(false);
    await mirage.updateExtension();
    await waitFor(
      async () => (await mirage.listStatus("easylist")) !== "ok",
      "the failed download after the update",
    );
    expect(await mirage.listStatus("easylist")).toBe("using-cache");
    expect((await protection()).state).toBe("on");
    expect(await isBlocked("http://ads.test/a.js")).toBe(true);
  });
});

test("updating a custom list leaves the retry for the built-in lists in place", async () => {
  await start();
  mirage.setServiceUp(false);
  await mirage.send({ type: "SYNC_FILTER_LISTS" });
  await waitFor(async () => (await mirage.alarmNames()).includes(RETRY_ALARM), "a retry");
  const { id } = await mirage.send({
    type: "ADD_FILTER_LIST",
    name: "Mine",
    url: "https://127.0.0.1:9/mine.txt",
  });
  await mirage.send({ type: "SYNC_FILTER_LISTS", id });
  await waitFor(async () => (await mirage.listStatus(id)) === "failed", "the custom download");
  expect(await mirage.alarmNames()).toContain(RETRY_ALARM);
});
