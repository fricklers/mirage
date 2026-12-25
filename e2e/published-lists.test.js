import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { join, resolve } from "node:path";

import { FIRST_FILTER_RULE_ID } from "../lib/dnr-limits.js";
import { buildManagedFilterRules } from "../lib/filter-rules.js";
import { parseFilterList } from "../lib/list-updates.js";
import { MANAGED_FILTER_LISTS } from "../lib/managed-lists.js";
import { startHarness, waitFor } from "./harness.js";

setDefaultTimeout(120000);

const listsDir = resolve(import.meta.dir, "..", Bun.env.LISTS_DIR ?? "tests/fixtures");
const lists = new Map();
let mirage;

beforeAll(async () => {
  for (const { id } of MANAGED_FILTER_LISTS) {
    lists.set(`/${id}.txt`, await Bun.file(join(listsDir, `${id}.txt`)).text());
  }
  mirage = await startHarness({ lists, pages: {}, waitForLists: false });
});

afterAll(async () => {
  await mirage?.stop();
});

test("Chrome accepts every rule compiled from the lists", async () => {
  const { domainRules, networkRules, droppedNetworkRules } = buildManagedFilterRules(
    [...lists.values()].map(parseFilterList),
  );
  const { protection } = await waitFor(
    async () => {
      const { lists } = await mirage.send({ type: "GET_FILTER_LISTS" });
      const isChecked = lists.length > 0 && lists.every((list) => list.lastChecked);
      const overview = await mirage.overview();
      return isChecked && overview.protection.state !== "applying" && overview;
    },
    "the lists to be applied",
    60000,
  );
  const { rules } = await mirage.installed();

  expect(protection).toMatchObject({ state: "on", problems: [] });
  expect(droppedNetworkRules).toBe(0);
  expect(rules.filter(({ id }) => id >= FIRST_FILTER_RULE_ID)).toHaveLength(
    domainRules.length + networkRules.length,
  );
});
