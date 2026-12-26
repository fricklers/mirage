#!/usr/bin/env bun
import { resolve } from "node:path";

const SOURCE_URL = "https://publicsuffix.org/list/public_suffix_list.dat";
const SUFFIXES_PATH = resolve(import.meta.dir, "../lib/public-suffixes.js");
const FETCH_TIMEOUT_MS = 30000;
const MIN_SUFFIXES = 5000;
const LINE_WIDTH = 100;

function toAscii(rule) {
  const [, mark, name] = rule.match(/^(!|\*\.)?(.+)$/);
  return `${mark ?? ""}${new URL(`http://${name}`).hostname}`;
}

export function parseSuffixes(text) {
  const section = text.match(/===BEGIN ICANN DOMAINS===([^]*)\/\/ ===END ICANN DOMAINS===/);
  if (!section) throw new Error("the suffix list has no ICANN section");
  return section[1]
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.includes(".") && !line.startsWith("//"))
    .map(toAscii)
    .toSorted();
}

export function renderSuffixes(suffixes) {
  const lines = [""];
  for (const suffix of suffixes) {
    if (lines.at(-1).length + suffix.length + 1 > LINE_WIDTH) lines.push("");
    lines.push(`${lines.pop()} ${suffix}`.trimStart());
  }
  return `export const PUBLIC_SUFFIXES = \`\n${lines.join("\n")}\n\`;\n`;
}

if (import.meta.main) {
  const response = await fetch(SOURCE_URL, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  if (!response.ok) throw new Error(`${SOURCE_URL} returned HTTP ${response.status}`);
  const suffixes = parseSuffixes(await response.text());
  if (suffixes.length < MIN_SUFFIXES) throw new Error(`only ${suffixes.length} suffixes found`);
  await Bun.write(SUFFIXES_PATH, renderSuffixes(suffixes));
  console.log(`lib/public-suffixes.js holds ${suffixes.length} suffixes.`);
}
