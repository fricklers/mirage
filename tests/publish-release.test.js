import { describe, expect, test } from "bun:test";
import { join } from "node:path";

import { publishRelease } from "../scripts/publish-release.mjs";

const TAG = "v1.2.3";
const FILES = { "mirage-1.2.3.zip": "aaa", SHA256SUMS: "bbb" };

function fakeGitHub({ release = null, failOn = null, uploaded = FILES } = {}) {
  const state = { release, calls: [] };
  state.gh = async (command, ...args) => {
    state.calls.push(command);
    if (command === failOn) throw new Error(`gh release ${command} failed: HTTP 502`);
    if (command === "list") {
      const others = [{ tagName: "v1.2.2", isDraft: false }];
      return JSON.stringify(
        state.release ? [...others, { tagName: TAG, isDraft: state.release === "draft" }] : others,
      );
    }
    if (command === "create") {
      expect(args).toContain("--draft");
      state.release = "draft";
    }
    if (command === "edit") state.release = "published";
    return "";
  };
  state.publish = () =>
    publishRelease({
      tag: TAG,
      files: FILES,
      gh: state.gh,
      readUploaded: async () => uploaded,
    });
  return state;
}

describe("publishRelease", () => {
  test("publishes only after the uploaded files were compared", async () => {
    const github = fakeGitHub();
    await github.publish();
    expect(github.calls).toEqual(["list", "create", "upload", "edit"]);
    expect(github.release).toBe("published");
  });

  test("finishes a draft left by a failed run", async () => {
    const github = fakeGitHub({ release: "draft" });
    await github.publish();
    expect(github.calls).toEqual(["list", "upload", "edit"]);
  });

  test("never replaces the files of a published release", async () => {
    const github = fakeGitHub({ release: "published" });
    await expect(github.publish()).rejects.toThrow("already published");
    expect(github.calls).toEqual(["list"]);
  });

  test.each(["list", "create", "upload", "edit"])("stops when gh %s fails", async (failOn) => {
    const github = fakeGitHub({ failOn });
    await expect(github.publish()).rejects.toThrow("HTTP 502");
    expect(github.release).not.toBe("published");
  });

  test.each([
    ["missing", { SHA256SUMS: "bbb" }],
    ["different", { ...FILES, "mirage-1.2.3.zip": "zzz" }],
  ])("keeps the draft when an uploaded file is %s", async (_name, uploaded) => {
    const github = fakeGitHub({ uploaded });
    await expect(github.publish()).rejects.toThrow("mirage-1.2.3.zip");
    expect(github.release).toBe("draft");
  });
});

test("the release job that can write runs no installed dependency", async () => {
  const path = join(import.meta.dir, "../.github/workflows/release-artifact.yml");
  const { permissions, jobs } = Bun.YAML.parse(await Bun.file(path).text());
  expect(permissions).toEqual({});
  expect(jobs.build.permissions).toEqual({ contents: "read" });
  const scripts = jobs.publish.steps.flatMap(({ run }) => run ?? []);
  expect(scripts).toEqual(["sha256sum --check --strict SHA256SUMS", "bun run release:publish"]);
});
