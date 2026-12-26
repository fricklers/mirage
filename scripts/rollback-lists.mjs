#!/usr/bin/env bun

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { MANAGED_FILTER_LISTS } from "../lib/managed-lists.js";
import { restoreLists } from "./publish-lists.mjs";

const ARTIFACT_NAME = "published-lists";
const GH_TIMEOUT_MS = 120000;

export function findPublished(artifacts, date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date))) {
    throw new Error(`"${date}" is not a date like 2026-12-26`);
  }
  const usable = artifacts.filter(
    ({ name, expired, created_at: createdAt, workflow_run: run }) =>
      name === ARTIFACT_NAME &&
      !expired &&
      createdAt.slice(0, 10) <= date &&
      run?.head_branch === "main" &&
      run.head_repository_id === run.repository_id,
  );
  const [latest] = usable.toSorted((a, b) => b.created_at.localeCompare(a.created_at));
  if (!latest) throw new Error(`no lists published on or before ${date} are stored`);
  return latest;
}

export async function rollbackLists({ lists, date, repository, outDir, gh }) {
  const output = await gh(
    "api",
    "--paginate",
    `repos/${repository}/actions/artifacts?name=${ARTIFACT_NAME}&per_page=100`,
    "--jq",
    ".artifacts[] | tojson",
  );
  const artifacts = output
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line));
  const { created_at: publishedAt, workflow_run: run } = findPublished(artifacts, date);
  const fromDir = await mkdtemp(join(tmpdir(), "mirage-published-"));
  try {
    await gh(
      "run",
      "download",
      String(run.id),
      "--repo",
      repository,
      "--name",
      ARTIFACT_NAME,
      "--dir",
      fromDir,
    );
    await restoreLists({ lists, fromDir, outDir });
  } finally {
    await rm(fromDir, { recursive: true });
  }
  return publishedAt;
}

if (import.meta.main) {
  const { GITHUB_REPOSITORY: repository, RESTORE_DATE: date } = Bun.env;
  const gh = async (...args) => {
    const { exitCode, stdout, stderr, exitedDueToTimeout } = Bun.spawnSync(["gh", ...args], {
      timeout: GH_TIMEOUT_MS,
    });
    if (exitCode === 0) return stdout.toString();
    const reason = exitedDueToTimeout ? "timed out" : stderr.toString().trim();
    throw new Error(`gh ${args[0]} failed: ${reason}`);
  };
  try {
    if (!repository || !date) throw new Error("GITHUB_REPOSITORY and RESTORE_DATE must be set");
    const outDir = resolve(import.meta.dir, "..", ".updates");
    const lists = MANAGED_FILTER_LISTS;
    const publishedAt = await rollbackLists({ lists, date, repository, outDir, gh });
    console.log(`✓ Restored the lists published at ${publishedAt}`);
  } catch (err) {
    console.error(`✖ ${err.message}`);
    process.exit(1);
  }
}
