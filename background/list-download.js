import { nextListStatus } from "../lib/filter-list-state.js";
import {
  MAX_COSMETIC_FILTERS_PER_LIST,
  MAX_DOMAINS_PER_LIST,
  MAX_NETWORK_FILTERS_PER_LIST,
} from "../lib/dnr-limits.js";
import { assessListUpdate, parseFilterList } from "../lib/list-updates.js";
import { MANAGED_FILTER_LISTS } from "../lib/managed-lists.js";
import { isLikelyFilterListContentType, isValidHttpUrl } from "../lib/parser.js";
import { LOG_TAG, logErr } from "./log.js";

const MANAGED_LISTS_BY_ID = new Map(MANAGED_FILTER_LISTS.map((list) => [list.id, list]));

// Hard cap on the bytes we'll buffer from any single filter list. EasyList is
// ~3 MB; 25 MB is a generous headroom while still defending the service worker
// against an attacker-controlled URL (or MITM on an http:// list) that returns
// a multi-GB body and OOMs us.
const MAX_FILTER_LIST_BYTES = 25 * 1024 * 1024;

async function fetchFilterListText(url) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 30000);
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status} ${response.statusText || ""}`.trim());
    }
    const contentType = response.headers.get("content-type");
    if (!isLikelyFilterListContentType(contentType)) {
      throw new Error(`unexpected content-type ${contentType}`);
    }
    if (!response.body) {
      return await response.text();
    }
    const reader = response.body.getReader();
    const chunks = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > MAX_FILTER_LIST_BYTES) {
        controller.abort();
        throw new Error(`response exceeds ${MAX_FILTER_LIST_BYTES} bytes`);
      }
      chunks.push(value);
    }
    const buf = new Uint8Array(total);
    let offset = 0;
    for (const c of chunks) {
      buf.set(c, offset);
      offset += c.length;
    }
    return new TextDecoder("utf-8", { fatal: false }).decode(buf);
  } finally {
    clearTimeout(timeout);
  }
}

function shortError(err) {
  return String(err?.message || err || "unknown error").slice(0, 160);
}

function canFetchFilterListUrl(list) {
  return list.builtIn === true || (isValidHttpUrl(list.url) && list.url.startsWith("https://"));
}

async function fingerprintOf(text) {
  const { version } = chrome.runtime.getManifest();
  const bytes = new TextEncoder().encode(`${version}\n${text}`);
  return btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))));
}

export async function checkList(list, cached) {
  const { id, url } = list;
  const inUse = cached
    ? { domainCount: cached.domainCount, lastSynced: list.lastSynced }
    : { domainCount: 0, lastSynced: null };
  try {
    if (typeof id !== "string" || !canFetchFilterListUrl(list)) {
      throw new Error("invalid filter-list URL");
    }
    const text = await fetchFilterListText(url);
    const fingerprint = await fingerprintOf(text);
    const checkedAt = Date.now();
    const downloaded = {
      lastSynced: checkedAt,
      lastChecked: checkedAt,
      syncStatus: nextListStatus(list, "downloaded", Boolean(cached)),
      lastError: "",
    };
    if (cached?.fingerprint === fingerprint) {
      return { id, url, status: { ...downloaded, domainCount: cached.domainCount } };
    }
    const next = parseFilterList(text);
    if (list.builtIn) {
      const { minimum } = MANAGED_LISTS_BY_ID.get(id);
      const assessment = assessListUpdate(cached, next, minimum, checkedAt);
      if (!assessment.ok) {
        const lastError = `Update held: ${assessment.reasons.join(", ")}`;
        console.warn(`${LOG_TAG} ${list.name}: ${lastError}`);
        return {
          id,
          url,
          status: {
            ...inUse,
            lastChecked: checkedAt,
            syncStatus: nextListStatus(list, "held", Boolean(cached)),
            lastError,
          },
        };
      }
    }
    console.log(
      `${LOG_TAG} Parsed ${next.blocked.length} blocks / ${next.exceptions.length} exceptions from ${list.name}`,
    );
    return {
      id,
      url,
      entry: {
        blocked: next.blocked.slice(0, MAX_DOMAINS_PER_LIST),
        exceptions: next.exceptions.slice(0, MAX_DOMAINS_PER_LIST),
        network: next.network.slice(0, MAX_NETWORK_FILTERS_PER_LIST),
        cosmetic: next.cosmetic.slice(0, MAX_COSMETIC_FILTERS_PER_LIST),
        domainCount: next.domainCount,
        url,
        fingerprint,
      },
      status: { ...downloaded, domainCount: next.domainCount },
    };
  } catch (err) {
    logErr(`fetch ${list.name}`, err);
    return {
      id,
      url,
      status: {
        ...inUse,
        lastChecked: Date.now(),
        syncStatus: nextListStatus(list, "unreachable", Boolean(cached)),
        lastError: shortError(err),
      },
    };
  }
}
