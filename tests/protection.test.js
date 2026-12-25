import { describe, expect, test } from "bun:test";

import {
  PROTECTION_TRANSITIONS,
  assessProtection,
  couldNotCheck,
  planApplying,
  readProtection,
  wrongParts,
} from "../lib/protection.js";
import * as settings from "../lib/settings.js";

const applied = {
  staticRules: true,
  userRules: 120,
  listRules: 900,
  hidingRules: true,
  scripts: 6,
};
const assess = (change = {}) =>
  assessProtection({
    active: true,
    expected: applied,
    found: applied,
    failures: new Set(),
    invalidRules: 0,
    rejectedListRules: 0,
    missingLists: [],
    isFirstDownload: false,
    ...change,
  });

describe("protection states", () => {
  test("every result is reached through applying", () => {
    expect(PROTECTION_TRANSITIONS).toEqual({
      off: ["applying"],
      applying: ["off", "on", "degraded"],
      on: ["applying"],
      degraded: ["applying"],
    });
  });
});

describe("readProtection", () => {
  test.each([[undefined], [null], ["on"], [{ state: "fine" }], [{}]])(
    "treats %j as never applied",
    (stored) => {
      expect(readProtection(stored)).toMatchObject({ state: "applying", revision: null });
    },
  );

  test("a record that does not mention a part says it is missing", () => {
    expect(readProtection({ state: "on", applied: { userRules: 3 } }).applied).toEqual({
      staticRules: false,
      userRules: 3,
      listRules: 0,
      hidingRules: false,
      scripts: 0,
    });
  });

  test("keeps a complete record and repairs a partial one", () => {
    const record = readProtection({ state: "degraded", revision: 4, problems: "broken" });
    expect(record).toMatchObject({
      state: "degraded",
      revision: 4,
      problems: [],
      invalidRules: [],
    });
  });
});

describe("planApplying", () => {
  const revisions = { staticRules: 2, userRules: 3, listRules: 2, hidingRules: 2, scripts: 4 };
  const record = readProtection({ state: "on", revision: 4, revisions, applied });
  const everything = {
    parts: ["staticRules", "userRules", "listRules", "hidingRules", "scripts"],
    readAllRules: true,
  };
  const plan = (change = {}) =>
    planApplying({ record, revision: 4, partRevisions: revisions, force: false, ...change });
  const after = ({ touches }) => {
    const { settingsRevision, partRevisions } = settings.nextRevisions(
      { settingsRevision: 4, partRevisions: revisions },
      touches,
    );
    return plan({ revision: settingsRevision, partRevisions });
  };

  test("does nothing when Chrome already has the settings", () => {
    expect(plan()).toBeNull();
  });

  test.each([
    ["allowCookies", ["scripts"]],
    ["blockCookies", ["scripts"]],
    ["pauseSite", ["userRules", "scripts"]],
    ["resumeSite", ["userRules", "scripts"]],
    ["addCustomRule", ["userRules"]],
    ["setCustomRuleActive", ["userRules"]],
    ["deleteCustomRule", ["userRules"]],
    ["setActive", ["staticRules", "userRules", "listRules", "scripts"]],
    ["addFilterList", ["listRules", "hidingRules"]],
    ["setFilterListActive", ["listRules", "hidingRules"]],
    ["removeFilterList", ["listRules", "hidingRules"]],
  ])("%s touches only %p and reads no installed rules", (name, parts) => {
    expect(after(settings[name])).toEqual({ parts, readAllRules: false });
  });

  test("applies everything when forced, interrupted, or never applied", () => {
    expect(plan({ force: true })).toEqual(everything);
    expect(plan({ record: { ...record, state: "applying" } })).toEqual(everything);
    expect(plan({ record: readProtection(undefined) })).toEqual(everything);
    const missing = { record: readProtection(undefined), revision: 0, partRevisions: undefined };
    expect(plan(missing)).toEqual(everything);
  });

  test("applies everything when no part explains why the settings are newer", () => {
    expect(plan({ revision: 5 })).toEqual(everything);
  });

  test("two changes at once are planned together", () => {
    const partRevisions = { ...revisions, userRules: 5, scripts: 6 };
    expect(plan({ revision: 6, partRevisions })).toEqual({
      parts: ["userRules", "scripts"],
      readAllRules: false,
    });
  });

  test("a part that failed is taken along by the next change", () => {
    const failed = { ...record, revisions: { ...revisions, userRules: null } };
    const partRevisions = { ...revisions, scripts: 5 };
    expect(plan({ record: failed, revision: 5, partRevisions })).toEqual({
      parts: ["userRules", "scripts"],
      readAllRules: false,
    });
  });
});

describe("couldNotCheck", () => {
  test.each(["off", "applying", "on", "degraded"])("is reached from %s", (state) => {
    const next = couldNotCheck(readProtection({ state, revision: 4 }), 9);
    expect(next).toMatchObject({ state: "degraded", revision: null, canRetry: true, checkedAt: 9 });
    expect(next.problems).toHaveLength(1);
  });
});

describe("wrongParts", () => {
  test("names what failed and what differs", () => {
    const found = { ...applied, scripts: 2 };
    const failures = new Set(["userRules"]);
    expect(wrongParts({ expected: applied, found, failures })).toEqual(["userRules", "scripts"]);
    expect(wrongParts({ expected: applied, found: applied, failures: new Set() })).toEqual([]);
  });

  test("names missing hiding rules", () => {
    const found = { ...applied, hidingRules: false };
    expect(wrongParts({ expected: applied, found, failures: new Set() })).toEqual(["hidingRules"]);
  });
});

describe("assessProtection", () => {
  test("is on when Chrome has everything, off when it has nothing", () => {
    expect(assess()).toEqual({ state: "on", problems: [] });
    const nothing = { ...applied, staticRules: false, userRules: 0, listRules: 0, scripts: 0 };
    expect(assess({ active: false, expected: nothing, found: nothing })).toEqual({
      state: "off",
      problems: [],
    });
    expect(assess({ active: false, expected: nothing, found: applied })).toMatchObject({
      state: "degraded",
      problems: [expect.stringContaining("not turn off completely")],
    });
  });

  test.each([
    ["staticRules", false, "built-in blocking rules"],
    ["userRules", 0, "Your paused sites"],
    ["listRules", 0, "could not be turned on"],
    ["listRules", 400, "previous version is still in use"],
    ["hidingRules", false, "What the blocklists hide"],
    ["scripts", 2, "cookie banners"],
  ])("names %s when Chrome reports %p", (part, value, text) => {
    const { state, problems } = assess({ found: { ...applied, [part]: value } });
    expect(state).toBe("degraded");
    expect(problems).toEqual([expect.stringContaining(text)]);
  });

  test("names a failed update even when the counts agree", () => {
    const { state, problems } = assess({ failures: new Set(["userRules"]) });
    expect(state).toBe("degraded");
    expect(problems).toHaveLength(1);
  });

  test("names the lists it has no copy of", () => {
    expect(assess({ missingLists: ["EasyList", "EasyPrivacy"] })).toEqual({
      state: "degraded",
      problems: [
        "Mirage has no usable copy of EasyList and EasyPrivacy, so it blocks less than it should.",
      ],
    });
  });

  test("waits for the first download, unless something else is wrong", () => {
    expect(assess({ isFirstDownload: true })).toEqual({ state: "applying", problems: [] });
    expect(assess({ isFirstDownload: true, invalidRules: 1 }).state).toBe("degraded");
  });

  test("counts rules that cannot be used", () => {
    expect(assess({ invalidRules: 1, rejectedListRules: 3 }).problems).toEqual([
      "One of your own rules cannot be used.",
      "3 blocklist rules could not be used.",
    ]);
  });
});
