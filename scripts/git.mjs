const LOCATION_VARIABLES = ["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_PREFIX"];

export function runGit(cwd, ...args) {
  const env = { ...process.env };
  for (const name of LOCATION_VARIABLES) delete env[name];
  const { exitCode, stdout, stderr } = Bun.spawnSync(["git", ...args], { cwd, env });
  return { exitCode, stdout: stdout.toString(), stderr: stderr.toString().trim() };
}

export function git(cwd, ...args) {
  const { exitCode, stdout, stderr } = runGit(cwd, ...args);
  if (exitCode !== 0) throw new Error(`git ${args.join(" ")} failed: ${stderr}`);
  return stdout;
}

export function requireBase(cwd, base) {
  const [remote, ...branch] = base.split("/");
  if (runGit(cwd, "rev-parse", "--verify", "--quiet", `${base}^{commit}`).exitCode !== 0) {
    throw new Error(
      `${base} is missing in this clone, so there is nothing to compare with.
Run: git fetch ${remote} ${branch.join("/")}:refs/remotes/${base}
In a workflow, set fetch-depth: 0 on actions/checkout.`,
    );
  }
  if (runGit(cwd, "merge-base", base, "HEAD").exitCode !== 0) {
    throw new Error(
      `${base} and this commit share no history in this clone, so they cannot be compared.
Run: git fetch --unshallow
In a workflow, set fetch-depth: 0 on actions/checkout.`,
    );
  }
}

export function reportAndExit(check, passed) {
  let problem;
  try {
    problem = check();
  } catch (err) {
    problem = err.message;
  }
  if (problem) {
    console.error(problem);
    process.exit(1);
  }
  console.log(passed);
}
