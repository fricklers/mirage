import { createCosmeticMatcher } from "../lib/cosmetic-filters.js";
import { isPlainObject } from "../lib/filter-list-state.js";
import { httpHostname } from "../lib/parser.js";
import { compatibilityGroupFor } from "../lib/product-surfaces.js";
import { coveringSite } from "../lib/site-policy.js";

let cosmeticMatcherPromise = null;

function getCosmeticMatcher() {
  cosmeticMatcherPromise ??= chrome.storage.local
    .get("cosmeticIndex")
    .then(({ cosmeticIndex }) =>
      isPlainObject(cosmeticIndex)
        ? createCosmeticMatcher(cosmeticIndex)
        : () => ({ css: "", procedural: [] }),
    )
    .catch((err) => {
      cosmeticMatcherPromise = null;
      throw err;
    });
  return cosmeticMatcherPromise;
}

export function forgetCosmeticMatcher() {
  cosmeticMatcherPromise = null;
}

export async function applyCosmeticFilters(sender) {
  const frameHost = httpHostname(sender.url);
  const pageHost = httpHostname(sender.tab?.url) || frameHost;
  if (!frameHost || !sender.documentId || !Number.isInteger(sender.tab?.id)) return [];

  const { active, allowlist, compatibilityGroupsOff } = await chrome.storage.local.get([
    "active",
    "allowlist",
    "compatibilityGroupsOff",
  ]);
  if (active === false) return [];
  if (
    coveringSite(pageHost, allowlist) ||
    compatibilityGroupFor(pageHost, compatibilityGroupsOff)
  ) {
    return [];
  }

  const { pathname, search } = new URL(sender.url);
  const { css, procedural } = (await getCosmeticMatcher())(frameHost, pathname + search);
  if (css) {
    await chrome.scripting.insertCSS({
      target: { tabId: sender.tab.id, documentIds: [sender.documentId] },
      css,
      origin: "USER",
    });
  }
  return procedural;
}
