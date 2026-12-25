import { expect, test } from "bun:test";

import { lockfileProblem } from "../scripts/check-lockfile.mjs";

const lockfile = (packages) =>
  `{ "packages": { ${Object.entries(packages)
    .map(([name, entry]) => `"${name}": ${JSON.stringify(entry)},`)
    .join("\n")} } }`;
const native = (id, details) => [id, "", details, "sha512-x"];
const base = lockfile({ a: native("a@1.0.0", { os: "linux", libc: "glibc" }) });

test("accepts an update, a new package, and a removed one", () => {
  const updated = lockfile({ a: native("a@1.1.0", {}), b: native("b@1.0.0", {}) });
  expect(lockfileProblem({ base, current: updated })).toBeNull();
  expect(lockfileProblem({ base, current: lockfile({}) })).toBeNull();
});

test("refuses lost details of a package that was not updated", () => {
  const current = lockfile({ a: native("a@1.0.0", { os: "linux" }) });
  expect(lockfileProblem({ base, current })).toContain("a@1.0.0");
});
