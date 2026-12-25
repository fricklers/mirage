import {
  DOMAINS_PER_FILTER_RULE,
  FIRST_FILTER_RULE_ID,
  MAX_FILTER_DOMAINS,
  MAX_FILTER_RULES,
} from "./dnr-limits.js";
import { compileNetworkFilter } from "./network-filters.js";
import { mergeFilterListDomains } from "./parser.js";
import { RULE_PRIORITY } from "./rule-priorities.js";

export const FILTER_LIST_RESOURCE_TYPES = Object.freeze([
  "sub_frame",
  "script",
  "image",
  "xmlhttprequest",
  "ping",
  "stylesheet",
  "font",
  "media",
  "websocket",
  "other",
]);

function filterListRulesFromDomains(domains) {
  const rules = [];
  for (let start = 0; start < domains.length; start += DOMAINS_PER_FILTER_RULE) {
    rules.push({
      id: FIRST_FILTER_RULE_ID + rules.length,
      priority: RULE_PRIORITY.listBlock,
      action: { type: "block" },
      condition: {
        requestDomains: domains.slice(start, start + DOMAINS_PER_FILTER_RULE),
        domainType: "thirdParty",
        resourceTypes: [...FILTER_LIST_RESOURCE_TYPES],
      },
    });
  }
  return rules;
}

export function buildManagedFilterRules(entries, maxRules = MAX_FILTER_RULES) {
  const domains = mergeFilterListDomains(entries, MAX_FILTER_DOMAINS);
  const domainRules = filterListRulesFromDomains(domains).slice(0, maxRules);
  const filters = new Set(
    entries.flatMap((entry) => (Array.isArray(entry?.network) ? entry.network : [])),
  );

  const allow = [];
  const block = [];
  for (const filter of filters) {
    const rule = compileNetworkFilter(filter);
    if (!rule) continue;
    (rule.action.type === "allow" ? allow : block).push(rule);
  }

  const compiled = [...allow, ...block];
  const networkRules = compiled
    .slice(0, maxRules - domainRules.length)
    .map((rule, idx) => ({ id: FIRST_FILTER_RULE_ID + domainRules.length + idx, ...rule }));

  return {
    domainRules,
    networkRules,
    droppedNetworkRules: compiled.length - networkRules.length,
  };
}
