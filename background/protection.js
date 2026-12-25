import { buildContentScripts } from "../lib/content-scripts.js";
import { buildCosmeticIndex } from "../lib/cosmetic-filters.js";
import {
  FIRST_FILTER_RULE_ID,
  FIRST_USER_RULE_ID,
  MAX_TOTAL_DYNAMIC_RULES,
  MAX_USER_RULE_ID,
} from "../lib/dnr-limits.js";
import {
  activeEntries,
  listsFrom,
  listsWithoutCopy,
  normalizeFilterListCache,
} from "../lib/filter-list-state.js";
import { buildManagedFilterRules } from "../lib/filter-rules.js";
import {
  PARTS,
  assessProtection,
  beginApplying,
  couldNotCheck,
  planApplying,
  readProtection,
  wrongParts,
} from "../lib/protection.js";
import { createQueue } from "../lib/queue.js";
import { applyRules } from "../lib/rule-updates.js";
import { buildUserRules } from "../lib/user-rules.js";
import { showBadge } from "./badge.js";
import { syncContentScripts } from "./content-scripts.js";
import { LOG_TAG, logErr } from "./log.js";

const STATIC_RULESET_ID = "mirage_static";
const MAX_SINGLE_LIST_REJECTIONS = 20;
const SETTING_KEYS = [
  "active",
  "allowlist",
  "cookieAllowlist",
  "compatibilityGroupsOff",
  "customRules",
  "settingsRevision",
  "partRevisions",
  "protection",
];

const NO_LISTS = Object.freeze({ listRules: [], missingLists: [], isFirstDownload: false });

const isUserRule = (id) => id >= FIRST_USER_RULE_ID && id <= MAX_USER_RULE_ID;
const ALL_RULE_IDS = Array.from(
  { length: FIRST_FILTER_RULE_ID + MAX_TOTAL_DYNAMIC_RULES },
  (_, offset) => offset + 1,
);
const USER_RULE_IDS = ALL_RULE_IDS.filter(isUserRule);
const LIST_RULE_IDS = ALL_RULE_IDS.filter((id) => !isUserRule(id));
const update = (change) => chrome.declarativeNetRequest.updateDynamicRules(change);

const enqueue = createQueue();

export function applyProtection({ force = false } = {}) {
  return enqueue(() => settle(() => applyStored(force)));
}

export function verifyProtection() {
  return enqueue(() => settle(applyUnlessIntact));
}

async function settle(bringToSettings) {
  try {
    return await bringToSettings();
  } catch (err) {
    logErr("protection", err);
    const { protection } = await chrome.storage.local.get("protection");
    const failed = couldNotCheck(readProtection(protection), Date.now());
    await save(failed);
    await showBadge(failed.state);
    return failed;
  }
}

async function applyUnlessIntact() {
  const settings = await chrome.storage.local.get(SETTING_KEYS);
  const record = readProtection(settings.protection);
  const found = await readInstalled(null);
  const isIntact = PARTS.every((part) => found[part] === record.applied[part]);
  if (!isIntact || planFor(settings, record, false)) return applyStored(true);
  await showBadge(record.state);
  return record;
}

const planFor = ({ settingsRevision: revision = 0, partRevisions }, record, force) =>
  planApplying({ record, revision, partRevisions, force });

async function applyStored(force) {
  const settings = await chrome.storage.local.get(SETTING_KEYS);
  const record = readProtection(settings.protection);
  const { settingsRevision: revision = 0, partRevisions } = settings;
  const plan = planFor(settings, record, force);
  if (!plan) return record;

  const active = settings.active !== false;
  const machine = beginApplying(record);
  await save({ ...record, state: machine.state });

  const failures = new Set();
  const attempt = async (part, action) => {
    try {
      return await action();
    } catch (err) {
      failures.add(part);
      logErr(`protection: ${part}`, err);
      return null;
    }
  };

  if (plan.parts.includes("staticRules"))
    await attempt("staticRules", () => setStaticRules(active));
  if (plan.parts.includes("scripts")) await attempt("scripts", () => syncContentScripts(settings));
  const needsLists =
    plan.parts.includes("hidingRules") || (active && plan.parts.includes("listRules"));
  const lists = needsLists ? await readLists() : null;
  if (plan.parts.includes("hidingRules"))
    await attempt("hidingRules", () => storeHidingRules(lists));
  const outcome = await applyRuleParts({
    parts: plan.parts,
    settings: active ? settings : null,
    lists,
    record,
    attempt,
  });

  const found = await readInstalled(
    plan.readAllRules || outcome.hasFailedCall ? null : outcome.counts,
  );
  const expected = {
    staticRules: active,
    userRules: failures.has("userRules") ? found.userRules : outcome.counts.userRules,
    listRules: failures.has("listRules") ? found.listRules : outcome.counts.listRules,
    hidingRules: true,
    scripts: buildContentScripts(settings).length,
  };
  const wrong = wrongParts({ expected, found, failures });
  if (!plan.readAllRules && wrong.some((part) => !plan.parts.includes(part))) {
    console.warn(`${LOG_TAG} Chrome lost ${wrong.join(", ")}; applying everything again.`);
    return applyStored(true);
  }
  const unusableRules = active ? countActive(settings.customRules, outcome.invalidRules) : 0;
  const { state, problems } = assessProtection({
    active,
    expected,
    found,
    failures,
    invalidRules: unusableRules,
    rejectedListRules: outcome.rejectedListRules,
    missingLists: outcome.missingLists,
    isFirstDownload: outcome.isFirstDownload,
  });

  if (state !== machine.state) machine.moveTo(state);
  const revisionOf = (part) =>
    plan.parts.includes(part) ? (partRevisions?.[part] ?? 0) : record.revisions[part];
  const next = {
    state: machine.state,
    revision,
    revisions: Object.fromEntries(
      PARTS.map((part) => [part, wrong.includes(part) ? null : revisionOf(part)]),
    ),
    problems,
    canRetry: wrong.length > 0 || outcome.missingLists.length > 0,
    invalidRules: outcome.invalidRules,
    unusableRules,
    rejectedListRules: outcome.rejectedListRules,
    missingLists: outcome.missingLists,
    applied: found,
    checkedAt: Date.now(),
  };
  await save(next);
  await showBadge(next.state);
  return next;
}

const rulesFrom = (customRules) => (Array.isArray(customRules) ? customRules : []);
const save = (protection) => chrome.storage.local.set({ protection });

function countActive(customRules, invalidRules) {
  const invalidIds = new Set(invalidRules.map(({ id }) => id));
  return rulesFrom(customRules).filter((rule) => rule?.active === true && invalidIds.has(rule.id))
    .length;
}

async function countInstalledRules() {
  const rules = await chrome.declarativeNetRequest.getDynamicRules();
  const userRules = rules.filter(({ id }) => isUserRule(id)).length;
  return { userRules, listRules: rules.length - userRules };
}

async function readInstalled(knownCounts) {
  const [counts, rulesets, indexBytes, scripts] = await Promise.all([
    knownCounts ?? countInstalledRules(),
    chrome.declarativeNetRequest.getEnabledRulesets(),
    chrome.storage.local.getBytesInUse("cosmeticIndex"),
    chrome.scripting.getRegisteredContentScripts(),
  ]);
  return {
    ...counts,
    staticRules: rulesets.includes(STATIC_RULESET_ID),
    hidingRules: indexBytes > 0,
    scripts: scripts.length,
  };
}

async function setStaticRules(active) {
  const enabled = await chrome.declarativeNetRequest.getEnabledRulesets();
  if (enabled.includes(STATIC_RULESET_ID) === active) return;
  await chrome.declarativeNetRequest.updateEnabledRulesets(
    active ? { enableRulesetIds: [STATIC_RULESET_ID] } : { disableRulesetIds: [STATIC_RULESET_ID] },
  );
}

async function applyRuleParts({ parts, settings, lists, record, attempt }) {
  const outcome = {
    counts: { userRules: record.applied.userRules, listRules: record.applied.listRules },
    invalidRules: record.invalidRules,
    rejectedListRules: record.rejectedListRules,
    missingLists: record.missingLists,
    isFirstDownload: false,
    hasFailedCall: false,
  };
  const withUser = parts.includes("userRules");
  const withLists = parts.includes("listRules");
  if (!withUser && !withLists) return outcome;

  const user =
    settings && withUser ? buildUserRules(settings) : { rules: [], owners: new Map(), invalid: [] };
  const { listRules, ...missing } = settings && withLists ? buildListRules(lists) : NO_LISTS;
  if (withLists) Object.assign(outcome, missing);
  if (withUser) outcome.invalidRules = user.invalid;
  const send = async (rules, removeRuleIds) => {
    try {
      return await applyRules({
        rules,
        removeRuleIds,
        update,
        singles: MAX_SINGLE_LIST_REJECTIONS,
        groupFrom: FIRST_FILTER_RULE_ID,
      });
    } catch (err) {
      outcome.hasFailedCall = true;
      throw err;
    }
  };
  const takeUser = ({ applied, rejected }) => {
    outcome.counts.userRules = applied.filter(({ id }) => isUserRule(id)).length;
    const refused = rejected.filter(({ id }) => isUserRule(id));
    outcome.invalidRules = [
      ...user.invalid,
      ...refused
        .filter(({ id }) => user.owners.has(id))
        .map(({ id, reason }) => ({
          id: user.owners.get(id),
          reason: `Chrome refused this rule: ${reason}`,
        })),
    ];
    const own = refused.find(({ id }) => !user.owners.has(id));
    if (own) throw new Error(`Chrome refused Mirage's own rule ${own.id}: ${own.reason}`);
  };
  const takeLists = ({ applied, rejected }) => {
    const refused = rejected.filter(({ id }) => !isUserRule(id));
    outcome.counts.listRules = applied.filter(({ id }) => !isUserRule(id)).length;
    outcome.rejectedListRules = refused.length;
    if (refused.length > 0) {
      console.warn(`${LOG_TAG} Chrome refused ${refused.length} list rule(s):`, refused[0]);
    }
  };

  if (withUser && withLists) {
    let both = null;
    try {
      both = await send([...user.rules, ...listRules], ALL_RULE_IDS);
    } catch (err) {
      logErr("protection: all rules at once, trying each range", err);
    }
    if (both) {
      await attempt("userRules", () => takeUser(both));
      takeLists(both);
      return outcome;
    }
  }
  if (withUser) {
    await attempt("userRules", async () => takeUser(await send(user.rules, USER_RULE_IDS)));
  }
  if (withLists) {
    await attempt("listRules", async () => takeLists(await send(listRules, LIST_RULE_IDS)));
  }
  return outcome;
}

async function readLists() {
  const stored = await chrome.storage.local.get(["filterListsConfig", "filterListCache"]);
  const lists = listsFrom(stored.filterListsConfig);
  const cache = normalizeFilterListCache(stored.filterListCache, lists);
  return { entries: activeEntries(lists, cache), missing: listsWithoutCopy(lists, cache) };
}

function storeHidingRules({ entries }) {
  const cosmeticIndex = buildCosmeticIndex(entries.flatMap(({ cosmetic = [] }) => cosmetic));
  return chrome.storage.local.set({ cosmeticIndex });
}

function buildListRules({ entries, missing }) {
  const managed = buildManagedFilterRules(entries);
  if (managed.droppedNetworkRules > 0) {
    console.warn(
      `${LOG_TAG} Rule budget reached: dropped ${managed.droppedNetworkRules} scoped rule(s).`,
    );
  }
  return {
    listRules: [...managed.domainRules, ...managed.networkRules],
    ...missing,
  };
}
