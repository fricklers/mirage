import { isPlainObject } from "./filter-list-state.js";
import { createStateMachine } from "./state-machine.js";

export const PROTECTION_TRANSITIONS = Object.freeze({
  off: ["applying"],
  applying: ["off", "on", "degraded"],
  on: ["applying"],
  degraded: ["applying"],
});

export const PARTS = Object.freeze([
  "staticRules",
  "userRules",
  "listRules",
  "hidingRules",
  "scripts",
]);

const NOTHING_APPLIED = Object.freeze({
  staticRules: false,
  userRules: 0,
  listRules: 0,
  hidingRules: false,
  scripts: 0,
});

const NEVER_APPLIED = Object.freeze({
  state: "applying",
  revision: null,
  revisions: {},
  problems: [],
  canRetry: true,
  invalidRules: [],
  unusableRules: 0,
  rejectedListRules: 0,
  missingLists: [],
  applied: NOTHING_APPLIED,
  checkedAt: null,
});

const list = (value) => (Array.isArray(value) ? value : []);
const count = (value) => (Number.isFinite(value) ? value : 0);

export function readProtection(stored) {
  if (!isPlainObject(stored) || !Object.hasOwn(PROTECTION_TRANSITIONS, stored.state)) {
    return { ...NEVER_APPLIED };
  }
  return {
    ...NEVER_APPLIED,
    ...stored,
    revisions: isPlainObject(stored.revisions) ? stored.revisions : {},
    problems: list(stored.problems),
    invalidRules: list(stored.invalidRules),
    rejectedListRules: count(stored.rejectedListRules),
    missingLists: list(stored.missingLists),
    applied: { ...NOTHING_APPLIED, ...(isPlainObject(stored.applied) ? stored.applied : {}) },
  };
}

export function beginApplying(record) {
  const machine = createStateMachine({
    name: "protection",
    initial: record.state,
    transitions: PROTECTION_TRANSITIONS,
  });
  if (!machine.is("applying")) machine.moveTo("applying");
  return machine;
}

export function couldNotCheck(record, checkedAt) {
  const machine = beginApplying(record);
  machine.moveTo("degraded");
  return {
    ...record,
    state: machine.state,
    revision: null,
    revisions: {},
    problems: ["Mirage could not check what is protected."],
    canRetry: true,
    checkedAt,
  };
}

export function planApplying({ record, revision, partRevisions, force }) {
  const everything = { parts: [...PARTS], readAllRules: true };
  if (force || record.state === "applying" || record.revision === null) return everything;
  if (record.revision === revision) return null;

  const changed = isPlainObject(partRevisions) ? partRevisions : {};
  const isExplained = Object.values(changed).includes(revision);
  const parts = PARTS.filter((part) => record.revisions[part] !== (changed[part] ?? 0));
  if (!isExplained) return everything;
  return { parts, readAllRules: false };
}

function describeCount(number, one, many) {
  if (number === 0) return [];
  return [number === 1 ? `One ${one}` : `${number} ${many}`];
}

function describeMissing(names) {
  if (names.length === 0) return [];
  const missing = new Intl.ListFormat("en").format(names);
  return [`Mirage has no usable copy of ${missing}, so it blocks less than it should.`];
}

export function wrongParts({ expected, found, failures }) {
  return PARTS.filter((part) => failures.has(part) || expected[part] !== found[part]);
}

export function assessProtection({
  active,
  expected,
  found,
  failures,
  invalidRules,
  rejectedListRules,
  missingLists,
  isFirstDownload,
}) {
  const wrong = wrongParts({ expected, found, failures });
  if (!active) {
    return wrong.length > 0
      ? {
          state: "degraded",
          problems: ["Mirage could not turn off completely. Some things may still be blocked."],
        }
      : { state: "off", problems: [] };
  }

  const messages = {
    staticRules: "The built-in blocking rules could not be turned on.",
    userRules: "Your paused sites and own rules could not be updated.",
    listRules:
      found.listRules > 0
        ? "The blocklists could not be updated. The previous version is still in use."
        : "The blocklists could not be turned on.",
    hidingRules: "What the blocklists hide could not be updated.",
    scripts: "Hiding ads and declining cookie banners may not work.",
  };
  const problems = [
    ...wrong.map((part) => messages[part]),
    ...describeCount(
      invalidRules,
      "of your own rules cannot be used.",
      "of your own rules cannot be used.",
    ),
    ...describeCount(
      rejectedListRules,
      "blocklist rule could not be used.",
      "blocklist rules could not be used.",
    ),
    ...describeMissing(missingLists),
  ];
  if (problems.length > 0) return { state: "degraded", problems };
  return { state: isFirstDownload ? "applying" : "on", problems };
}
