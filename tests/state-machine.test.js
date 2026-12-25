import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { Glob } from "bun";
import { resolve } from "node:path";

import { createStateMachine } from "../lib/state-machine.js";

const door = (overrides = {}) =>
  createStateMachine({
    name: "door",
    initial: "closed",
    transitions: { closed: ["open", "locked"], open: ["closed"], locked: [] },
    ...overrides,
  });

const helper = (source) =>
  source.match(/^( *)function createStateMachine\([^]*?^\1\}$/m)?.[0].replace(/^ +/gm, "");

let warn;

beforeEach(() => {
  warn = spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  warn.mockRestore();
});

describe("state machine", () => {
  test("moves along listed transitions", () => {
    const entered = [];
    const machine = door({ onEnter: (move) => entered.push(move) });
    expect(machine.moveTo("open", "key")).toBe(true);
    expect(machine.state).toBe("open");
    expect(machine.is("closed", "open")).toBe(true);
    expect(entered).toEqual([{ from: "closed", to: "open", detail: "key" }]);
  });

  test("refuses and reports a move the table does not list", () => {
    const machine = door();
    machine.moveTo("open");
    expect(machine.moveTo("locked")).toBe(false);
    expect(machine.moveTo("missing")).toBe(false);
    expect(machine.state).toBe("open");
    expect(warn.mock.calls.flat()).toEqual([
      "[Mirage] door: refused open to locked",
      "[Mirage] door: refused open to missing",
    ]);
  });

  test("a state with no way out is final", () => {
    const machine = door();
    expect(machine.isFinished).toBe(false);
    machine.moveTo("locked");
    expect(machine.isFinished).toBe(true);
    expect(machine.moveTo("closed")).toBe(false);
  });

  test("states cannot be changed from outside", () => {
    const transitions = { closed: ["open"], open: [] };
    const machine = door({ transitions });
    transitions.closed.length = 0;
    expect(Object.isFrozen(machine)).toBe(true);
    expect(() => {
      machine.state = "open";
    }).toThrow();
    expect(machine.moveTo("open")).toBe(true);
  });

  test("rejects a table that names an unknown state", () => {
    expect(() => door({ transitions: { closed: ["ajar"] } })).toThrow('unknown state "ajar"');
    expect(() => door({ initial: "ajar" })).toThrow('unknown state "ajar"');
  });

  test("every embedded copy is identical to the library", async () => {
    const root = resolve(import.meta.dir, "..");
    const original = helper(
      (await Bun.file(resolve(root, "lib/state-machine.js")).text()).replace("export ", ""),
    );
    const embedded = [];
    for await (const path of new Glob("content/*.js").scan(root)) {
      const copy = helper(await Bun.file(resolve(root, path)).text());
      if (copy === undefined) continue;
      expect(copy).toBe(original);
      embedded.push(path);
    }
    expect(original).toContain("transitions");
    expect(embedded.toSorted()).toEqual(["content/state-machine.js", "content/youtube-ads.js"]);
  });
});
