import { describe, expect, test } from "bun:test";

import { isNewer, versionProblem } from "../scripts/check-version.mjs";

const check = (changedFiles, version, packageVersion = version) =>
  versionProblem({ changedFiles, baseVersion: "1.9.0", version, packageVersion });

describe("version check", () => {
  test("compares versions by number", () => {
    expect(isNewer("1.10.0", "1.9.9")).toBe(true);
    expect(isNewer("2.0.0", "1.9.9")).toBe(true);
    expect(isNewer("1.9.0", "1.9.0")).toBe(false);
    expect(isNewer("1.8.9", "1.9.0")).toBe(false);
    expect(() => isNewer("1.9", "1.9.0")).toThrow();
  });

  test.each(["background.js", "lib/parser.js", "popup.css", "scripts/release-files.mjs"])(
    "requires a higher version when %s changes",
    (file) => {
      expect(check([file, "README.md"], "1.9.0")).toContain(file);
      expect(check([file], "1.8.0")).toContain(file);
      expect(check([file], "1.9.1")).toBeNull();
    },
  );

  test("needs no bump for docs, tests, or workflows", () => {
    const files = [
      "README.md",
      "PRIVACY.md",
      "LICENSE",
      "tests/ui.test.js",
      ".github/workflows/ci.yml",
    ];
    expect(check([...files, ""], "1.9.0")).toBeNull();
  });

  test("requires manifest.json and package.json to agree", () => {
    expect(check(["background.js"], "1.9.1", "1.9.0")).toContain("package.json");
  });
});
