import { isPlainObject } from "../lib/filter-list-state.js";
import { watchedAttributes } from "../lib/procedural-filters.js";
import { PRODUCT_SURFACE_EXCEPTIONS, activeCompatibilityGroups } from "../lib/product-surfaces.js";
import { readProtection } from "../lib/protection.js";
import * as settings from "../lib/settings.js";
import { findInvalidRules } from "../lib/user-rules.js";
import { handlesConsent, rejectThroughConsentApi } from "./consent-api.js";
import { applyCosmeticFilters } from "./hiding-rules.js";
import { syncBuiltInLists, syncDueLists, syncList } from "./list-sync.js";
import { fireAndForget, logErr } from "./log.js";
import { applyProtection } from "./protection.js";
import { changeSettings } from "./settings.js";

async function readStats() {
  const data = await chrome.storage.local.get([
    "active",
    "allowlist",
    "cookieAllowlist",
    "compatibilityGroupsOff",
    "protection",
  ]);
  return {
    active: data.active !== false,
    protection: shownProtection(readProtection(data.protection)),
    allowlist: data.allowlist || [],
    cookieAllowlist: data.cookieAllowlist || [],
    compatibilityGroupsOff: data.compatibilityGroupsOff || [],
  };
}

async function readOverview() {
  const { compatibilityGroupsOff, ...stats } = await readStats();
  const leftAlone = new Set(activeCompatibilityGroups(compatibilityGroupsOff).map(({ id }) => id));
  return {
    ...stats,
    productSurfaceExceptions: PRODUCT_SURFACE_EXCEPTIONS.map((group) => ({
      ...group,
      active: leftAlone.has(group.id),
    })),
  };
}

const newId = (kind) => `${kind}-${Date.now()}-${Math.floor(Math.random() * 1e6).toString(36)}`;

const shownProtection = ({ state, problems, canRetry, unusableRules }) => ({
  state,
  problems,
  canRetry,
  unusableRules,
});

async function changeAndApply(change, args) {
  const answer = await changeSettings(change, args);
  if (!answer.ok) return answer;
  return { ...answer, protection: shownProtection(await applyProtection()) };
}

async function addCustomRule({ pattern, ruleType, redirectUrl }) {
  const answer = await changeSettings(settings.addCustomRule, {
    id: newId("rule"),
    createdAt: new Date().toISOString(),
    pattern,
    ruleType,
    redirectUrl,
  });
  if (!answer.ok) return answer;
  const protection = await applyProtection();
  const refused = protection.invalidRules.find(({ id }) => id === answer.id);
  if (!refused) return { ...answer, protection: shownProtection(protection) };
  await changeAndApply(settings.deleteCustomRule, { id: answer.id });
  return { ok: false, error: refused.reason };
}

export function handleMessage(message, sender, sendResponse) {
  if (sender.id !== chrome.runtime.id) return;
  if (!message || typeof message !== "object" || typeof message.type !== "string") return;

  (async () => {
    try {
      switch (message.type) {
        case "GET_STATS": {
          sendResponse({ ok: true, ...(await readStats()) });
          break;
        }

        case "APPLY_COSMETIC_FILTERS": {
          let procedural = [];
          try {
            procedural = await applyCosmeticFilters(sender);
          } catch (err) {
            if (!/No (?:tab|frame|document) with id/i.test(err?.message || "")) throw err;
          }
          sendResponse({ ok: true, procedural, attributes: watchedAttributes(procedural) });
          break;
        }

        case "GET_CONSENT_HANDLING": {
          sendResponse(await handlesConsent(sender));
          break;
        }

        case "CONSENT_API_REJECT": {
          sendResponse(await rejectThroughConsentApi(message.platform, sender));
          break;
        }

        case "GET_OVERVIEW": {
          sendResponse({ ok: true, ...(await readOverview()) });
          break;
        }

        case "SET_ACTIVE": {
          const answer = await changeAndApply(settings.setActive, { value: message.value });
          if (answer.ok && message.value) {
            fireAndForget(syncDueLists(), "SET_ACTIVE → sync");
          }
          sendResponse(answer);
          break;
        }

        case "ADD_TO_ALLOWLIST":
        case "REMOVE_FROM_ALLOWLIST": {
          const change =
            message.type === "ADD_TO_ALLOWLIST" ? settings.pauseSite : settings.resumeSite;
          const site = { domain: message.domain };
          sendResponse(await changeAndApply(change, site));
          break;
        }

        case "COOKIE_ALLOW_SITE":
        case "COOKIE_BLOCK_SITE": {
          const change =
            message.type === "COOKIE_ALLOW_SITE" ? settings.allowCookies : settings.blockCookies;
          sendResponse(await changeAndApply(change, { domain: message.domain }));
          break;
        }

        case "SET_COMPATIBILITY_GROUP_ACTIVE": {
          const { id, active } = message;
          sendResponse(await changeAndApply(settings.setCompatibilityGroupActive, { id, active }));
          break;
        }

        case "SYNC_FILTER_LISTS": {
          if (message.id !== undefined && typeof message.id !== "string") {
            sendResponse({ ok: false, error: "invalid id" });
            break;
          }
          const { active } = await chrome.storage.local.get("active");
          if (active === false) {
            sendResponse({
              ok: false,
              error: "Protection is off. Turn it on before syncing filter lists.",
            });
            break;
          }
          await (message.id === undefined ? syncBuiltInLists() : syncList(message.id));
          sendResponse({ ok: true });
          break;
        }

        case "GET_FILTER_LISTS": {
          const f = await chrome.storage.local.get(["filterListsConfig"]);
          sendResponse({
            ok: true,
            lists: Array.isArray(f.filterListsConfig) ? f.filterListsConfig : [],
          });
          break;
        }

        case "SET_FILTER_LIST_ACTIVE": {
          const { id, active } = message;
          const answer = await changeAndApply(settings.setFilterListActive, { id, active });
          if (answer.ok && active) fireAndForget(syncDueLists(), "SET_FILTER_LIST_ACTIVE → sync");
          sendResponse(answer);
          break;
        }

        case "ADD_FILTER_LIST": {
          const { name, url } = message;
          const answer = await changeAndApply(settings.addFilterList, {
            id: newId("custom"),
            createdAt: new Date().toISOString(),
            name,
            url,
          });
          if (answer.ok) fireAndForget(syncList(answer.id), "ADD_FILTER_LIST → sync");
          sendResponse(answer);
          break;
        }

        case "REMOVE_FILTER_LIST": {
          sendResponse(await changeAndApply(settings.removeFilterList, { id: message.id }));
          break;
        }

        case "RETRY_PROTECTION": {
          let protection = await applyProtection({ force: true });
          if (protection.missingLists.length > 0) {
            await syncDueLists();
            protection = await applyProtection();
          }
          sendResponse({ ok: true, protection: shownProtection(protection) });
          break;
        }

        case "GET_CUSTOM_RULES": {
          const { customRules, protection } = await chrome.storage.local.get([
            "customRules",
            "protection",
          ]);
          const rules = Array.isArray(customRules) ? customRules.filter(isPlainObject) : [];
          const invalid = new Map(
            [...readProtection(protection).invalidRules, ...findInvalidRules(rules)].map(
              ({ id, reason }) => [id, reason],
            ),
          );
          sendResponse({
            ok: true,
            rules: rules.map((rule) =>
              invalid.has(rule.id) ? { ...rule, invalid: invalid.get(rule.id) } : rule,
            ),
          });
          break;
        }

        case "ADD_CUSTOM_RULE": {
          sendResponse(await addCustomRule(message));
          break;
        }

        case "SET_CUSTOM_RULE_ACTIVE": {
          const { id, active } = message;
          sendResponse(await changeAndApply(settings.setCustomRuleActive, { id, active }));
          break;
        }

        case "DELETE_CUSTOM_RULE": {
          sendResponse(await changeAndApply(settings.deleteCustomRule, { id: message.id }));
          break;
        }

        default:
          sendResponse({ ok: false, error: "unknown message type" });
      }
    } catch (err) {
      logErr(`message handler (${message?.type})`, err);
      sendResponse({ ok: false, error: err?.message || "internal error" });
    }
  })();
  return true;
}
