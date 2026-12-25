import { sanitizeUrlFilter } from "./parser.js";

const MAX_LENGTH = 500;
const PRINTABLE_ASCII_RE = /^[\x20-\x7e]*$/;
const NON_ASCII_RE = /[^\x00-\x7f]/;
const PATTERN_RE = /^(\|\||\|?[a-z][a-z0-9+.-]*:\/\/)?([^/?#^|:]*)([^]*)$/i;
const HOST_LABEL_RE = /^[a-z0-9-]{1,63}(?:\.[a-z0-9-]{1,63})*$/;
const POSSIBLE_SITE_RE = /^[^/?=&#]*/;

const refuse = (reason) => ({ reason });

function toPunycode(label) {
  try {
    const { hostname } = new URL(`http://${label}.test/`);
    const converted = hostname.slice(0, -".test".length);
    return HOST_LABEL_RE.test(converted) ? converted : null;
  } catch {
    return null;
  }
}

function encodeText(text) {
  return text.replace(/[^\x00-\x7f]+/g, encodeURIComponent);
}

function toAscii(pattern) {
  const [, anchor = "", host, rest] = PATTERN_RE.exec(pattern);
  if (!anchor && NON_ASCII_RE.test(POSSIBLE_SITE_RE.exec(pattern)[0])) {
    return refuse(
      "Start the pattern with || for a site name, or with / for another part of the address.",
    );
  }
  if (!anchor) return { urlFilter: encodeText(pattern) };
  const labels = [];
  for (const label of host.split(".")) {
    if (!NON_ASCII_RE.test(label)) {
      labels.push(label);
      continue;
    }
    if (label.includes("*")) {
      return refuse(`Write the whole name instead of "${label}". Part of it cannot be matched.`);
    }
    const converted = toPunycode(label);
    if (!converted) return refuse(`"${label}" is not a valid site name.`);
    labels.push(converted);
  }
  return { urlFilter: anchor + labels.join(".") + encodeText(rest) };
}

export function normalizeUrlFilter(pattern) {
  const trimmed = typeof pattern === "string" ? pattern.trim() : "";
  if (!trimmed) return refuse("Enter an address pattern, such as ||example.com^.");
  if (trimmed.length > MAX_LENGTH) return refuse(`Use at most ${MAX_LENGTH} characters.`);
  if (!sanitizeUrlFilter(trimmed) || trimmed.includes("\x7f") || !trimmed.isWellFormed()) {
    return refuse('Remove line breaks and the characters < > " { } \\ ` from the pattern.');
  }
  if (trimmed.startsWith("||*")) return refuse("Remove the * after ||.");

  const { urlFilter, reason } = toAscii(trimmed);
  if (reason) return refuse(reason);
  if (urlFilter.length > MAX_LENGTH) {
    return refuse(
      `Shorten the pattern. Written as a web address it is longer than ${MAX_LENGTH} characters.`,
    );
  }
  if (!PRINTABLE_ASCII_RE.test(urlFilter)) return refuse("Remove the unusual characters.");
  return { urlFilter };
}
