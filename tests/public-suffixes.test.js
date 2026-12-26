import { expect, test } from "bun:test";

import { isPublicSuffix } from "../lib/parser.js";
import { parseSuffixes, renderSuffixes } from "../scripts/public-suffixes.mjs";

test.each([
  ["com", true],
  ["COM.AR", true],
  ["asn.au", true],
  ["id.au", true],
  ["kita.tokyo.jp", true],
  ["anything.ck", true],
  ["sch.uk", true],
  ["kawasaki.jp", true],
  ["www.ck", false],
  ["city.kawasaki.jp", false],
  ["ind.sh", false],
  ["shop.com.ar", false],
  ["github.io", false],
])("%s is a public suffix: %p", (host, expected) => {
  expect(isPublicSuffix(host)).toBe(expected);
});

const source = [
  "// ===BEGIN ICANN DOMAINS===",
  "ar",
  "com.ar",
  "*.ck",
  "!www.ck",
  "公司.cn",
  "// ===END ICANN DOMAINS===",
  "github.io",
].join("\n");

test("keeps the official rules with a dot, in ASCII", () => {
  const suffixes = parseSuffixes(source);
  expect(suffixes).toEqual(["!www.ck", "*.ck", "com.ar", "xn--55qx5d.cn"]);
  expect(renderSuffixes(suffixes)).toBe(
    "export const PUBLIC_SUFFIXES = `\n!www.ck *.ck com.ar xn--55qx5d.cn\n`;\n",
  );
  expect(() => parseSuffixes("<html>")).toThrow("no ICANN section");
});
