import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dir, "..");
const LAST_STEP = "Build zip";
const env = Object.fromEntries(
  Object.entries(process.env).filter(([name]) => !name.startsWith("GIT_")),
);

let workDir;

function run(command, cwd, extraEnv = {}) {
  const { exitCode, stdout, stderr } = Bun.spawnSync(command, {
    cwd,
    env: { ...env, ...extraEnv },
    timeout: 120000,
  });
  const output = `${stdout}${stderr}`;
  if (exitCode !== 0) throw new Error(`${command.join(" ")} failed (${exitCode}):\n${output}`);
  return stdout.toString().trim();
}

beforeAll(async () => {
  workDir = await mkdtemp(join(tmpdir(), "mirage-release-"));
});

afterAll(async () => {
  await rm(workDir, { recursive: true, force: true });
});

function checkOutLikeTheWorkflow({ origin, clone, tag, fetchDepth }) {
  run(["git", "init", "--quiet", clone], workDir);
  run(["git", "remote", "add", "origin", `file://${origin}`], clone);
  const ref = `refs/tags/${tag}`;
  run(
    fetchDepth === 0
      ? [
          "git",
          "fetch",
          "--quiet",
          "origin",
          "+refs/heads/*:refs/remotes/origin/*",
          "+refs/tags/*:refs/tags/*",
        ]
      : [
          "git",
          "fetch",
          "--quiet",
          "--no-tags",
          `--depth=${fetchDepth}`,
          "origin",
          `+${ref}:${ref}`,
        ],
    clone,
  );
  run(["git", "checkout", "--quiet", "--force", ref], clone);
}

test("a tagged release passes every step of the workflow up to the zip", async () => {
  const workflow = Bun.YAML.parse(
    await Bun.file(join(root, ".github/workflows/release-artifact.yml")).text(),
  );
  const { steps } = workflow.jobs.build;
  const last = steps.findIndex(({ name }) => name === LAST_STEP);
  expect(last).toBeGreaterThan(0);
  const checkout = steps.find(({ uses }) => uses?.startsWith("actions/checkout@"));

  const { version } = await Bun.file(join(root, "manifest.json")).json();
  const tag = `v${version}`;
  if (run(["git", "rev-parse", "--is-shallow-repository"], root) === "true") {
    throw new Error("This test needs the full history. Run: git fetch --unshallow");
  }
  const origin = join(workDir, "origin.git");
  run(["git", "clone", "--quiet", "--bare", `file://${root}`, origin], workDir);
  const head = run(["git", "rev-parse", "HEAD"], root);
  run(["git", "update-ref", "refs/heads/main", head], origin);
  run(["git", "update-ref", `refs/tags/${tag}`, head], origin);

  const clone = join(workDir, "clone");
  checkOutLikeTheWorkflow({ origin, clone, tag, fetchDepth: checkout.with["fetch-depth"] ?? 1 });
  for (const step of steps.slice(0, last + 1).filter(({ run: script }) => script)) {
    run(["bash", "--noprofile", "--norc", "-eo", "pipefail", "-c", step.run], clone, {
      GITHUB_REF: `refs/tags/${tag}`,
      GITHUB_REF_NAME: tag,
      GITHUB_REF_TYPE: "tag",
    });
  }
  run(["unzip", "-t", `dist/mirage-${version}.zip`], clone);
}, 180000);
