import { domainToMatchPatterns, isValidDomain } from "./parser.js";

const IP_ADDRESS_RE = /^(?:\d{1,3}(?:\.\d{1,3}){3}|\[[0-9a-f:.]+\])$/;

function isIpAddress(value) {
  if (!IP_ADDRESS_RE.test(value)) return false;
  try {
    return new URL(`http://${value}/`).hostname === value;
  } catch {
    return false;
  }
}

export function isValidSite(value) {
  if (typeof value !== "string") return false;
  return value === "localhost" || isIpAddress(value) || isValidDomain(value);
}

export function normalizeHostname(hostname) {
  return hostname.toLowerCase().replace(/\.$/, "");
}

export function coveringSite(hostname, sites) {
  if (typeof hostname !== "string" || !Array.isArray(sites)) return null;
  const listed = new Set(sites.filter(isValidSite));
  const labels = normalizeHostname(hostname).split(".");
  for (let start = 0; start < labels.length; start++) {
    const candidate = labels.slice(start).join(".");
    if (listed.has(candidate)) return candidate;
  }
  return null;
}

export function siteToMatchPatterns(site) {
  return isIpAddress(site) ? [`*://${site}/*`] : domainToMatchPatterns(site);
}
