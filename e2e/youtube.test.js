import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";

import { startHarness } from "./harness.js";

setDefaultTimeout(30000);

const WATCH = "https://www.youtube.com/watch?v=1";
const EMBED = "https://www.youtube-nocookie.com/embed/1";
const VIDEO = {
  videoDetails: { videoId: "1" },
  playabilityStatus: { status: "OK" },
  streamingData: { formats: [1] },
};
const ADS = { adPlacements: [1], adSlots: [1], playerAds: [1], adBreakHeartbeatParams: "x" };
const WITH_ADS = { ...ADS, ...VIDEO };
const NEXT = [{ responseContext: {} }, { playerResponse: WITH_ADS }];

const watchPage = (mode) => `<div id="movie_player"></div>
  <yt-playlist-manager></yt-playlist-manager>
  <script>
    window.restored = [];
    Object.assign(document.querySelector("yt-playlist-manager"), {
      getPlaylistData: () => ({ playlistId: "2" }),
      setPlaylistData: ({ playlistId }) => restored.push(["data", playlistId]),
      setPlayerPlaybackControlData: ({ playlistPanelRenderer }) =>
        restored.push(["panel", playlistPanelRenderer.playlistId]),
    });
    const player = document.querySelector("#movie_player");
    window.loads = [];
    player.getVideoData = () => ({ video_id: "1" });
    player.loadVideoById = async (videoId, start) => {
      const body = JSON.stringify({ videoId, playbackContext: {} });
      const { params } = JSON.parse(body);
      loads.push({ videoId, start, params });
      const again = JSON.parse(JSON.stringify({ videoId, playbackContext: {} }));
      if (again.params) loads.push("marked twice");
      JSON.parse('{"playabilityStatus":{"status":"ERROR"}}');
      if ("${mode}" === "unanswered") return;
      await (await fetch("/youtubei/v1/player?mode=${mode}", { method: "POST", body })).json();
    };
    var ytInitialPlayerResponse = ${JSON.stringify({
      ...WITH_ADS,
      ...(mode === "unplanned" && { adSlots: [] }),
      videoDetails: { videoId: "1" },
      playabilityStatus: { status: "OK" },
      playerConfig: { playbackStartConfig: { startSeconds: 60 } },
    })};
  </script>`;

const playerPage = `<script>var ytInitialPlayerResponse = ${JSON.stringify(WITH_ADS)};</script>
  <script>
    window.readAll = async () => ({
      initial: ytInitialPlayerResponse,
      parsed: JSON.parse(${JSON.stringify(JSON.stringify(WITH_ADS))}),
      fetched: await (await fetch("/youtubei/v1/player")).json(),
      next: JSON.parse(await (await fetch("/youtubei/v1/get_watch")).text()),
    });
  </script>`;

let mirage;

beforeAll(async () => {
  mirage = await startHarness({
    pages: { "/": "<p>News</p>", "/embeds": `<iframe src="${EMBED}"></iframe>` },
  });
  await mirage.options.context().route(/^https:\/\/www\.youtube(-nocookie)?\.com\//, (route) => {
    const { pathname, searchParams } = new URL(route.request().url());
    const mode = searchParams.get("mode");
    if (mode && pathname === "/watch") {
      return route.fulfill({ contentType: "text/html", body: watchPage(mode) });
    }
    if (mode) {
      const status = mode === "refused" ? "UNPLAYABLE" : "OK";
      const planned = mode === "planned-again" ? ADS : {};
      const videoDetails = { videoId: "1" };
      return route.fulfill({ json: { ...planned, videoDetails, playabilityStatus: { status } } });
    }
    if (pathname.endsWith("/player")) return route.fulfill({ json: WITH_ADS });
    if (pathname.endsWith("/get_watch")) return route.fulfill({ json: NEXT });
    return route.fulfill({ contentType: "text/html", body: playerPage });
  });
});

afterAll(async () => {
  await mirage?.stop();
});

const withoutAds = {
  initial: VIDEO,
  parsed: VIDEO,
  fetched: VIDEO,
  next: [{ responseContext: {} }, { playerResponse: VIDEO }],
};

describe.concurrent("YouTube video ads", () => {
  test("are removed from every source of video data, and nothing else is", async () => {
    const page = await mirage.open(WATCH);
    expect(await page.evaluate(() => readAll())).toEqual(withoutAds);
    await page.close();
  });

  test("are removed in an embedded player", async () => {
    const page = await mirage.open("http://news.test/embeds");
    const frame = page.frames().find((candidate) => candidate.url() === EMBED);
    expect(await frame.evaluate(() => readAll())).toEqual(withoutAds);
    await page.close();
  });

  test.each([
    ["answered", [{ videoId: "1", start: 60, params: "eAFgAQ" }]],
    ["planned-again", [{ videoId: "1", start: 60, params: "eAFgAQ" }]],
    [
      "refused",
      [
        { videoId: "1", start: 60, params: "eAFgAQ" },
        { videoId: "1", start: 60 },
      ],
    ],
    ["unplanned", []],
  ])("a video with planned ads is loaded once more without them: %s", async (mode, loads) => {
    const page = await mirage.open(`https://www.youtube.com/watch?v=1&list=2&mode=${mode}`);
    await Bun.sleep(1000);
    expect(await page.evaluate(() => window.loads)).toEqual(loads);
    await page.close();
  });

  test.each([
    [
      "2",
      [
        ["data", "2"],
        ["panel", "2"],
      ],
    ],
    ["another", []],
  ])("the playlist survives the second load only on its own page: %s", async (list, restored) => {
    const page = await mirage.open(`https://www.youtube.com/watch?v=1&list=${list}&mode=answered`);
    await Bun.sleep(1000);
    expect(await page.evaluate(() => window.loads.length)).toBe(1);
    expect(await page.evaluate(() => window.restored)).toEqual(restored);
    await page.close();
  });

  test("an unanswered request expires, and the next planned video gets its own", async () => {
    const page = await mirage.open("https://www.youtube.com/watch?v=1&mode=unanswered");
    const load = { videoId: "1", start: 60, params: "eAFgAQ" };
    const plan = () => page.evaluate((data) => void JSON.parse(data), JSON.stringify(WITH_ADS));
    await Bun.sleep(1000);
    expect(await page.evaluate(() => window.loads)).toEqual([load]);
    await Bun.sleep(9500);
    await plan();
    await Bun.sleep(500);
    expect(await page.evaluate(() => window.loads)).toEqual([load, { ...load, start: 0 }]);
    await page.close();
  });

  test("other data keeps its ad fields", async () => {
    const page = await mirage.open(WATCH);
    const others = [ADS, { ...ADS, playabilityStatus: { status: "OK" } }, { playerResponse: ADS }];
    const parsed = await page.evaluate(
      (texts) => texts.map((text) => JSON.parse(text)),
      others.map((other) => JSON.stringify(other)),
    );
    expect(parsed).toEqual(others);
    await page.close();
  });

  test("other values parse as they did", async () => {
    const page = await mirage.open(WATCH);
    const values = await page.evaluate(() => [
      JSON.parse("null"),
      JSON.parse("[null, 1]"),
      JSON.parse('{"a": 1}', (key, value) => (key === "a" ? value + 1 : value)),
    ]);
    expect(values).toEqual([null, [null, 1], { a: 2 }]);
    expect(
      await page.evaluate(() => {
        try {
          JSON.parse("{");
        } catch (error) {
          return error.name;
        }
      }),
    ).toBe("SyntaxError");
    await page.close();
  });

  test.serial("are left alone while youtube.com is paused", async () => {
    await mirage.send({ type: "ADD_TO_ALLOWLIST", domain: "youtube.com" });
    const page = await mirage.open(WATCH);
    expect((await page.evaluate(() => readAll())).initial).toEqual(WITH_ADS);
    await page.close();
    await mirage.send({ type: "REMOVE_FROM_ALLOWLIST", domain: "youtube.com" });
  });
});
