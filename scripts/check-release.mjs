#!/usr/bin/env bun
import { resolve } from "node:path";

import { git, reportAndExit, requireBase, runGit } from "./git.mjs";

export function checkRelease({ cwd, tag, base = "origin/main" }) {
  requireBase(cwd, base);
  const [version, packageVersion] = ["manifest.json", "package.json"].map(
    (file) => JSON.parse(git(cwd, "show", `HEAD:${file}`)).version,
  );
  if (version !== packageVersion) {
    return `manifest.json says ${version} but package.json says ${packageVersion}.`;
  }
  if (tag && tag !== `v${version}`) {
    return `The tag is ${tag} but this commit is version ${version}. Tag it v${version} instead.`;
  }
  const { exitCode, stderr } = runGit(cwd, "merge-base", "--is-ancestor", "HEAD", base);
  if (exitCode === 1) {
    return `This commit is not on ${base}. Merge it first, then tag the merged commit.`;
  }
  if (exitCode !== 0) throw new Error(`git merge-base failed: ${stderr}`);
  return null;
}

if (import.meta.main) {
  const isTag = process.env.GITHUB_REF_TYPE === "tag";
  const tag = isTag ? process.env.GITHUB_REF_NAME : process.argv[2];
  reportAndExit(() => {
    if (isTag && !tag) throw new Error("GITHUB_REF_NAME is empty, so the tag is unknown.");
    return checkRelease({ cwd: resolve(import.meta.dir, ".."), tag });
  }, "Release check passed.");
}
