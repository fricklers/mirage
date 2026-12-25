import { isValidDomain } from "./parser.js";
import { createStateMachine } from "./state-machine.js";

const CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;

export const LIST_PARTS = Object.freeze(["listRules", "hidingRules"]);

const BUILT_IN_RESULTS = ["ok", "using-cache", "quarantined", "failed"];

export const LIST_STATUS_TRANSITIONS = Object.freeze({
  "never-synced": ["ok", "user-managed", "failed"],
  ok: BUILT_IN_RESULTS,
  "using-cache": [...BUILT_IN_RESULTS, "user-managed"],
  quarantined: BUILT_IN_RESULTS,
  failed: [...BUILT_IN_RESULTS, "user-managed"],
  "user-managed": ["user-managed", "using-cache", "failed"],
});

export function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function finiteOr(value, fallback) {
  return Number.isFinite(value) ? value : fallback;
}

function strings(value) {
  return Array.isArray(value) ? value.filter((entry) => typeof entry === "string") : null;
}

export function listsFrom(filterListsConfig) {
  return Array.isArray(filterListsConfig) ? filterListsConfig.filter(isPlainObject) : [];
}

export function normalizeFilterListCache(cache, lists) {
  if (!isPlainObject(cache)) return {};
  const configuredIds = new Set(lists.map(({ id }) => id));
  const next = {};
  for (const [id, entry] of Object.entries(cache)) {
    if (!configuredIds.has(id) || !isPlainObject(entry)) continue;
    const blocked = Array.isArray(entry.blocked) ? entry.blocked.filter(isValidDomain) : [];
    const exceptions = Array.isArray(entry.exceptions)
      ? entry.exceptions.filter(isValidDomain)
      : [];
    const network = strings(entry.network);
    const cosmetic = strings(entry.cosmetic);
    if (![blocked, exceptions, network, cosmetic].some((filters) => filters?.length)) continue;
    next[id] = {
      blocked,
      exceptions,
      ...(network ? { network } : {}),
      ...(cosmetic ? { cosmetic } : {}),
      domainCount: finiteOr(entry.domainCount, blocked.length),
      url: typeof entry.url === "string" ? entry.url : "",
      fingerprint: typeof entry.fingerprint === "string" ? entry.fingerprint : "",
    };
  }
  return next;
}

export function cachedEntry(cache, list) {
  const entry = cache[list.id];
  return entry && (list.builtIn || entry.url === list.url) ? entry : null;
}

export function listStatus({ syncStatus, builtIn }) {
  if (Object.hasOwn(LIST_STATUS_TRANSITIONS, syncStatus ?? "")) return syncStatus;
  return builtIn ? "never-synced" : "user-managed";
}

export function nextListStatus(list, outcome, hasCopy) {
  const machine = createStateMachine({
    name: `list ${list.id}`,
    initial: listStatus(list),
    transitions: LIST_STATUS_TRANSITIONS,
  });
  const next = {
    downloaded: list.builtIn ? "ok" : "user-managed",
    held: hasCopy ? "quarantined" : "failed",
    unreachable: hasCopy ? "using-cache" : "failed",
  };
  machine.moveTo(next[outcome]);
  return machine.state;
}

export function isDue({ active, builtIn, lastSynced, lastChecked }, now) {
  if (!active) return false;
  return !lastSynced || (builtIn && now - lastChecked >= CHECK_INTERVAL_MS);
}

export function needsRetry(lists) {
  return lists.some(
    (list) => list.active && list.builtIn && ["using-cache", "failed"].includes(listStatus(list)),
  );
}

export function listsWithoutCopy(lists, cache) {
  const missing = lists.filter((list) => list.active && !cachedEntry(cache, list));
  const isFirstDownload = (list) => listStatus(list) === "never-synced";
  return {
    missingLists: missing.filter((list) => !isFirstDownload(list)).map(({ name }) => name),
    isFirstDownload: missing.some(isFirstDownload),
  };
}

export function activeEntries(lists, cache) {
  return lists
    .filter((list) => list.active)
    .map((list) => cachedEntry(cache, list))
    .filter(Boolean);
}

export function mergeListSync({ filterListsConfig, filterListCache }, { results }) {
  const resultFor = (list) => {
    const result = results.find(({ id }) => id === list.id);
    return result?.url === list.url ? result : null;
  };
  const before = listsFrom(filterListsConfig);
  const lists = before.map((list) => ({ ...list, ...resultFor(list)?.status }));
  const cache = normalizeFilterListCache(filterListCache, before);
  const downloaded = before.flatMap((list) => {
    const entry = resultFor(list)?.entry;
    return entry ? [[list.id, entry]] : [];
  });
  if (downloaded.length > 0) {
    return {
      patch: {
        filterListsConfig: lists,
        filterListCache: { ...cache, ...Object.fromEntries(downloaded) },
      },
      touches: LIST_PARTS,
    };
  }
  const missing = (current) => JSON.stringify(listsWithoutCopy(current, cache));
  return {
    patch: { filterListsConfig: lists },
    touches: missing(before) === missing(lists) ? [] : LIST_PARTS,
  };
}
