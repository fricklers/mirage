import { MAX_CUSTOM_RULES, MAX_EXCLUDE_DOMAINS } from "./dnr-limits.js";
import { LIST_PARTS, isPlainObject, listsFrom, mergeListSync } from "./filter-list-state.js";
import { VALID_RULE_TYPES, isBoolean, isValidHttpUrl } from "./parser.js";
import { PRODUCT_SURFACE_GROUPS } from "./product-surfaces.js";
import { PARTS } from "./protection.js";
import { checkCustomRule } from "./user-rules.js";
import { isValidSite } from "./site-policy.js";
import { normalizeUrlFilter } from "./url-filter.js";

export const MAX_FILTER_LISTS = 50;
const MAX_NAME_LENGTH = 80;
const LIST_KEYS = ["filterListsConfig", "filterListCache"];

const PAUSE_PARTS = ["userRules", "scripts"];
const COMPATIBILITY_PARTS = ["userRules", "scripts"];
const COOKIE_PARTS = ["scripts"];
const RULE_PARTS = ["userRules"];

const refuse = (error) => ({ error });
const isCompatibilityGroup = (id) =>
  typeof id === "string" && Object.hasOwn(PRODUCT_SURFACE_GROUPS, id);
const text = (value) => (typeof value === "string" ? value.trim() : "");
const rulesFrom = (customRules) => (Array.isArray(customRules) ? customRules : []);

function addSite(key, listName, touches) {
  return {
    touches,
    keys: [key],
    reduce(stored, { domain }) {
      if (!isValidSite(domain)) return refuse("invalid domain");
      const sites = Array.isArray(stored[key]) ? stored[key].filter(isValidSite) : [];
      if (sites.includes(domain)) return {};
      if (sites.length >= MAX_EXCLUDE_DOMAINS) {
        return refuse(`${listName} is full (limit ${MAX_EXCLUDE_DOMAINS}). Remove a site first.`);
      }
      return { patch: { [key]: [...sites, domain] } };
    },
  };
}

function removeSite(key, touches) {
  return {
    touches,
    keys: [key],
    reduce(stored, { domain }) {
      if (!isValidSite(domain)) return refuse("invalid domain");
      const sites = Array.isArray(stored[key]) ? stored[key] : [];
      return { patch: { [key]: sites.filter((site) => isValidSite(site) && site !== domain) } };
    },
  };
}

export const setActive = {
  touches: PARTS.filter((part) => part !== "hidingRules"),
  keys: ["active"],
  reduce({ active }, { value }) {
    if (!isBoolean(value)) return refuse("value must be boolean");
    return active === value ? {} : { patch: { active: value } };
  },
};

export const pauseSite = addSite("allowlist", "Allowlist", PAUSE_PARTS);
export const resumeSite = removeSite("allowlist", PAUSE_PARTS);
export const allowCookies = addSite("cookieAllowlist", "Cookie allowlist", COOKIE_PARTS);
export const blockCookies = removeSite("cookieAllowlist", COOKIE_PARTS);

export const setCompatibilityGroupActive = {
  touches: COMPATIBILITY_PARTS,
  keys: ["compatibilityGroupsOff"],
  reduce({ compatibilityGroupsOff }, { id, active }) {
    if (!isCompatibilityGroup(id)) return refuse("unknown group");
    if (!isBoolean(active)) return refuse("active must be boolean");
    const stored = Array.isArray(compatibilityGroupsOff) ? compatibilityGroupsOff : [];
    const off = stored.filter(isCompatibilityGroup);
    if (off.includes(id) !== active) return {};
    return {
      patch: {
        compatibilityGroupsOff: active ? off.filter((group) => group !== id) : [...off, id],
      },
    };
  },
};

export const addCustomRule = {
  touches: RULE_PARTS,
  keys: ["customRules"],
  reduce({ customRules }, { id, createdAt, pattern, ruleType, redirectUrl }) {
    const { urlFilter, reason } = normalizeUrlFilter(pattern);
    if (reason) return refuse(reason);
    if (!VALID_RULE_TYPES.has(ruleType)) return refuse("invalid rule type");
    const target = text(redirectUrl);
    if (ruleType === "redirect" && !isValidHttpUrl(target)) {
      return refuse("Redirect URL must be http(s)");
    }
    const rules = rulesFrom(customRules);
    if (rules.length >= MAX_CUSTOM_RULES) return refuse("Too many custom rules");
    const rule = {
      id,
      pattern: urlFilter,
      type: ruleType,
      active: true,
      createdAt,
      ...(ruleType === "redirect" ? { redirectUrl: target } : {}),
    };
    return { patch: { customRules: [...rules, rule] }, result: { id } };
  },
};

export const setCustomRuleActive = {
  touches: RULE_PARTS,
  keys: ["customRules"],
  reduce({ customRules }, { id, active }) {
    if (typeof id !== "string" || !isBoolean(active)) return refuse("invalid args");
    const rules = rulesFrom(customRules);
    const target = rules.find((rule) => rule?.id === id);
    const { rule: usable, reason } = active && target ? checkCustomRule(target) : { rule: target };
    if (reason) return refuse(reason);
    return {
      patch: {
        customRules: rules.map((rule) => (rule === target ? { ...usable, active } : rule)),
      },
    };
  },
};

export const deleteCustomRule = {
  touches: RULE_PARTS,
  keys: ["customRules"],
  reduce({ customRules }, { id }) {
    if (typeof id !== "string") return refuse("invalid id");
    return { patch: { customRules: rulesFrom(customRules).filter((rule) => rule?.id !== id) } };
  },
};

export const addFilterList = {
  touches: LIST_PARTS,
  keys: ["filterListsConfig"],
  reduce({ filterListsConfig }, { id, createdAt, name, url }) {
    const listName = text(name);
    const address = text(url);
    if (listName.length === 0 || listName.length > MAX_NAME_LENGTH) return refuse("invalid name");
    if (!isValidHttpUrl(address) || !address.startsWith("https://")) {
      return refuse("URL must start with https://");
    }
    const lists = listsFrom(filterListsConfig);
    if (lists.length >= MAX_FILTER_LISTS) return refuse("Too many filter lists");
    if (lists.some((list) => list.url === address)) {
      return refuse("List with this URL already exists");
    }
    const list = {
      id,
      name: listName,
      url: address,
      active: true,
      builtIn: false,
      syncStatus: "never-synced",
      lastSynced: null,
      lastChecked: null,
      domainCount: 0,
      createdAt,
    };
    return { patch: { filterListsConfig: [...lists, list] }, result: { id } };
  },
};

export const setFilterListActive = {
  touches: LIST_PARTS,
  keys: ["filterListsConfig"],
  reduce({ filterListsConfig }, { id, active }) {
    if (typeof id !== "string" || !isBoolean(active)) return refuse("invalid args");
    const lists = listsFrom(filterListsConfig).map((list) =>
      list.id === id ? { ...list, active } : list,
    );
    return { patch: { filterListsConfig: lists } };
  },
};

export const removeFilterList = {
  touches: LIST_PARTS,
  keys: LIST_KEYS,
  reduce({ filterListsConfig, filterListCache }, { id }) {
    if (typeof id !== "string") return refuse("invalid id");
    const lists = listsFrom(filterListsConfig);
    const target = lists.find((list) => list.id === id);
    if (!target) return refuse("not found");
    if (target.builtIn) return refuse("cannot remove built-in list");
    const next = lists.filter((list) => list !== target);
    const { [id]: _removed, ...cache } = isPlainObject(filterListCache) ? filterListCache : {};
    return { patch: { filterListsConfig: next, filterListCache: cache } };
  },
};

export const recordListSync = { touches: LIST_PARTS, keys: LIST_KEYS, reduce: mergeListSync };

export function nextRevisions({ settingsRevision, partRevisions }, touches) {
  const revision = (Number.isFinite(settingsRevision) ? settingsRevision : 0) + 1;
  return {
    settingsRevision: revision,
    partRevisions: {
      ...(isPlainObject(partRevisions) ? partRevisions : {}),
      ...Object.fromEntries(touches.map((part) => [part, revision])),
    },
  };
}
