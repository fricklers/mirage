import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { findPublished, rollbackLists } from "../scripts/rollback-lists.mjs";

const artifact = (day, runId, { run = {}, ...rest } = {}) => ({
  name: "published-lists",
  expired: false,
  created_at: `${day}T04:20:00Z`,
  workflow_run: {
    id: runId,
    head_branch: "main",
    repository_id: 1,
    head_repository_id: 1,
    ...run,
  },
  ...rest,
});
const stored = [artifact("2026-12-24", 24), artifact("2026-12-26", 26), artifact("2026-12-25", 25)];

describe("findPublished", () => {
  test.each([
    ["2026-12-25", 25],
    ["2026-12-31", 26],
  ])("on %s finds the last lists published by then", (date, runId) => {
    expect(findPublished(stored, date).workflow_run.id).toBe(runId);
  });

  test("ignores expired copies and copies from forks or other branches", () => {
    const wrong = [
      artifact("2026-12-25", 1, { expired: true }),
      artifact("2026-12-25", 2, { run: { head_repository_id: 2 } }),
      artifact("2026-12-25", 3, { run: { head_branch: "other" } }),
      artifact("2026-12-25", 4, { name: "release" }),
      artifact("2026-12-25", 5, { workflow_run: null }),
    ];
    expect(findPublished([...wrong, stored[0]], "2026-12-25").workflow_run.id).toBe(24);
  });

  test("stops without a copy or a real date", () => {
    expect(() => findPublished(stored, "2026-12-23")).toThrow("no lists published");
    expect(() => findPublished(stored, "yesterday")).toThrow("not a date");
    expect(() => findPublished(stored, "2026-13-01")).toThrow("not a date");
  });
});

describe("rollbackLists", () => {
  let folder;
  beforeEach(async () => {
    folder = await mkdtemp(join(tmpdir(), "mirage-rollback-"));
  });
  afterEach(() => rm(folder, { recursive: true }));

  test("downloads the lists of the chosen day and prepares them", async () => {
    const outDir = join(folder, "out");
    const gh = async (...args) => {
      if (args[0] === "api") return `${stored.map((item) => JSON.stringify(item)).join("\n")}\n`;
      expect(args.slice(0, 3)).toEqual(["run", "download", "25"]);
      await Bun.write(
        join(args[args.indexOf("--dir") + 1], "one.txt"),
        "! Title\n||ads.example^\n",
      );
      return "";
    };
    const lists = [{ id: "one", minimum: { domains: 1, network: 0, cosmetic: 0 } }];
    const options = { lists, date: "2026-12-25", repository: "a/b", outDir, gh };
    expect(await rollbackLists(options)).toBe("2026-12-25T04:20:00Z");
    expect(await Bun.file(join(outDir, "public/one.txt")).text()).toContain("||ads.example^");
  });

  test("passes on a failed GitHub call", async () => {
    const gh = async () => {
      throw new Error("gh api failed: HTTP 500");
    };
    await expect(
      rollbackLists({ lists: [], date: "2026-12-25", repository: "a/b", outDir: folder, gh }),
    ).rejects.toThrow("HTTP 500");
  });
});
