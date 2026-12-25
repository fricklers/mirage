import {
  cachedEntry,
  isDue,
  listsFrom,
  needsRetry,
  normalizeFilterListCache,
} from "../lib/filter-list-state.js";
import { createQueue } from "../lib/queue.js";
import * as settings from "../lib/settings.js";
import { checkList } from "./list-download.js";
import { LOG_TAG, fireAndForget } from "./log.js";
import { applyProtection } from "./protection.js";
import { changeSettings } from "./settings.js";

const FILTER_SYNC_ALARM_NAME = "mirage-filter-list-sync";
const FILTER_SYNC_RETRY_ALARM_NAME = "mirage-filter-list-retry";
const FILTER_SYNC_RETRY_MINUTES = 60;

export function syncOnAlarm(alarm) {
  if (alarm.name === FILTER_SYNC_ALARM_NAME || alarm.name === FILTER_SYNC_RETRY_ALARM_NAME)
    fireAndForget(syncBuiltInLists(), "scheduled list sync");
}

export function scheduleFilterSync() {
  chrome.alarms.create(FILTER_SYNC_ALARM_NAME, { periodInMinutes: 24 * 60 });
}

async function scheduleFilterSyncRetry(needed) {
  const pending = await chrome.alarms.get(FILTER_SYNC_RETRY_ALARM_NAME);
  if (needed && !pending) {
    await chrome.alarms.create(FILTER_SYNC_RETRY_ALARM_NAME, {
      delayInMinutes: FILTER_SYNC_RETRY_MINUTES,
    });
  } else if (!needed && pending) {
    await chrome.alarms.clear(FILTER_SYNC_RETRY_ALARM_NAME);
  }
}

const enqueueSync = createQueue();
const waitingSyncs = new Map();

const isBuiltInSync = (list) => list.active && list.builtIn;

function syncLists(name, isWanted) {
  if (!waitingSyncs.has(name)) {
    const sync = enqueueSync(() => {
      waitingSyncs.delete(name);
      return downloadLists(isWanted);
    });
    waitingSyncs.set(name, sync);
  }
  return waitingSyncs.get(name);
}

export const syncBuiltInLists = () => syncLists("built-in", isBuiltInSync);
export const syncDueLists = () => syncLists("due", (list) => isDue(list, Date.now()));
export const syncList = (id) => syncLists(id, (list) => list.active && list.id === id);

async function downloadLists(isWanted) {
  const stored = await chrome.storage.local.get(["active", "filterListsConfig"]);
  if (stored.active === false) return;
  const lists = listsFrom(stored.filterListsConfig);
  const wanted = lists.filter(isWanted);
  if (wanted.length === 0) return;

  const { filterListCache } = await chrome.storage.local.get("filterListCache");
  const cache = normalizeFilterListCache(filterListCache, lists);
  const results = await Promise.all(
    wanted.map((list) => checkList(list, cachedEntry(cache, list))),
  );

  await changeSettings(settings.recordListSync, { results });
  const { filterListsConfig } = await chrome.storage.local.get("filterListsConfig");
  await scheduleFilterSyncRetry(needsRetry(listsFrom(filterListsConfig)));
  await applyProtection();
  console.log(`${LOG_TAG} Filter sync complete: ${results.length} lists checked.`);
}
