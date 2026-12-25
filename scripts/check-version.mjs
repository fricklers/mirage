#!/usr/bin/env bun
import { resolve } from "node:path";

import { git, reportAndExit, requireBase } from "./git.mjs";
import { RELEASE_FILES } from "./release-files.mjs";

const VERSION_RE = /^(\d+)\.(\d+)\.(\d+)$/;
const DOCUMENT_RE = /(?:\.md|\.txt|^LICENSE)$/;
const SHIPPED = new Set([
  "scripts/release-files.mjs",
  ...RELEASE_FILES.filter((file) => !DOCUMENT_RE.test(file)),
]);

export function isNewer(next, current) {
  const [a, b] = [next, current].map((version) => {
    const match = VERSION_RE.exec(version);
    if (!match) throw new Error(`"${version}" is not a version like 1.2.3`);
    return match.slice(1).map(Number);
  });
  const index = a.findIndex((part, i) => part !== b[i]);
  return index !== -1 && a[index] > b[index];
}

export function versionProblem({ changedFiles, baseVersion, version, packageVersion }) {
  if (version !== packageVersion) {
    return `manifest.json says ${version} but package.json says ${packageVersion}.`;
  }
  const shipped = changedFiles.filter((file) => SHIPPED.has(file));
  if (shipped.length === 0 || isNewer(version, baseVersion)) return null;
  return `These files ship in the extension and changed, but the version is still ${version} (main has ${baseVersion}):
${shipped.map((file) => `  ${file}`).join("\n")}
Add a line under [Unreleased] in CHANGELOG.md, then run: bun run release:bump -- patch (or minor, major)`;
}

export function checkVersion({ cwd, base = "origin/main" }) {
  requireBase(cwd, base);
  const readVersion = (ref, file) => JSON.parse(git(cwd, "show", `${ref}:${file}`)).version;
  return versionProblem({
    changedFiles: git(cwd, "diff", "--name-only", "--no-renames", `${base}...HEAD`).split("\n"),
    baseVersion: readVersion(base, "manifest.json"),
    version: readVersion("HEAD", "manifest.json"),
    packageVersion: readVersion("HEAD", "package.json"),
  });
}

if (import.meta.main) {
  reportAndExit(
    () => checkVersion({ cwd: resolve(import.meta.dir, "..") }),
    "Version check passed.",
  );
}
