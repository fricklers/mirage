#!/usr/bin/env bun
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const GH_TIMEOUT_MS = 120000;

export async function publishRelease({ tag, files, gh, readUploaded }) {
  const releases = JSON.parse(await gh("list", "--limit", "1000", "--json", "tagName,isDraft"));
  const existing = releases.find(({ tagName }) => tagName === tag);
  if (existing && !existing.isDraft) {
    throw new Error(
      `${tag} is already published. Its files are never replaced: raise the version.`,
    );
  }
  if (!existing) {
    await gh(
      "create",
      tag,
      "--draft",
      "--verify-tag",
      "--title",
      `Mirage Ad Blocker ${tag}`,
      "--notes",
      `Release artifact for Mirage Ad Blocker ${tag}.`,
    );
  }
  await gh("upload", tag, ...Object.keys(files), "--clobber");

  const uploaded = await readUploaded();
  const wrong = Object.keys(files).filter((name) => uploaded[name] !== files[name]);
  if (wrong.length > 0) {
    throw new Error(`Not published. These files are missing or different: ${wrong.join(", ")}`);
  }
  await gh("edit", tag, "--draft=false");
}

async function hashFiles(folder) {
  const names = await readdir(folder);
  const hashes = await Promise.all(
    names.map(async (name) => {
      const bytes = await Bun.file(join(folder, name)).arrayBuffer();
      return [name, new Bun.CryptoHasher("sha256").update(bytes).digest("hex")];
    }),
  );
  return Object.fromEntries(hashes);
}

if (import.meta.main) {
  const { GITHUB_REF_NAME: tag, GITHUB_REPOSITORY: repository } = process.env;
  if (!tag || !repository) throw new Error("GITHUB_REF_NAME and GITHUB_REPOSITORY must be set.");
  const dist = resolve(import.meta.dir, "../dist");
  const gh = async (command, ...args) => {
    const { exitCode, stdout, stderr, exitedDueToTimeout } = Bun.spawnSync(
      ["gh", "release", command, ...args, "--repo", repository],
      { cwd: dist, timeout: GH_TIMEOUT_MS },
    );
    if (exitCode === 0) return stdout.toString();
    const reason = exitedDueToTimeout ? "timed out" : stderr.toString().trim();
    throw new Error(`gh release ${command} failed: ${reason}`);
  };

  const files = await hashFiles(dist);
  const expected = ["SHA256SUMS", `mirage-${tag.slice(1)}.zip`];
  if (Object.keys(files).toSorted().join() !== expected.join()) {
    throw new Error(`dist must hold exactly ${expected.join(" and ")}.`);
  }
  const folder = await mkdtemp(join(tmpdir(), "mirage-uploaded-"));
  try {
    await publishRelease({
      tag,
      files,
      gh,
      readUploaded: async () => {
        await gh("download", tag, "--dir", folder);
        return hashFiles(folder);
      },
    });
  } finally {
    await rm(folder, { recursive: true });
  }
  console.log(`Published ${tag}.`);
}
