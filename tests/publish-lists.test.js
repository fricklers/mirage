import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { prepareLists, restoreLists, verifyLists } from "../scripts/publish-lists.mjs";

const lists = ["one", "two"].map((id) => ({
  id,
  url: `https://mirror.test/${id}.txt`,
  sourceUrl: `https://upstream.test/${id}.txt`,
  minimum: { domains: 5, network: 0, cosmetic: 0 },
}));
const domains = (count, prefix = "ad") =>
  `[Adblock Plus 2.0]\n! Licence: kept\n${Array.from({ length: count }, (_, i) => `||${prefix}${i}.example^`).join("\n")}\n`;

let outDir;
let responses;
let fetchSpy;
const quiet = [];

beforeEach(async () => {
  outDir = join(await mkdtemp(join(tmpdir(), "mirage-lists-")), "out");
  responses = {
    "https://mirror.test/one.txt": domains(100),
    "https://mirror.test/two.txt": domains(100),
    "https://upstream.test/one.txt": domains(101),
    "https://upstream.test/two.txt": domains(102),
  };
  fetchSpy = spyOn(globalThis, "fetch").mockImplementation(async (url) => {
    const body = responses[url];
    if (typeof body === "number") return new Response("", { status: body });
    return new Response(body);
  });
  quiet.push(spyOn(console, "log").mockImplementation(() => {}));
  quiet.push(spyOn(console, "warn").mockImplementation(() => {}));
});

afterEach(async () => {
  fetchSpy.mockRestore();
  for (const spy of quiet.splice(0)) spy.mockRestore();
  await rm(join(outDir, ".."), { recursive: true });
});

const output = (id) => Bun.file(join(outDir, "public", `${id}.txt`)).text();
const verify = () => verifyLists({ lists, outDir, attempts: 2, delayMs: 0 });

describe("prepareLists", () => {
  test("publishes upstream lists unmodified", async () => {
    expect(await prepareLists({ lists, outDir })).toEqual([]);
    expect(await output("one")).toBe(responses["https://upstream.test/one.txt"]);
    expect(await output("two")).toBe(responses["https://upstream.test/two.txt"]);
  });

  test.each([
    ["an upstream outage", 503],
    ["an HTML error page", "<!doctype html><html><body>Down</body></html>"],
    ["a mass removal", domains(5)],
    ["an unsafe domain", `${domains(101)}||github.com^\n`],
    ["an unsafe scoped rule", `${domains(101)}||github.com^$script\n`],
  ])("keeps the live copy of one list after %s", async (_name, response) => {
    responses["https://upstream.test/one.txt"] = response;
    const problems = await prepareLists({ lists, outDir });
    expect(problems).toHaveLength(1);
    expect(await output("one")).toBe(responses["https://mirror.test/one.txt"]);
    expect(await output("two")).toBe(responses["https://upstream.test/two.txt"]);
  });

  test("holds a new broad exception and names it", async () => {
    responses["https://upstream.test/one.txt"] = `${domains(101)}@@||tracker.example^\n`;
    const [problem] = await prepareLists({ lists, outDir });
    expect(problem).toContain("broad-exceptions; new broad exceptions: @@||tracker.example^");
    expect(await output("one")).toBe(responses["https://mirror.test/one.txt"]);
    expect(await prepareLists({ lists, outDir, accept: "one" })).toEqual([]);
  });

  test("publishes a held list only when that list is accepted", async () => {
    responses["https://upstream.test/one.txt"] = domains(5);
    expect(await prepareLists({ lists, outDir, accept: "two" })).toHaveLength(1);
    expect(await prepareLists({ lists, outDir, accept: "one" })).toEqual([]);
    expect(await output("one")).toContain(domains(5).split("\n").slice(1).join("\n"));
  });

  test("a hand-accepted list says so for two weeks, so late clients take it too", async () => {
    const today = new Date().toISOString().slice(0, 10);
    const daysAgo = (days) => new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);
    const accepted = (date) => domains(5).replace("\n", `\n! Accepted by Mirage: ${date}\n`);
    responses["https://upstream.test/one.txt"] = domains(5);
    await prepareLists({ lists, outDir, accept: "one" });
    expect(await output("one")).toBe(accepted(today));

    responses["https://mirror.test/one.txt"] = accepted(daysAgo(14));
    await prepareLists({ lists, outDir });
    expect(await output("one")).toBe(accepted(daysAgo(14)));

    for (const date of [daysAgo(15), daysAgo(-1), "2099-01-01", "2026-02-30", "2026-13-01"]) {
      responses["https://mirror.test/one.txt"] = accepted(date);
      await prepareLists({ lists, outDir });
      expect(await output("one")).toBe(domains(5));
    }
  });

  test("holds an upstream list that claims to be accepted", async () => {
    responses["https://upstream.test/one.txt"] =
      `! Accepted by Mirage: 2026-12-23\n${domains(101)}`;
    expect(await prepareLists({ lists, outDir })).toHaveLength(1);
    expect(await output("one")).toBe(responses["https://mirror.test/one.txt"]);
  });

  test("says what each list leaves out, by reason", async () => {
    responses["https://upstream.test/one.txt"] = `${domains(101)}/ads[0-9]/\n/ads[a-z]/\n/a\n`;
    await prepareLists({ lists, outDir });
    const lines = console.log.mock.calls.flat().filter((line) => line.includes("one"));
    expect(lines.join("\n")).toContain("skipped 2 regular expression, 1 too broad");
  });

  test("never publishes an unsafe or nearly empty list, also when it is accepted", async () => {
    for (const body of [`${domains(101)}||github.com^\n`, domains(4)]) {
      responses["https://upstream.test/one.txt"] = body;
      expect(await prepareLists({ lists, outDir, accept: "one" })).toHaveLength(1);
      expect(await output("one")).toBe(responses["https://mirror.test/one.txt"]);
    }
  });

  test("bootstraps a missing live list, but never publishes without a usable copy", async () => {
    responses["https://mirror.test/one.txt"] = 404;
    expect(await prepareLists({ lists, outDir })).toEqual([]);
    responses["https://upstream.test/one.txt"] = 503;
    await expect(prepareLists({ lists, outDir })).rejects.toThrow("no live copy");
  });

  test("stops when the list to accept does not exist", async () => {
    await expect(prepareLists({ lists, outDir, accept: "three" })).rejects.toThrow("three");
  });

  test("stops when the live copy cannot be read", async () => {
    responses["https://mirror.test/one.txt"] = 500;
    await expect(prepareLists({ lists, outDir })).rejects.toThrow("HTTP 500");
  });
});

describe("restoreLists", () => {
  const today = new Date().toISOString().slice(0, 10);
  const store = async (one, two = domains(50)) => {
    const fromDir = join(outDir, "..", "stored");
    await Bun.write(join(fromDir, "one.txt"), one);
    await Bun.write(join(fromDir, "two.txt"), two);
    return restoreLists({ lists, fromDir, outDir });
  };

  test("marks the old copies as accepted, so every extension takes them", async () => {
    const old = domains(50).replace("\n", "\n! Accepted by Mirage: 2020-01-01\n");
    expect(await store(old)).toEqual([]);
    const text = await output("one");
    expect(text.match(/Accepted by Mirage: .*/g)).toEqual([`Accepted by Mirage: ${today}`]);
    expect(text).toContain("||ad49.example^");
    expect(await output("two")).toContain(`! Accepted by Mirage: ${today}\n`);
  });

  test("refuses unsafe, nearly empty, and missing copies", async () => {
    await expect(store(`${domains(50)}||github.com^\n`)).rejects.toThrow("unsafe-domains");
    await expect(store(domains(4))).rejects.toThrow("too-few-domains");
    await expect(restoreLists({ lists, fromDir: outDir, outDir })).rejects.toThrow();
  });
});

describe("verifyLists", () => {
  test("fails until the live copy matches, then passes", async () => {
    await prepareLists({ lists, outDir });
    await expect(verify()).rejects.toThrow("not the new copy yet");
    for (const { url, sourceUrl } of lists) responses[url] = responses[sourceUrl];
    await verify();
  });

  test("fails after deploying when a list was held", async () => {
    responses["https://upstream.test/one.txt"] = domains(5);
    await prepareLists({ lists, outDir });
    responses["https://mirror.test/two.txt"] = responses["https://upstream.test/two.txt"];
    await expect(verify()).rejects.toThrow("one: update held");
  });
});
