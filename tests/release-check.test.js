import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { checkRelease } from "../scripts/check-release.mjs";
import { checkVersion } from "../scripts/check-version.mjs";
import { git } from "../scripts/git.mjs";

let repo;

const commit = async (version, files = {}) => {
  const json = JSON.stringify({ version });
  const all = { "manifest.json": json, "package.json": json, ...files };
  for (const [file, content] of Object.entries(all)) await Bun.write(join(repo, file), content);
  git(repo, "add", "-A");
  git(
    repo,
    "-c",
    "user.name=Test",
    "-c",
    "user.email=test@example.invalid",
    "-c",
    "commit.gpgsign=false",
    "commit",
    "--quiet",
    "--allow-empty",
    "--no-verify",
    "-m",
    version,
  );
};
const setMain = () => git(repo, "update-ref", "refs/remotes/origin/main", "HEAD");

beforeEach(async () => {
  repo = await mkdtemp(join(tmpdir(), "mirage-version-"));
  git(repo, "init", "--quiet");
  await commit("1.0.0");
});

afterEach(async () => {
  await rm(repo, { recursive: true, force: true });
});

describe("version check in a repository", () => {
  test("fails and says how to fix it when main is missing", () => {
    expect(() => checkVersion({ cwd: repo })).toThrow(
      /origin\/main is missing[^]*git fetch origin/,
    );
    expect(() => checkVersion({ cwd: repo })).toThrow("fetch-depth: 0");
  });

  test("fails when main and this commit share no history", async () => {
    setMain();
    git(repo, "checkout", "--quiet", "--orphan", "other");
    await commit("2.0.0");
    expect(() => checkVersion({ cwd: repo })).toThrow("git fetch --unshallow");
  });

  test("compares when main is there", async () => {
    setMain();
    await commit("1.0.0", { "background.js": "changed" });
    expect(checkVersion({ cwd: repo })).toContain("background.js");
    await commit("1.0.1");
    expect(checkVersion({ cwd: repo })).toBeNull();
  });
});

describe("release check", () => {
  test("accepts a commit on main whose tag matches", () => {
    setMain();
    expect(checkRelease({ cwd: repo, tag: "v1.0.0" })).toBeNull();
    expect(checkRelease({ cwd: repo })).toBeNull();
  });

  test("refuses a tag for another version", () => {
    setMain();
    expect(checkRelease({ cwd: repo, tag: "v1.0.1" })).toContain("v1.0.0");
  });

  test("refuses a commit that is not on main", async () => {
    setMain();
    await commit("1.0.1");
    expect(checkRelease({ cwd: repo, tag: "v1.0.1" })).toContain("not on origin/main");
  });

  test("fails when main is missing", () => {
    expect(() => checkRelease({ cwd: repo, tag: "v1.0.0" })).toThrow("origin/main is missing");
  });
});
