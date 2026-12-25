#!/usr/bin/env bun
import { resolve } from "node:path";

import { git, reportAndExit, requireBase } from "./git.mjs";

function detailsById(lockfile) {
  const packages = Object.values(Bun.JSONC.parse(lockfile).packages);
  return new Map(packages.map(([id, _registry, details]) => [id, details]));
}

export function lockfileProblem({ base, current }) {
  const before = detailsById(base);
  const damaged = [...detailsById(current)].filter(([id, details]) =>
    Object.keys(before.get(id) ?? {}).some((key) => !(key in details)),
  );
  if (damaged.length === 0) return null;
  return `bun.lock lost details of ${damaged.length} packages whose version did not change, such as ${damaged[0][0]}.
An older Bun wrote it; Dependabot does this. Rebuild it with the Bun version in package.json:
git checkout origin/main -- bun.lock && bun install`;
}

export function checkLockfile({ cwd, base = "origin/main" }) {
  requireBase(cwd, base);
  return lockfileProblem({
    base: git(cwd, "show", `${base}:bun.lock`),
    current: git(cwd, "show", "HEAD:bun.lock"),
  });
}

if (import.meta.main) {
  reportAndExit(
    () => checkLockfile({ cwd: resolve(import.meta.dir, "..") }),
    "Lockfile check passed.",
  );
}
