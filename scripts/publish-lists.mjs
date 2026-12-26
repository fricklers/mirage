#!/usr/bin/env bun

import { rm } from "node:fs/promises";
import { join, resolve } from "node:path";

import {
  assessListUpdate,
  isAcceptanceCurrent,
  markAccepted,
  parseFilterList,
  utcDate,
} from "../lib/list-updates.js";
import { MANAGED_FILTER_LISTS } from "../lib/managed-lists.js";

const FETCH_TIMEOUT_MS = 30000;
const MAX_LIST_BYTES = 25 * 1024 * 1024;
const HEADERS = `/*
  Access-Control-Allow-Origin: *
  X-Content-Type-Options: nosniff
  Cache-Control: public, max-age=0, must-revalidate

/*.txt
  Content-Type: text/plain; charset=utf-8
`;

async function fetchBytes(url, { allowMissing = false } = {}) {
  const response = await fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  if (allowMissing && response.status === 404) return null;
  if (!response.ok) throw new Error(`${url} returned HTTP ${response.status}`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.length > MAX_LIST_BYTES) throw new Error(`${url} exceeds ${MAX_LIST_BYTES} bytes`);
  return bytes;
}

const decode = (bytes) => new TextDecoder().decode(bytes);

function acceptanceDate(list, accept, live) {
  if (accept === list.id) return utcDate(Date.now());
  return isAcceptanceCurrent(live?.acceptedOn, Date.now()) ? live.acceptedOn : null;
}

const describeSkipped = (skipped) =>
  Object.entries(skipped)
    .map(([reason, count]) => `${count} ${reason}`)
    .join(", ") || "nothing";

const describeExceptions = (lines) =>
  lines.length > 0
    ? `; new broad exceptions: ${lines.slice(0, 20).join(" ")}${lines.length > 20 ? ` and ${lines.length - 20} more` : ""}`
    : "";

async function writeOutput(outDir, prepared) {
  const publicDir = join(outDir, "public");
  await rm(outDir, { recursive: true, force: true });
  await Promise.all(
    prepared.map(({ id, bytes }) => Bun.write(join(publicDir, `${id}.txt`), bytes)),
  );
  await Bun.write(join(publicDir, "_headers"), HEADERS);
  const problems = prepared.flatMap((list) => list.problems);
  await Bun.write(join(outDir, "problems.json"), JSON.stringify(problems));
  return problems;
}

async function prepareList(list, accept) {
  const live = await fetchBytes(list.url, { allowMissing: true });
  try {
    const upstream = await fetchBytes(list.sourceUrl);
    const text = decode(upstream);
    const next = parseFilterList(text);
    if (next.acceptedOn) throw new Error("the upstream list claims to be accepted by Mirage");
    const current = live && accept !== list.id ? parseFilterList(decode(live)) : null;
    const { ok, reasons, broadExceptions, addedCount, removedCount } = assessListUpdate(
      current,
      next,
      list.minimum,
      Date.now(),
    );
    if (!ok)
      throw new Error(`update held: ${reasons.join(", ")}${describeExceptions(broadExceptions)}`);
    console.log(
      `✓ ${list.id}: ${next.domainCount} domains (+${addedCount} / -${removedCount}), ${next.network.length} scoped rules, ${next.cosmetic.length} hiding rules; skipped ${describeSkipped(next.skipped)}`,
    );
    const acceptedOn = acceptanceDate(list, accept, current);
    return {
      id: list.id,
      bytes: acceptedOn ? markAccepted(text, acceptedOn) : upstream,
      problems: [],
    };
  } catch (err) {
    if (!live) throw new Error(`${list.id}: ${err.message}; no live copy to keep`, { cause: err });
    console.warn(`⚠ ${list.id}: ${err.message}; keeping the live copy`);
    return { id: list.id, bytes: live, problems: [`${list.id}: ${err.message}`] };
  }
}

export async function prepareLists({ lists, outDir, accept = "" }) {
  if (!["", "none", ...lists.map(({ id }) => id)].includes(accept)) {
    throw new Error(`cannot accept the unknown list ${accept}`);
  }
  return writeOutput(outDir, await Promise.all(lists.map((list) => prepareList(list, accept))));
}

export async function restoreLists({ lists, fromDir, outDir }) {
  const today = utcDate(Date.now());
  const restored = await Promise.all(
    lists.map(async ({ id, minimum }) => {
      const text = await Bun.file(join(fromDir, `${id}.txt`)).text();
      const { ok, reasons } = assessListUpdate(null, parseFilterList(text), minimum, Date.now());
      if (!ok) throw new Error(`${id}: the old copy is not usable: ${reasons.join(", ")}`);
      return { id, bytes: markAccepted(text, today), problems: [] };
    }),
  );
  return writeOutput(outDir, restored);
}

export async function verifyLists({ lists, outDir, attempts = 24, delayMs = 5000 }) {
  const matchesLive = async (list) => {
    const [live, expected] = await Promise.all([
      fetchBytes(list.url),
      Bun.file(join(outDir, "public", `${list.id}.txt`)).bytes(),
    ]);
    if (!Buffer.from(live).equals(expected)) throw new Error(`${list.url} is not the new copy yet`);
  };
  for (let attempt = 1; ; attempt++) {
    try {
      await Promise.all(lists.map(matchesLive));
      break;
    } catch (err) {
      if (attempt >= attempts) throw err;
      console.warn(`Waiting for the deploy (${attempt}/${attempts}): ${err.message}`);
      await Bun.sleep(delayMs);
    }
  }
  const problems = await Bun.file(join(outDir, "problems.json")).json();
  if (problems.length > 0) throw new Error(`lists not updated: ${problems.join("; ")}`);
}

if (import.meta.main) {
  const options = {
    lists: MANAGED_FILTER_LISTS,
    outDir: resolve(import.meta.dir, "..", ".updates"),
    accept: Bun.env.ACCEPT_LIST,
  };
  const command = Bun.argv[2];
  try {
    if (command === "prepare") await prepareLists(options);
    else if (command === "verify") await verifyLists(options);
    else throw new Error("usage: publish-lists.mjs prepare|verify");
  } catch (err) {
    console.error(`✖ ${err.message}`);
    process.exit(1);
  }
}
