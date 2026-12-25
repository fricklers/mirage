#!/usr/bin/env bun
// Produces dist/mirage-<version>.zip ready for the Chrome Web Store.
// Only ships extension source — no dev tooling, no CI config, no tests.

import { mkdir, rm } from "node:fs/promises";
import { dirname, join, normalize, relative, resolve } from "node:path";

import { RELEASE_FILES } from "./release-files.mjs";

const root = resolve(import.meta.dir, "..");
const dist = resolve(root, "dist");

async function assertExists(path) {
  if (!(await Bun.file(resolve(root, path)).exists())) {
    console.error(`✖ Missing file: ${path}`);
    process.exit(1);
  }
}

async function assertModuleImportsIncluded() {
  for (const file of RELEASE_FILES.filter((path) => path.endsWith(".js"))) {
    const source = await Bun.file(resolve(root, file)).text();
    for (const [, specifier] of source.matchAll(/from\s+["'](\.[^"']+)["']/g)) {
      const path = normalize(join(dirname(file), specifier));
      if (!RELEASE_FILES.includes(path)) {
        console.error(`✖ ${file} imports ${path}, but it is missing from the release zip`);
        process.exit(1);
      }
    }
  }
}

const manifest = await Bun.file(resolve(root, "manifest.json")).json();
const version = manifest.version;
const zipName = `mirage-${version}.zip`;
const zipPath = resolve(dist, zipName);

await rm(dist, { recursive: true, force: true });
await mkdir(dist, { recursive: true });

for (const f of RELEASE_FILES) await assertExists(f);
await assertModuleImportsIncluded();

// Use the system `zip` binary — present on every Mac/Linux runner.
// Bun has no zip writer in its standard library and we don't want to pull a dep.
const result = Bun.spawnSync(["zip", "-r", "-9", zipPath, ...RELEASE_FILES], {
  cwd: root,
  stdout: "inherit",
  stderr: "inherit",
});

if (!result.success) {
  console.error("✖ zip failed");
  process.exit(result.exitCode || 1);
}

const { size } = Bun.file(zipPath);
const kb = (size / 1024).toFixed(1);
console.log(`\n✓ Built ${relative(root, zipPath)} (${kb} KiB)`);
console.log("  Upload to https://chrome.google.com/webstore/devconsole");
