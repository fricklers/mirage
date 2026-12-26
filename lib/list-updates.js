import { parseCosmeticFilters } from "./cosmetic-filters.js";
import {
  MAX_COSMETIC_FILTERS_PER_LIST,
  MAX_DOMAINS_PER_LIST,
  MAX_NETWORK_FILTERS_PER_LIST,
} from "./dnr-limits.js";
import { UNSAFE_TARGET, isBroadException, parseNetworkFilters } from "./network-filters.js";
import { assessFilterListUpdate, looksLikeFilterListText, parseAbpList } from "./parser.js";

const ACCEPTED_LINE_RE = /^! Accepted by Mirage: (\d{4}-\d{2}-\d{2})\r?$/m;

const DAY_MS = 24 * 60 * 60 * 1000;
const ACCEPTED_FOR_DAYS = 14;

export const utcDate = (time) => new Date(time).toISOString().slice(0, 10);

export function isAcceptanceCurrent(date, now) {
  const accepted = Date.parse(date);
  if (Number.isNaN(accepted) || utcDate(accepted) !== date) return false;
  const age = Math.floor((now - accepted) / DAY_MS);
  return age >= 0 && age <= ACCEPTED_FOR_DAYS;
}

export function markAccepted(text, date) {
  const unmarked = text.replace(ACCEPTED_LINE_RE, "! Accepted before");
  const secondLine = unmarked.indexOf("\n") + 1;
  return `${unmarked.slice(0, secondLine)}! Accepted by Mirage: ${date}\n${unmarked.slice(secondLine)}`;
}

export function parseFilterList(text) {
  if (!looksLikeFilterListText(text)) throw new Error("response looks like HTML");
  const skipped = {};
  const skip = (reason) => {
    skipped[reason] = (skipped[reason] ?? 0) + 1;
    return null;
  };
  const { blocked, exceptions } = parseAbpList(text);
  const network = parseNetworkFilters(text, skip);
  const cosmetic = parseCosmeticFilters(text, skip);
  if (blocked.length === 0 && network.length === 0 && cosmetic.length === 0) {
    throw new Error("no supported block rules found");
  }
  return {
    blocked,
    exceptions,
    network,
    cosmetic,
    domainCount: blocked.length,
    skipped,
    acceptedOn: text.match(ACCEPTED_LINE_RE)?.[1] ?? null,
  };
}

function newBroadExceptions(previous, next) {
  const known = new Set(previous.network);
  const knownDomains = new Set(previous.exceptions);
  return [
    ...new Set([
      ...next.exceptions
        .filter((domain) => !knownDomains.has(domain))
        .map((domain) => `@@||${domain}^`),
      ...next.network.filter((line) => !known.has(line) && isBroadException(line)),
    ]),
  ];
}

export function assessListUpdate(stored, next, minimum, now) {
  const previous = isAcceptanceCurrent(next.acceptedOn, now) ? null : stored;
  const assessment = assessFilterListUpdate(previous?.blocked || [], next.blocked, {
    previousTotal: previous?.domainCount,
    nextTotal: next.domainCount,
    minDomains: minimum.domains,
    maxDomains: MAX_DOMAINS_PER_LIST,
    previousNetworkCount: previous?.network?.length,
    nextNetworkCount: next.network.length,
    previousCosmeticCount: previous?.cosmetic?.length,
    nextCosmeticCount: next.cosmetic.length,
  });
  const reasons = [...assessment.reasons];
  if (next.skipped[UNSAFE_TARGET]) reasons.push("unsafe-rules");
  const broadExceptions =
    previous?.network && previous.exceptions ? newBroadExceptions(previous, next) : [];
  if (broadExceptions.length > 0) reasons.push("broad-exceptions");
  if (next.network.length < minimum.network) reasons.push("too-few-network");
  if (next.cosmetic.length < minimum.cosmetic) reasons.push("too-few-cosmetic");
  if (next.network.length > MAX_NETWORK_FILTERS_PER_LIST) reasons.push("too-many-network");
  if (next.cosmetic.length > MAX_COSMETIC_FILTERS_PER_LIST) reasons.push("too-many-cosmetic");
  return { ...assessment, reasons, broadExceptions, ok: reasons.length === 0 };
}
