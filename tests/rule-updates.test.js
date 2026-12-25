import { describe, expect, test } from "bun:test";

import { applyRules } from "../lib/rule-updates.js";

const rules = (count) => Array.from({ length: count }, (_, index) => ({ id: 5000 + index }));

function fakeChrome(badIds) {
  const bad = new Set(badIds);
  const state = { calls: 0, installed: "previous" };
  state.update = async ({ addRules }) => {
    state.calls++;
    const first = addRules.find(({ id }) => bad.has(id));
    if (first) throw new Error(`Rule with id ${first.id} has an odd key.`);
    state.installed = addRules;
  };
  return state;
}

describe("applyRules", () => {
  test("applies everything in one call when nothing is wrong", async () => {
    const chrome = fakeChrome([]);
    const outcome = await applyRules({
      rules: rules(5),
      removeRuleIds: [1],
      update: chrome.update,
    });
    expect(outcome.rejected).toEqual([]);
    expect(chrome.installed).toHaveLength(5);
    expect(chrome.calls).toBe(1);
  });

  test("leaves out only the rules Chrome names, with Chrome's reason", async () => {
    const chrome = fakeChrome([5001, 5003]);
    const outcome = await applyRules({ rules: rules(5), removeRuleIds: [], update: chrome.update });
    expect(outcome.applied.map(({ id }) => id)).toEqual([5000, 5002, 5004]);
    expect(outcome.rejected).toEqual([
      { id: 5001, reason: "it has an odd key." },
      { id: 5003, reason: "it has an odd key." },
    ]);
  });

  test("gives up single rules, then small groups, so the calls stay bounded", async () => {
    const all = rules(3000);
    const bad = all.filter((_, index) => index < 500).map(({ id }) => id);
    const chrome = fakeChrome(bad);
    const outcome = await applyRules({
      rules: all,
      removeRuleIds: [],
      update: chrome.update,
      singles: 10,
    });
    expect(chrome.calls).toBeLessThanOrEqual(17);
    expect(outcome.applied.length).toBeGreaterThanOrEqual(2400);
    expect(outcome.applied.length + outcome.rejected.length).toBe(3000);
  });

  test("never groups rules below the given id, and does not count them", async () => {
    const own = Array.from({ length: 30 }, (_, index) => ({ id: 2000 + index }));
    const chrome = fakeChrome([...own.slice(0, 20).map(({ id }) => id), 5001]);
    const outcome = await applyRules({
      rules: [...own, ...rules(5)],
      removeRuleIds: [],
      update: chrome.update,
      singles: 1,
      groupFrom: 5000,
    });
    expect(outcome.applied.map(({ id }) => id)).toEqual([
      ...own.slice(20).map(({ id }) => id),
      5000,
      5002,
      5003,
      5004,
    ]);
  });

  test("passes on a failure that is not about a rule, leaving the previous rules", async () => {
    const update = async () => {
      throw new Error("Internal error while updating dynamic rules.");
    };
    await expect(applyRules({ rules: rules(3), removeRuleIds: [], update })).rejects.toThrow(
      "Internal error",
    );
  });

  test("passes on a failure about a rule it did not send", async () => {
    const update = async () => {
      throw new Error("Rule with id 1 has an odd key.");
    };
    await expect(applyRules({ rules: rules(3), removeRuleIds: [], update })).rejects.toThrow();
  });
});
