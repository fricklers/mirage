(function () {
  "use strict";

  function createStateMachine({ name, initial, transitions, onEnter }) {
    const table = Object.freeze(
      Object.fromEntries(
        Object.entries(transitions).map(([state, next]) => [state, Object.freeze([...next])]),
      ),
    );
    const unknown = [initial, ...Object.values(table).flat()].find((state) => !(state in table));
    if (unknown !== undefined) throw new Error(`${name}: unknown state "${unknown}"`);

    let current = initial;

    return Object.freeze({
      get state() {
        return current;
      },
      get isFinished() {
        return table[current].length === 0;
      },
      is: (...candidates) => candidates.includes(current),
      moveTo(next, detail) {
        const from = current;
        if (!table[from].includes(next)) {
          console.warn(`[Mirage] ${name}: refused ${from} to ${next}`);
          return false;
        }
        current = next;
        onEnter?.({ from, to: next, detail });
        return true;
      },
    });
  }

  const AD_FIELDS = ["adPlacements", "adSlots", "playerAds", "adBreakHeartbeatParams"];
  const AD_FREE_PARAMS = "eAFgAQ";
  const LOOK_EVERY_MS = 50;
  const LOOK_FOR_MS = 5000;
  const ANSWER_WITHIN_MS = 10000;

  const plannedStarts = new Map();
  let wanted = { id: "", start: 0 };
  let lookingSince = 0;
  let timer = 0;

  function playerElement() {
    return document.querySelector("#movie_player");
  }

  const reload = createStateMachine({
    name: "YouTube reload",
    initial: "idle",
    transitions: {
      idle: ["looking"],
      looking: ["idle", "loading"],
      loading: ["idle", "requested"],
      requested: ["idle", "refused"],
      refused: [],
    },
    onEnter({ to }) {
      clearTimeout(timer);
      if (to === "looking") timer = setInterval(look, LOOK_EVERY_MS);
      if (to === "loading" || to === "requested") timer = setTimeout(giveUp, ANSWER_WITHIN_MS);
      if (to === "loading") loadWanted();
      if (to === "refused") setTimeout(loadWanted);
    },
  });

  function giveUp() {
    reload.moveTo("idle");
  }

  function loadWanted() {
    playerElement()?.loadVideoById(wanted.id, wanted.start);
    restorePlaylist();
  }

  function restorePlaylist() {
    const manager = document.querySelector("yt-playlist-manager");
    const playlist = manager?.getPlaylistData?.();
    const listId = new URLSearchParams(location.search).get("list");
    if (!playlist || playlist.playlistId !== listId) return;
    manager.setPlaylistData?.(playlist);
    manager.setPlayerPlaybackControlData?.({ playlistPanelRenderer: playlist });
  }

  function look() {
    const id = playerElement()?.getVideoData?.().video_id;
    if (location.pathname === "/watch" && plannedStarts.has(id)) {
      wanted = { id, start: plannedStarts.get(id) };
      plannedStarts.delete(id);
      reload.moveTo("loading");
    } else if (Date.now() - lookingSince > LOOK_FOR_MS) giveUp();
  }

  function startLooking() {
    lookingSince = Date.now();
    if (reload.is("idle")) reload.moveTo("looking");
  }

  function noteVideo({ videoDetails, playabilityStatus, playerConfig }, hasPlannedAds) {
    const id = videoDetails.videoId;
    if (reload.is("requested") && id === wanted.id) {
      reload.moveTo(playabilityStatus.status === "OK" ? "idle" : "refused");
    } else if (hasPlannedAds) {
      plannedStarts.set(id, playerConfig?.playbackStartConfig?.startSeconds ?? 0);
      startLooking();
    }
  }

  function isVideoData(value) {
    return Boolean(value?.playabilityStatus?.status && value.videoDetails?.videoId);
  }

  function removeAds(data) {
    if (data === null || typeof data !== "object") return data;
    for (const part of Array.isArray(data) ? data : [data]) {
      for (const video of [part, part?.playerResponse]) {
        if (!isVideoData(video)) continue;
        const hasPlannedAds = video.adSlots?.length > 0;
        for (const field of AD_FIELDS) delete video[field];
        noteVideo(video, hasPlannedAds);
      }
    }
    return data;
  }

  function isWantedRequest(value) {
    return (
      reload.is("loading") &&
      value?.videoId === wanted.id &&
      value.playbackContext !== undefined &&
      value.params === undefined
    );
  }

  function replaceMethod(owner, name, value) {
    Object.defineProperty(owner, name, { value, writable: true, configurable: true });
  }

  const { parse, stringify } = JSON;
  replaceMethod(JSON, "parse", function (_text, _reviver) {
    return removeAds(parse.apply(this, arguments));
  });
  replaceMethod(JSON, "stringify", function (value, ...rest) {
    if (!isWantedRequest(value)) return stringify.apply(this, arguments);
    reload.moveTo("requested");
    return stringify.call(this, { ...value, params: AD_FREE_PARAMS }, ...rest);
  });

  const { json } = Response.prototype;
  replaceMethod(Response.prototype, "json", function () {
    return json.apply(this, arguments).then(removeAds);
  });

  let initialResponse;
  Object.defineProperty(window, "ytInitialPlayerResponse", {
    get: () => initialResponse,
    set: (value) => {
      initialResponse = removeAds(value);
    },
    configurable: true,
    enumerable: true,
  });

  document.addEventListener("yt-navigate-start", () => {
    if (reload.is("loading", "requested")) giveUp();
    if (plannedStarts.size > 0) startLooking();
  });
})();
