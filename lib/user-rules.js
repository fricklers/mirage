import { FIRST_USER_RULE_ID, MAX_USER_RULE_ID } from "./dnr-limits.js";
import { FILTER_LIST_RESOURCE_TYPES } from "./filter-rules.js";
import { VALID_RULE_TYPES, isValidHttpUrl } from "./parser.js";
import { compatibilityDomains } from "./product-surfaces.js";
import { RULE_PRIORITY } from "./rule-priorities.js";
import { isValidSite } from "./site-policy.js";
import { normalizeUrlFilter } from "./url-filter.js";

const CUSTOM_PRIORITIES = Object.freeze({
  block: RULE_PRIORITY.customBlock,
  redirect: RULE_PRIORITY.customRedirect,
  allow: RULE_PRIORITY.customAllow,
});

const resourceTypes = () => [...FILTER_LIST_RESOURCE_TYPES];

export function checkCustomRule(rule) {
  if (!rule || typeof rule !== "object") return { reason: "This rule is damaged. Remove it." };
  const { urlFilter, reason } = normalizeUrlFilter(rule.pattern);
  if (reason) return { reason };
  if (!VALID_RULE_TYPES.has(rule.type)) {
    return { reason: "A rule must block, allow, or redirect. Remove it and add it again." };
  }
  if (rule.type === "redirect" && !isValidHttpUrl(rule.redirectUrl)) {
    return { reason: "The address to send to must start with http:// or https://." };
  }
  return { rule: { ...rule, pattern: urlFilter } };
}

export function findInvalidRules(customRules) {
  return customRules.flatMap((rule) => {
    const { reason } = checkCustomRule(rule);
    return reason ? [{ id: rule?.id, reason }] : [];
  });
}

export function buildUserRules({ allowlist, customRules, compatibilityGroupsOff }) {
  const sites = Array.isArray(allowlist) ? allowlist.filter(isValidSite) : [];
  const custom = Array.isArray(customRules) ? customRules : [];
  const rules = [];
  const owners = new Map();
  const add = (rule) => {
    const id = FIRST_USER_RULE_ID + rules.length;
    if (id > MAX_USER_RULE_ID) return null;
    rules.push({ id, ...rule });
    return id;
  };

  for (const domain of compatibilityDomains(compatibilityGroupsOff)) {
    add({
      priority: RULE_PRIORITY.compatibility,
      action: { type: "allow" },
      condition: { initiatorDomains: [domain], resourceTypes: resourceTypes() },
    });
  }
  for (const domain of sites) {
    add({
      priority: RULE_PRIORITY.sitePause,
      action: { type: "allowAllRequests" },
      condition: { requestDomains: [domain], resourceTypes: ["main_frame"] },
    });
    add({
      priority: RULE_PRIORITY.sitePause,
      action: { type: "allow" },
      condition: { initiatorDomains: [domain], resourceTypes: resourceTypes() },
    });
  }
  for (const stored of custom) {
    const { rule } = checkCustomRule(stored);
    if (!rule || rule.active !== true) continue;
    const action =
      rule.type === "redirect"
        ? { type: "redirect", redirect: { url: rule.redirectUrl } }
        : { type: rule.type };
    const id = add({
      priority: CUSTOM_PRIORITIES[rule.type],
      action,
      condition: { urlFilter: rule.pattern, resourceTypes: resourceTypes() },
    });
    if (id !== null) owners.set(id, rule.id);
  }
  return { rules, owners, invalid: findInvalidRules(custom) };
}
