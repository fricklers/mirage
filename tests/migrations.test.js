import { describe, expect, test } from "bun:test";

import { MANAGED_FILTER_LISTS } from "../lib/managed-lists.js";
import { installDefaults, migration } from "../lib/migrations.js";

const defaults = installDefaults.reduce().patch;
const migrate = (change) => migration.reduce({ ...defaults, ...change });

describe("migration", () => {
  test("changes nothing in current settings", () => {
    expect(migrate({})).toEqual({ remove: [] });
  });

  test("retires a disabled built-in once and preserves custom lists and other choices", () => {
    const retired = { id: "peter-lowe", builtIn: true, active: false, url: "https://a.test/" };
    const mine = { ...retired, id: "custom-1", builtIn: false, active: true };
    const [ads, privacy] = defaults.filterListsConfig;
    const kept = [ads, { ...privacy, active: false }, mine];
    const cache = { "custom-1": { blocked: ["mine.test"] }, easylist: { blocked: ["ads.test"] } };
    const { patch } = migrate({
      filterListsConfig: [...kept, retired],
      filterListCache: { ...cache, [retired.id]: { blocked: ["old.test"] } },
    });
    expect(patch).toEqual({ filterListsConfig: kept, filterListCache: cache });
    expect(migrate(patch)).toEqual({ remove: [] });
  });

  test("clears an orphaned copy of the retired list", () => {
    expect(migrate({ filterListCache: { "peter-lowe": {} } }).patch).toEqual({
      filterListCache: {},
    });
  });

  test("renames whitelist, unless the user already has an allowlist", () => {
    const { allowlist: _none, ...older } = defaults;
    expect(migration.reduce({ ...older, whitelist: ["a.test"] })).toEqual({
      patch: { allowlist: ["a.test"] },
      remove: ["whitelist"],
    });
    expect(migrate({ whitelist: ["a.test"] })).toEqual({ remove: ["whitelist"] });
  });

  test("removes keys nothing uses", () => {
    expect(migrate({ blockedCount: 3, filterListsLastSync: 1 }).remove).toEqual([
      "blockedCount",
      "filterListsLastSync",
    ]);
  });

  test("resets a setting with the wrong shape", () => {
    expect(migrate({ customRules: "broken" }).patch).toEqual({ customRules: [] });
  });

  test("brings built-in lists up to date and keeps what the user chose", () => {
    const [first] = defaults.filterListsConfig;
    const mine = { id: "mine", url: "https://a.test/", builtIn: false };
    const older = { ...first, url: "https://older.test/", active: false, syncStatus: "ok" };
    const lists = migrate({ filterListsConfig: [older, mine] }).patch.filterListsConfig;
    expect(lists[0]).toEqual({ ...older, url: first.url });
    expect(lists[1]).toEqual(mine);
    expect(lists.map(({ id }) => id).sort()).toEqual(
      [...MANAGED_FILTER_LISTS.map(({ id }) => id), "mine"].sort(),
    );
  });
});
