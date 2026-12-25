import { isValidDomain } from "./parser.js";
import { compileProceduralSelector, isProceduralSelector } from "./procedural-filters.js";

const COSMETIC_RE = /^([^#\s]*)(##|#@#|#\?#)(.+)$/;
const OTHER_ELEMENT_RULE_RE = /^[^\s/#]*#[@?$%]+#/;
const HIDING_EXCEPTION_RE = /^@@.*[$,](?:generichide|elemhide|ghide|ehide)(?:,|$)/i;
const SUPPORTED_HIDING_EXCEPTION_RE =
  /^@@\|\|([a-z0-9.-]+)(?:\^|(\/[^*^|$]*))?\$(generichide|elemhide|ghide|ehide)$/i;
const ENTITY_RE = /^(?:[a-z0-9-]+\.)+\*$/;
const SIMPLE_SELECTOR_RE = /^[.#][a-z_][\w-]*$/i;
const TAG_ONLY_RE = /^[a-z*]+$/i;
const UNSUPPORTED_SELECTOR_RE =
  /^[+^]|[{}]|\/\*|\\$|:(?:-abp-(?!contains\()|contains|if|matches-|min-text-length|nth-ancestor|others|remove|style|upward|watch-attr|xpath)/i;
const SECOND_LEVEL_SUFFIXES = new Set(["ac", "co", "com", "edu", "gov", "ne", "net", "or", "org"]);
const SELECTORS_PER_RULE = 500;
const MAX_SELECTOR_LENGTH = 2048;
const MAX_TEXT_RULES_PER_FRAME = 50;
const ROOT_SUBJECT_RE = /(?:^|[\s>+~])(?:html|body|head)(?![\w-])[^\s>+~]*$|:root[^\s>+~]*$/i;
const HIDE_DECLARATION = "{display:none!important}";

function isBalanced(selector) {
  const closers = [];
  let quote = null;
  for (let i = 0; i < selector.length; i++) {
    const char = selector[i];
    if (char === "\\") i++;
    else if (quote) {
      if (char === quote) quote = null;
    } else if (char === '"' || char === "'") quote = char;
    else if (char === "@" || char === ";") return false;
    else if (char === "(") closers.push(")");
    else if (char === "[") closers.push("]");
    else if ((char === ")" || char === "]") && closers.pop() !== char) return false;
  }
  return quote === null && closers.length === 0;
}

function hidesDocumentRoot(selector) {
  let bare = selector
    .replace(/\\([0-9a-f]{1,6})\s?|\\./gi, (_, code) =>
      code ? String.fromCodePoint(Math.min(Number.parseInt(code, 16), 0x10ffff)) : "x",
    )
    .replace(/"[^"]*"|'[^']*'/g, "");
  for (let previous = null; previous !== bare;) {
    previous = bare;
    bare = bare.replace(/\[[^[\]]*\]/g, ".attribute").replace(/(?<!:(?:is|where))\([^()]*\)/gi, "");
  }
  return bare.split(/[,()]/).some((part) => ROOT_SUBJECT_RE.test(part.trim()));
}

export const isHidingException = (line) => HIDING_EXCEPTION_RE.test(line);

function parseHosts(text) {
  const included = [];
  const excluded = [];
  for (const raw of text ? text.toLowerCase().split(",") : []) {
    const negated = raw.startsWith("~");
    const host = negated ? raw.slice(1) : raw;
    if (!isValidDomain(host) && !ENTITY_RE.test(host)) return null;
    (negated ? excluded : included).push(host);
  }
  return { included, excluded };
}

export function compileCosmeticFilter(line, skip = () => null) {
  if (typeof line !== "string" || /^[!|/[]/.test(line)) return null;
  if (isHidingException(line)) {
    const [, host, path = "", option] =
      line.toLowerCase().match(SUPPORTED_HIDING_EXCEPTION_RE) ?? [];
    if (!isValidDomain(host)) return skip("unsupported hiding exception");
    return { kind: option.startsWith("e") ? "skipAll" : "skipGeneric", address: host + path };
  }

  const match = line.match(COSMETIC_RE);
  if (!match) return OTHER_ELEMENT_RULE_RE.test(line) ? skip("unsupported selector") : null;
  const hosts = parseHosts(match[1]);
  if (!hosts) return skip("unsupported domain");
  const selector = match[3].trim();
  if (
    selector.length === 0 ||
    selector.length > MAX_SELECTOR_LENGTH ||
    UNSUPPORTED_SELECTOR_RE.test(selector) ||
    !isBalanced(selector)
  ) {
    return skip("unsupported selector");
  }
  if (hidesDocumentRoot(selector)) return skip("document root");
  const procedural = isProceduralSelector(selector);
  if (procedural && !compileProceduralSelector(selector)) return skip("unsupported selector");

  const { included, excluded } = hosts;
  if (match[2] === "#@#") {
    return included.length > 0
      ? { kind: "unhide", hosts: included, selector }
      : skip("exception for every site");
  }
  if (included.length === 0 && (procedural || TAG_ONLY_RE.test(selector))) return skip("too broad");
  return { kind: procedural ? "procedural" : "hide", hosts: included, excluded, selector };
}

export function parseCosmeticFilters(text, skip) {
  if (typeof text !== "string") return [];
  const filters = new Set();
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (compileCosmeticFilter(line, skip)) filters.add(line);
  }
  return [...filters];
}

function addSelector(map, host, selector) {
  if (!map.has(host)) map.set(host, new Set());
  map.get(host).add(selector);
}

function selectorsByHost(map) {
  return Object.fromEntries([...map].map(([host, selectors]) => [host, [...selectors]]));
}

export function buildCosmeticIndex(filters) {
  const generic = new Set();
  const specific = new Map();
  const procedural = new Map();
  const unhide = new Map();
  const skipGeneric = new Set();
  const skipAll = new Set();

  for (const line of new Set(filters)) {
    const filter = compileCosmeticFilter(line);
    if (!filter) continue;
    if (filter.kind === "skipAll") skipAll.add(filter.address);
    else if (filter.kind === "skipGeneric") skipGeneric.add(filter.address);
    else if (filter.kind === "unhide") {
      for (const host of filter.hosts) addSelector(unhide, host, filter.selector);
    } else {
      if (filter.hosts.length === 0) generic.add(filter.selector);
      const siteRules = filter.kind === "procedural" ? procedural : specific;
      for (const host of filter.hosts) addSelector(siteRules, host, filter.selector);
      for (const host of filter.excluded) addSelector(unhide, host, filter.selector);
    }
  }

  return {
    generic: [...generic],
    specific: selectorsByHost(specific),
    procedural: selectorsByHost(procedural),
    unhide: selectorsByHost(unhide),
    skipGeneric: [...skipGeneric],
    skipAll: [...skipAll],
  };
}

export function hostnameLookupKeys(hostname) {
  const labels = hostname.toLowerCase().split(".");
  const keys = [];
  for (let start = 0; start < labels.length - 1; start++) {
    keys.push(labels.slice(start).join("."));
  }
  const suffixLengths = [1];
  if (labels.length > 2 && SECOND_LEVEL_SUFFIXES.has(labels.at(-2))) suffixLengths.push(2);
  for (const suffixLength of suffixLengths) {
    const name = labels.slice(0, -suffixLength);
    for (let start = 0; start < name.length; start++) {
      keys.push(`${name.slice(start).join(".")}.*`);
    }
  }
  return keys;
}

export function selectorsToCss(selectors) {
  const simple = selectors.filter((selector) => SIMPLE_SELECTOR_RE.test(selector));
  const rules = [];
  for (let start = 0; start < simple.length; start += SELECTORS_PER_RULE) {
    rules.push(simple.slice(start, start + SELECTORS_PER_RULE).join(",") + HIDE_DECLARATION);
  }
  for (const selector of selectors) {
    if (!SIMPLE_SELECTOR_RE.test(selector)) rules.push(selector + HIDE_DECLARATION);
  }
  return rules.join("\n");
}

function addressMatcher(addresses) {
  const known = new Set(addresses);
  const withPath = addresses.filter((address) => address.includes("/"));
  return (hosts, path) =>
    hosts.some(
      (host) => known.has(host) || withPath.some((address) => (host + path).startsWith(address)),
    );
}

export function createCosmeticMatcher(index) {
  const skipsGeneric = addressMatcher(index.skipGeneric);
  const skipsAll = addressMatcher(index.skipAll);
  const specific = new Map(Object.entries(index.specific));
  const procedural = new Map(Object.entries(index.procedural || {}));
  const unhide = new Map(Object.entries(index.unhide));
  const genericSelectors = new Set(index.generic);
  const genericCss = selectorsToCss(index.generic);

  return function filtersForFrame(hostname, path = "/") {
    const none = { css: "", procedural: [] };
    if (!isValidDomain(hostname)) return none;
    const keys = hostnameLookupKeys(hostname);
    if (skipsAll(keys, path.toLowerCase())) return none;

    const excluded = new Set(keys.flatMap((key) => unhide.get(key) || []));
    const siteSelectors = (map) =>
      [...new Set(keys.flatMap((key) => map.get(key) || []))].filter((item) => !excluded.has(item));
    const siteCss = selectorsToCss(siteSelectors(specific));
    const plans = siteSelectors(procedural)
      .map(compileProceduralSelector)
      .filter(Boolean)
      .slice(0, MAX_TEXT_RULES_PER_FRAME);
    if (skipsGeneric(keys, path.toLowerCase())) return { css: siteCss, procedural: plans };

    const overridesGeneric = [...excluded].some((selector) => genericSelectors.has(selector));
    const sharedCss = overridesGeneric
      ? selectorsToCss(index.generic.filter((selector) => !excluded.has(selector)))
      : genericCss;
    return { css: [sharedCss, siteCss].filter(Boolean).join("\n"), procedural: plans };
  };
}
