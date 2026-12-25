#!/usr/bin/env bun
// Intentionally bumps release metadata from an explicit semver target.

import { resolve } from "node:path";

const root = resolve(import.meta.dir, "..");
const versionPattern = /^(\d+)\.(\d+)\.(\d+)$/;
const bumpTypes = new Set(["major", "minor", "patch"]);

const usage = `Usage:
  bun run release:bump -- patch
  bun run release:bump -- minor --date 2026-05-01
  bun run release:bump -- 1.7.0 --dry-run

Flags:
  --date YYYY-MM-DD          Release date to write in CHANGELOG.md (defaults to today)
  --dry-run                  Print the planned bump without writing files
  --allow-empty-changelog    Allow a release when [Unreleased] has no entries
`;

function fail(message) {
  console.error(`Error: ${message}`);
  process.exit(1);
}

function parseArgs(argv) {
  let target = "";
  let date = today();
  let dryRun = false;
  let allowEmptyChangelog = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];

    if (arg === "--help" || arg === "-h") {
      console.log(usage);
      process.exit(0);
    }
    if (arg === "--dry-run") {
      dryRun = true;
      continue;
    }
    if (arg === "--allow-empty-changelog") {
      allowEmptyChangelog = true;
      continue;
    }
    if (arg === "--date") {
      date = argv[i + 1] || "";
      i += 1;
      continue;
    }
    if (arg.startsWith("--date=")) {
      date = arg.slice("--date=".length);
      continue;
    }
    if (arg.startsWith("--")) fail(`unknown flag "${arg}"`);
    if (target) fail("provide exactly one bump type or version");
    target = arg;
  }

  if (!target) fail(`missing bump type or version\n\n${usage}`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) fail(`invalid release date "${date}"`);

  return { target, date, dryRun, allowEmptyChangelog };
}

function today() {
  return new Date().toISOString().slice(0, 10);
}

function parseVersion(value, fieldName) {
  const match = versionPattern.exec(value || "");
  if (!match) fail(`${fieldName} must be a three-part semver version, got "${value}"`);
  return match.slice(1).map((part) => Number.parseInt(part, 10));
}

function formatVersion(parts) {
  return parts.join(".");
}

function compareVersions(a, b) {
  for (let i = 0; i < 3; i += 1) {
    if (a[i] !== b[i]) return a[i] - b[i];
  }
  return 0;
}

function bumpedVersion(currentParts, target) {
  if (!bumpTypes.has(target)) {
    const explicitParts = parseVersion(target, "target version");
    if (compareVersions(explicitParts, currentParts) <= 0) {
      fail(`target version ${target} must be greater than ${formatVersion(currentParts)}`);
    }
    return explicitParts;
  }

  const [major, minor, patch] = currentParts;
  if (target === "major") return [major + 1, 0, 0];
  if (target === "minor") return [major, minor + 1, 0];
  return [major, minor, patch + 1];
}

async function readJson(path) {
  return await Bun.file(resolve(root, path)).json();
}

function stringifyJson(value) {
  return JSON.stringify(value, null, 2) + "\n";
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function updateChangelogLinks(text, currentVersion, nextVersion) {
  const unreleasedLink =
    /^\[Unreleased\]: (https:\/\/github\.com\/\S+\/compare)\/v(\d+\.\d+\.\d+)\.\.\.HEAD$/m;
  const unreleasedMatch = text.match(unreleasedLink);
  if (!unreleasedMatch) {
    fail("CHANGELOG.md: missing [Unreleased] compare link");
  }

  const [, compareBase, linkedCurrentVersion] = unreleasedMatch;
  if (linkedCurrentVersion !== currentVersion) {
    fail(
      `CHANGELOG.md: [Unreleased] compares from v${linkedCurrentVersion}, expected v${currentVersion}`,
    );
  }

  const currentLink = new RegExp(`^\\[${escapeRegExp(currentVersion)}\\]: .+$`, "m");
  if (!currentLink.test(text)) {
    fail(`CHANGELOG.md: missing [${currentVersion}] link`);
  }
  if (new RegExp(`^\\[${escapeRegExp(nextVersion)}\\]: `, "m").test(text)) {
    fail(`CHANGELOG.md: [${nextVersion}] link already exists`);
  }

  const updatedUnreleased = `[Unreleased]: ${compareBase}/v${nextVersion}...HEAD`;
  const nextLink = `[${nextVersion}]: ${compareBase}/v${currentVersion}...v${nextVersion}`;

  return text.replace(unreleasedLink, updatedUnreleased).replace(currentLink, `${nextLink}\n$&`);
}

function updateChangelog(text, currentVersion, nextVersion, date, allowEmptyChangelog) {
  const unreleasedHeading = "## [Unreleased]";
  const unreleasedIndex = text.indexOf(unreleasedHeading);
  if (unreleasedIndex === -1) fail("CHANGELOG.md: missing ## [Unreleased] section");

  const bodyStart = unreleasedIndex + unreleasedHeading.length;
  const nextHeadingMatch = text.slice(bodyStart).match(/^## \[[^\]]+\].*$/m);
  if (!nextHeadingMatch) fail("CHANGELOG.md: missing first released version section");

  const nextHeadingIndex = bodyStart + nextHeadingMatch.index;
  const unreleasedBody = text.slice(bodyStart, nextHeadingIndex).trim();
  if (!unreleasedBody && !allowEmptyChangelog) {
    fail("CHANGELOG.md: [Unreleased] is empty; add entries or pass --allow-empty-changelog");
  }

  const releaseBody = unreleasedBody ? `\n\n${unreleasedBody}\n\n` : "\n\n";
  const updated =
    text.slice(0, bodyStart) +
    `\n\n## [${nextVersion}] - ${date}` +
    releaseBody +
    text.slice(nextHeadingIndex);

  return updateChangelogLinks(updated, currentVersion, nextVersion);
}

const { target, date, dryRun, allowEmptyChangelog } = parseArgs(process.argv.slice(2));

const manifest = await readJson("manifest.json");
const packageJson = await readJson("package.json");

if (manifest.version !== packageJson.version) {
  fail(
    `manifest.json version ${manifest.version} does not match package.json version ${packageJson.version}`,
  );
}

const currentVersion = manifest.version;
const nextVersion = formatVersion(
  bumpedVersion(parseVersion(currentVersion, "current version"), target),
);
const changelog = await Bun.file(resolve(root, "CHANGELOG.md")).text();

manifest.version = nextVersion;
packageJson.version = nextVersion;
const updatedChangelog = updateChangelog(
  changelog,
  currentVersion,
  nextVersion,
  date,
  allowEmptyChangelog,
);

if (dryRun) {
  console.log(`Would bump Mirage ${currentVersion} -> ${nextVersion}`);
  console.log("Would update manifest.json, package.json, and CHANGELOG.md");
  process.exit(0);
}

await Bun.write(resolve(root, "manifest.json"), stringifyJson(manifest));
await Bun.write(resolve(root, "package.json"), stringifyJson(packageJson));
await Bun.write(resolve(root, "CHANGELOG.md"), updatedChangelog);

console.log(`Bumped Mirage ${currentVersion} -> ${nextVersion}`);
