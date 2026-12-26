// Pure, side-effect-free utilities shared by the service worker.
// Kept in its own module so it can be unit-tested without mocking `chrome.*`.

// ─── Domain + URL validation ────────────────────────────────────────────────

const DOMAIN_RE =
  /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:[a-z]{2,63}|xn--[a-z0-9](?:[a-z0-9-]{0,57}[a-z0-9])?)$/i;

export function isValidDomain(v) {
  return typeof v === "string" && v.length <= 253 && DOMAIN_RE.test(v);
}

export function isBoolean(v) {
  return v === true || v === false;
}

export function sanitizeUrlFilter(pattern) {
  if (typeof pattern !== "string") return null;
  const trimmed = pattern.trim();
  if (trimmed.length === 0 || trimmed.length > 500) return null;
  // Reject angle brackets, braces, backticks, quotes, backslash, control chars —
  // anything that either can't appear in a DNR urlFilter or suggests injection.
  if (/[<>"{}\\`\x00-\x1f]/.test(trimmed)) return null;
  return trimmed;
}

export function isValidHttpUrl(s) {
  if (typeof s !== "string" || s.length > 2048) return false;
  try {
    const u = new URL(s);
    return u.protocol === "https:" || u.protocol === "http:";
  } catch {
    return false;
  }
}

export function httpHostname(url) {
  return isValidHttpUrl(url) ? new URL(url).hostname : null;
}

export function isLikelyFilterListContentType(contentType) {
  if (typeof contentType !== "string" || contentType.trim() === "") return true;
  const type = contentType.split(";", 1)[0].trim().toLowerCase();
  if (type === "text/html" || type === "application/xhtml+xml") return false;
  if (type.startsWith("text/")) return true;
  return type === "application/octet-stream";
}

export function looksLikeFilterListText(text) {
  if (typeof text !== "string") return false;
  const start = text.trimStart().slice(0, 256).toLowerCase();
  return !start.startsWith("<!doctype html") && !start.startsWith("<html");
}

export function domainToMatchPatterns(domain) {
  return [`*://${domain}/*`, `*://*.${domain}/*`];
}

export const VALID_RULE_TYPES = new Set(["block", "allow", "redirect"]);

// ─── AdBlock-Plus list parser ───────────────────────────────────────────────
//
// Converts a conservative subset of ABP/hosts syntax to hostname lists suitable
// for declarativeNetRequest requestDomains. Returns { blocked, exceptions } -
// both deduplicated, lowercase, and validated as real domains.
//
// Supported:
//   ||domain.tld^                   block on domain and its subdomains
//   ||domain.tld^$third-party       third-party host block
//   ||domain.tld                    treated the same as ||domain.tld^
//   domain.tld                      bare host on its own line
//   0.0.0.0 domain.tld              common hosts-file form
//   @@||domain.tld^                 exception — reported separately
//
// Skipped here (would be lossy or overbroad as a plain host block); scoped
// network rules are compiled separately by lib/network-filters.js:
//   URL/path-scoped rules (||domain.tld/path, |https://domain.tld/path)
//   element-hiding rules (##, #@#, #?#, #$#)
//   regex rules (/foo/) and wildcard patterns
//   rules with unsupported modifiers ($script, $domain=, $redirect, etc.)
//
// The exception list is returned so callers can subtract it from their final
// blocked set (ABP semantics).

const BARE_HOST_RE = /^[a-z0-9][a-z0-9.-]*\.[a-z]{2,}$/i;
const HOSTS_LINE_RE = /^(?:0\.0\.0\.0|127\.0\.0\.1|::1?)\s+([a-z0-9][a-z0-9.-]*\.[a-z]{2,})$/i;

function extractDomainOnlyRule(body) {
  if (body.startsWith("||")) {
    const rest = body.slice(2);
    const separatorIdx = rest.indexOf("^");
    const host = separatorIdx >= 0 ? rest.slice(0, separatorIdx) : rest;
    const suffix = separatorIdx >= 0 ? rest.slice(separatorIdx + 1) : "";
    if (suffix.length > 0 || host.length === 0 || /[/:*|^]/.test(host)) return null;
    return host;
  }

  const hostsMatch = body.match(HOSTS_LINE_RE);
  if (hostsMatch) return hostsMatch[1];

  if (BARE_HOST_RE.test(body)) return body;
  return null;
}

export function parseDomainFilterLine(line) {
  if (!line || line.startsWith("!") || line.startsWith("[")) return null;

  // Element-hiding, scriptlet, and regex rules — out of scope for DNR.
  if (line.includes("##") || line.includes("#@#") || line.includes("#?#") || line.includes("#$#"))
    return null;
  if (line.startsWith("/") && line.endsWith("/") && line.length > 2) return null;

  const isException = line.startsWith("@@");
  let body = isException ? line.slice(2) : line;
  const modIdx = body.indexOf("$");
  const modifiers = modIdx >= 0 ? body.slice(modIdx + 1) : "";
  if (modIdx >= 0) body = body.slice(0, modIdx);
  if (!["", "third-party"].includes(modifiers.trim().toLowerCase())) return null;

  const domain = extractDomainOnlyRule(body)?.toLowerCase();
  return domain && isValidDomain(domain) ? { domain, isException } : null;
}

export function parseAbpList(text) {
  const blocked = [];
  const exceptions = [];
  const seenBlocked = new Set();
  const seenExceptions = new Set();

  if (typeof text !== "string" || text.length === 0) return { blocked, exceptions };

  const lines = text.split("\n");

  for (const raw of lines) {
    const rule = parseDomainFilterLine(raw.trim());
    if (!rule) continue;
    const seen = rule.isException ? seenExceptions : seenBlocked;
    if (seen.has(rule.domain)) continue;
    seen.add(rule.domain);
    (rule.isException ? exceptions : blocked).push(rule.domain);
  }

  return { blocked, exceptions };
}

const FILTER_LIST_BROAD_DOMAINS = new Set([
  "co.uk",
  "org.uk",
  "net.uk",
  "ac.uk",
  "gov.uk",
  "com.au",
  "net.au",
  "org.au",
  "edu.au",
  "gov.au",
  "co.nz",
  "org.nz",
  "com.br",
  "com.cn",
  "com.hk",
  "co.jp",
  "co.kr",
  "co.za",
  "co.in",
  "com.mx",
  "com.tr",
]);

const FILTER_LIST_CRITICAL_DOMAINS = new Set([
  "accounts.google.com",
  "adobe.com",
  "adyen.com",
  "amazon.com",
  "amazonaws.com",
  "apple.com",
  "archive.org",
  "auth0.com",
  "bing.com",
  "chatgpt.com",
  "chrome.google.com",
  "claude.ai",
  "cloudflare.com",
  "cloudfront.net",
  "discord.com",
  "docs.google.com",
  "drive.google.com",
  "dropbox.com",
  "duckduckgo.com",
  "ebay.com",
  "facebook.com",
  "fastly.net",
  "github.com",
  "githubusercontent.com",
  "gitlab.com",
  "gmail.com",
  "google.com",
  "googleapis.com",
  "googleusercontent.com",
  "googlevideo.com",
  "gstatic.com",
  "icloud.com",
  "instagram.com",
  "jsdelivr.net",
  "klarna.com",
  "letsencrypt.org",
  "linkedin.com",
  "live.com",
  "login.live.com",
  "login.microsoftonline.com",
  "mail.google.com",
  "mastercard.com",
  "microsoft.com",
  "microsoftonline.com",
  "mozilla.org",
  "netflix.com",
  "nflxvideo.net",
  "npmjs.com",
  "office.com",
  "office365.com",
  "okta.com",
  "openai.com",
  "outlook.com",
  "paypal.com",
  "proton.me",
  "reddit.com",
  "sharepoint.com",
  "shopify.com",
  "signal.org",
  "slack.com",
  "spotify.com",
  "stackoverflow.com",
  "stripe.com",
  "telegram.org",
  "twitch.tv",
  "twitter.com",
  "visa.com",
  "whatsapp.com",
  "whatsapp.net",
  "wikimedia.org",
  "wikipedia.org",
  "windowsupdate.com",
  "wise.com",
  "www.google.com",
  "www.youtube.com",
  "x.com",
  "yahoo.com",
  "youtube.com",
  "ytimg.com",
  "zoom.us",
]);

const PROTECTED_HOSTS = [
  ...FILTER_LIST_CRITICAL_DOMAINS,
  ...[...FILTER_LIST_BROAD_DOMAINS].map((suffix) => `any.${suffix}`),
];

const PROTECTED_DOMAINS = new Set(
  PROTECTED_HOSTS.flatMap((host) => {
    const labels = host.split(".");
    return labels.map((_, start) => labels.slice(start).join("."));
  }),
);

const PROTECTED_ADDRESSES = PROTECTED_HOSTS.flatMap((host) => [
  `https://${host}/`,
  `http://${host}/`,
]).join("\n");

const COUNTRY_SUFFIX_RE = /^(?:ac|asso|co|com|edu|gob|gouv|gov|mil|net|nom|org|sch)\.[a-z]{2}$/;
const SUFFIX_COUNTRIES = {
  biz: "az bb cy et fj gh id in ki ls mv mw my ni nr pk pl pr ss tj tr tt vn zm",
  firm: "ht in nf ro ve",
  go: "ci cr id it jp ke kr th tj tz ug",
  gv: "ao at",
  ind: "br gt in kw tn",
  int: "ar az bo ci cv in la lk mv mw ni pt tj ve vn",
  k12: "ec il tr vi",
  ltd: "cy gi lk uk",
  ne: "jp ke kr tz ug us",
  or: "at bi ci cr id it jp ke kr mu th tz ug us",
  priv: "hu me no pl",
  sc: "cn ke kr ls tz ug us",
};
const COUNTRY_SUFFIXES = new Set(
  Object.entries(SUFFIX_COUNTRIES).flatMap(([label, countries]) =>
    countries.split(" ").map((country) => `${label}.${country}`),
  ),
);
const WHOLE_HOST_RE = /^(?:\|\||\|?https?:\/\/|:?\/\/)?[*.]*([a-z0-9-]+\.[a-z0-9-]+)[/^*|]*$/;

export function isPublicSuffix(value) {
  const host = value.toLowerCase();
  return !host.includes(".") || COUNTRY_SUFFIX_RE.test(host) || COUNTRY_SUFFIXES.has(host);
}

function hasProtectedText(urlFilter) {
  const literals = urlFilter.toLowerCase().split(/[*^|]+/);
  return literals.every((literal) => PROTECTED_ADDRESSES.includes(literal));
}

export function isUnsafeBlockTarget(urlFilter) {
  const [, host] = urlFilter.toLowerCase().match(WHOLE_HOST_RE) ?? [];
  if (host && isPublicSuffix(host)) return true;
  if (!hasProtectedText(urlFilter)) return false;
  const source = urlFilter
    .replace(/[.+?${}()[\]\\]/g, "\\$&")
    .replace(/(?<!^\|?)\|(?!$)/g, "\\|")
    .replace(/\*+/g, ".*")
    .replace(/\^/g, "(?:[^\\w.%\\n-]|$)")
    .replace(/^\|\|/, "^https?://(?:[^/\\n]*\\.)?")
    .replace(/^\|/, "^")
    .replace(/\|$/, "$");
  return new RegExp(source, "im").test(PROTECTED_ADDRESSES);
}

function normalizedDomainSet(domains) {
  const out = new Set();
  if (!Array.isArray(domains)) return out;
  for (const raw of domains) {
    if (typeof raw !== "string") continue;
    const domain = raw.toLowerCase();
    if (isValidDomain(domain)) out.add(domain);
  }
  return out;
}

function finiteCount(value, fallback) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : fallback;
}

const MIN_BASELINE = 25;
const MAX_GROWTH_RATIO = 3;
const MAX_REMOVAL_RATIO = 0.8;
const MIN_RETAINED_RATIO = 0.35;

export function assessFilterListUpdate(previousBlocked, nextBlocked, options = {}) {
  const previous = normalizedDomainSet(previousBlocked);
  const next = normalizedDomainSet(nextBlocked);
  const previousTotal = finiteCount(options.previousTotal, previous.size);
  const nextTotal = finiteCount(options.nextTotal, next.size);
  const minDomains = finiteCount(options.minDomains, 1);
  const maxDomains = finiteCount(options.maxDomains, 100000);

  let addedCount = 0;
  for (const domain of next) {
    if (!previous.has(domain)) addedCount++;
  }
  let removedCount = 0;
  for (const domain of previous) {
    if (!next.has(domain)) removedCount++;
  }

  const unsafeDomains = [...next].filter(
    (domain) => PROTECTED_DOMAINS.has(domain) || isPublicSuffix(domain),
  );
  const reasons = [];
  if (nextTotal < minDomains) reasons.push("too-few-domains");
  if (nextTotal > maxDomains) reasons.push("too-many-domains");
  if (unsafeDomains.length > 0) reasons.push("unsafe-domains");

  if (previousTotal >= MIN_BASELINE) {
    if (nextTotal < previousTotal * MIN_RETAINED_RATIO) reasons.push("large-shrink");
    if (nextTotal > previousTotal * MAX_GROWTH_RATIO) reasons.push("large-growth");
  }
  if (previous.size >= MIN_BASELINE && removedCount / previous.size > MAX_REMOVAL_RATIO) {
    reasons.push("large-removal");
  }

  for (const [kind, before, after] of [
    ["network", options.previousNetworkCount, options.nextNetworkCount],
    ["cosmetic", options.previousCosmeticCount, options.nextCosmeticCount],
  ]) {
    const previousCount = finiteCount(before, 0);
    const nextCount = finiteCount(after, 0);
    if (previousCount < MIN_BASELINE) continue;
    if (nextCount < previousCount * MIN_RETAINED_RATIO) reasons.push(`large-${kind}-shrink`);
    if (nextCount > previousCount * MAX_GROWTH_RATIO) reasons.push(`large-${kind}-growth`);
  }

  return {
    ok: reasons.length === 0,
    reasons,
    addedCount,
    removedCount,
    unsafeDomains,
  };
}

export function mergeFilterListDomains(entries, limit) {
  if (!Array.isArray(entries) || !Number.isInteger(limit) || limit <= 0) return [];

  const exceptions = normalizedDomainSet(entries.flatMap((entry) => entry?.exceptions ?? []));
  const queues = [];
  for (const entry of entries) {
    if (!entry || !Array.isArray(entry.blocked)) continue;
    const listSeen = new Set();
    const domains = [];
    for (const raw of entry.blocked) {
      if (typeof raw !== "string") continue;
      const domain = raw.toLowerCase();
      if (!isValidDomain(domain) || exceptions.has(domain) || listSeen.has(domain)) continue;
      listSeen.add(domain);
      domains.push(domain);
    }
    if (domains.length > 0) queues.push({ domains, index: 0 });
  }

  const merged = [];
  const seen = new Set();
  while (merged.length < limit) {
    let added = false;
    for (const queue of queues) {
      while (queue.index < queue.domains.length) {
        const domain = queue.domains[queue.index++];
        if (seen.has(domain)) continue;
        seen.add(domain);
        merged.push(domain);
        added = true;
        break;
      }
      if (merged.length >= limit) break;
    }
    if (!added) break;
  }
  return merged;
}
