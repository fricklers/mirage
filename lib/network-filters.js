import { isHidingException } from "./cosmetic-filters.js";
import {
  isProtectedDomain,
  isPublicSuffix,
  isUnsafeBlockTarget,
  isValidDomain,
  parseDomainFilterLine,
} from "./parser.js";
import { RULE_PRIORITY } from "./rule-priorities.js";

const DEFAULT_RESOURCE_TYPES = Object.freeze([
  "sub_frame",
  "script",
  "image",
  "xmlhttprequest",
  "ping",
  "stylesheet",
  "font",
  "media",
  "object",
  "websocket",
  "other",
]);

const RESOURCE_TYPE_OPTIONS = new Map([
  ["script", "script"],
  ["image", "image"],
  ["stylesheet", "stylesheet"],
  ["font", "font"],
  ["media", "media"],
  ["object", "object"],
  ["subdocument", "sub_frame"],
  ["xmlhttprequest", "xmlhttprequest"],
  ["ping", "ping"],
  ["websocket", "websocket"],
  ["other", "other"],
]);

const PAGE_ONLY_OPTIONS = new Set(["popup", "document"]);
const OPTIONS_RE = /\$(~?[a-z0-9-]+(?:=[^,]*)?(?:,~?[a-z0-9-]+(?:=[^,]*)?)*)$/i;
const ELEMENT_RULE_RE = /#[@?$%]*#/;
const URL_FILTER_RE = /^[\x21-\x7e]+$/;
const HOST_PATTERN_RE = /^\|\|([a-z0-9-]+(?:\.[a-z0-9-]+)+)(?:[/^](.*))?$/i;
const PATH_TEXT_RE = /[a-z0-9]{4}/i;
const MAX_FILTER_LENGTH = 4096;
const MIN_UNSCOPED_LITERALS = 4;

export const UNSAFE_TARGET = "unsafe target";

export const NETWORK_RULE_PRIORITY = Object.freeze({
  block: RULE_PRIORITY.listBlock,
  allow: RULE_PRIORITY.listAllow,
  importantBlock: RULE_PRIORITY.listImportantBlock,
  importantAllow: RULE_PRIORITY.listImportantAllow,
});

function splitDomains(value) {
  const included = [];
  const excluded = [];
  for (const raw of value.split("|")) {
    const negated = raw.startsWith("~");
    const domain = (negated ? raw.slice(1) : raw).toLowerCase();
    if (!isValidDomain(domain)) return null;
    (negated ? excluded : included).push(domain);
  }
  return { included, excluded };
}

function parseOptions(text, skip) {
  const included = new Set();
  const excluded = new Set();
  const parsed = { condition: {}, important: false };
  let pageOnly = false;

  for (const raw of text ? text.split(",") : []) {
    const negated = raw.startsWith("~");
    const [rawName, ...rest] = (negated ? raw.slice(1) : raw).split("=");
    const name = rawName.toLowerCase();
    const value = rest.join("=");

    if (RESOURCE_TYPE_OPTIONS.has(name)) {
      (negated ? excluded : included).add(RESOURCE_TYPE_OPTIONS.get(name));
    } else if (PAGE_ONLY_OPTIONS.has(name)) {
      if (!negated) pageOnly = true;
    } else if (name === "third-party") {
      parsed.condition.domainType = negated ? "firstParty" : "thirdParty";
    } else if (name === "domain" && !negated) {
      const domains = splitDomains(value);
      if (!domains) return skip("unsupported domain");
      if (domains.included.length > 0) parsed.condition.initiatorDomains = domains.included;
      if (domains.excluded.length > 0) parsed.condition.excludedInitiatorDomains = domains.excluded;
    } else if (name === "denyallow" && !negated) {
      const domains = splitDomains(value);
      if (!domains || domains.excluded.length > 0) return skip("unsupported domain");
      parsed.condition.excludedRequestDomains = domains.included;
    } else if (name === "match-case" && !negated) {
      parsed.condition.isUrlFilterCaseSensitive = true;
    } else if (name === "important" && !negated) {
      parsed.important = true;
    } else {
      return skip("unsupported option");
    }
  }

  if (pageOnly && included.size === 0) return skip("unsupported option");
  const candidates = included.size > 0 ? [...included] : DEFAULT_RESOURCE_TYPES;
  parsed.condition.resourceTypes = candidates.filter((type) => !excluded.has(type));
  return parsed.condition.resourceTypes.length > 0 ? parsed : skip("unsupported option");
}

export function compileNetworkFilter(line, skip = () => null) {
  if (typeof line !== "string" || line.length === 0 || /^[!#[]/.test(line)) return null;
  if (ELEMENT_RULE_RE.test(line) || isHidingException(line)) return null;
  if (line.length > MAX_FILTER_LENGTH) return skip("too long");

  const isException = line.startsWith("@@");
  let pattern = isException ? line.slice(2) : line;
  const options = pattern.match(OPTIONS_RE);
  if (options) pattern = pattern.slice(0, options.index);
  if (pattern.startsWith("/") && pattern.endsWith("/") && pattern.length > 1) {
    return skip("regular expression");
  }

  const parsed = parseOptions(options?.[1], skip);
  if (!parsed) return null;

  pattern = pattern.replace(/^\*+/, "").replace(/\*+$/, "");
  if (pattern.startsWith("||*")) return skip("unsupported pattern");
  if (pattern.length > 0) {
    if (!URL_FILTER_RE.test(pattern)) return skip("unsupported pattern");
    parsed.condition.urlFilter = pattern;
  }
  const { initiatorDomains: sites } = parsed.condition;
  const isTooShort = pattern.replace(/[|^*]/g, "").length < MIN_UNSCOPED_LITERALS;
  if (!sites && isTooShort) return skip("too broad");
  if (!isException) {
    const isBroad = isTooShort || isUnsafeBlockTarget(pattern);
    const isUnsafe = sites
      ? sites.some((site) => isPublicSuffix(site) || (isBroad && isProtectedDomain(site)))
      : isBroad;
    if (isUnsafe) return skip(UNSAFE_TARGET);
  }

  const kind = isException ? "allow" : "block";
  const priorityKey = parsed.important ? `important${isException ? "Allow" : "Block"}` : kind;
  return {
    priority: NETWORK_RULE_PRIORITY[priorityKey],
    action: { type: kind },
    condition: parsed.condition,
  };
}

export function isBroadException(line) {
  const rule = compileNetworkFilter(line);
  if (rule?.action.type !== "allow") return false;
  const { initiatorDomains, domainType, urlFilter = "" } = rule.condition;
  if (domainType === "firstParty") return false;
  if (initiatorDomains && !initiatorDomains.some(isPublicSuffix)) return false;
  const [, host, path = ""] = urlFilter.match(HOST_PATTERN_RE) ?? [];
  if (!host || isPublicSuffix(host)) return true;
  return !PATH_TEXT_RE.test(path);
}

export function parseNetworkFilters(text, skip) {
  if (typeof text !== "string") return [];
  const filters = new Set();
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (!line || filters.has(line)) continue;
    const domainRule = parseDomainFilterLine(line);
    if (domainRule && !domainRule.isException) continue;
    if (compileNetworkFilter(line, skip)) filters.add(line);
  }
  return [...filters];
}
