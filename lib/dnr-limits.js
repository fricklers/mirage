// Chrome 121 introduced a separate 30,000-rule quota for safe dynamic rules.
// Mirage reserves space for product-surface safeguards, site allowlisting, and
// user rules so managed filter updates can never crowd out user configuration.

export const MINIMUM_CHROME_VERSION = 123;
export const MAX_TOTAL_DYNAMIC_RULES = 30000;
export const MAX_CUSTOM_RULES = 500;
export const MAX_EXCLUDE_DOMAINS = 100;
export const RESERVED_NON_FILTER_DYNAMIC_RULES = 1000;
export const MAX_FILTER_RULES = MAX_TOTAL_DYNAMIC_RULES - RESERVED_NON_FILTER_DYNAMIC_RULES;
export const DOMAINS_PER_FILTER_RULE = 1000;
export const MAX_FILTER_DOMAINS = 200000;
export const MAX_DOMAINS_PER_LIST = 100000;
export const MAX_NETWORK_FILTERS_PER_LIST = 20000;
export const MAX_COSMETIC_FILTERS_PER_LIST = 50000;

// User-originated rules start at 2000; managed filter-list rule IDs start at
// 5000. IDs are separate from Chrome's rule-count quota.
export const FIRST_USER_RULE_ID = 2000;
export const MAX_USER_RULE_ID = 4999;
export const FIRST_FILTER_RULE_ID = 5000;
