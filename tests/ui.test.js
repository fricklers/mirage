import { describe, expect, mock, test } from "bun:test";

import {
  CHANGE_TRANSITIONS,
  createChangeMachine,
  describeList,
  describeProtection,
  onChoose,
  siteFromUrl,
  timeAgo,
} from "../lib/ui.js";

const now = Date.UTC(2026, 0, 10);
const minute = 60000;

describe("siteFromUrl", () => {
  test("returns the site of a web page without www", () => {
    expect(siteFromUrl("https://www.example.com/a?b")).toBe("example.com");
    expect(siteFromUrl("http://news.example.com:8080/")).toBe("news.example.com");
  });

  test("drops the final dot, and www only where a site is left", () => {
    expect(siteFromUrl("http://www.news.test./a")).toBe("news.test");
    expect(siteFromUrl("http://www.com/")).toBe("www.com");
    expect(siteFromUrl("http://[::1]:3000/")).toBe("[::1]");
  });

  test("ignores browser pages, files and missing addresses", () => {
    for (const url of ["chrome://extensions/", "file:///a.html", "about:blank", "", undefined]) {
      expect(siteFromUrl(url)).toBeNull();
    }
  });
});

describe("timeAgo", () => {
  test("uses the largest whole unit", () => {
    expect(timeAgo(now - 30000, now)).toBe("just now");
    expect(timeAgo(now - minute, now)).toBe("1 minute ago");
    expect(timeAgo(now - 59 * minute, now)).toBe("59 minutes ago");
    expect(timeAgo(now - 60 * minute, now)).toBe("1 hour ago");
    expect(timeAgo(now - 49 * 60 * minute, now)).toBe("2 days ago");
  });
});

describe("describeList", () => {
  test("shows the update time of a healthy list", () => {
    expect(describeList({ syncStatus: "ok", lastSynced: now - 60 * minute }, now)).toEqual({
      text: "Updated 1 hour ago",
      problem: false,
    });
    expect(describeList({ syncStatus: "user-managed" }, now).text).toBe("Not downloaded yet");
  });

  test("tells only the user of a custom list to check its address", () => {
    const text = (builtIn) => describeList({ syncStatus: "failed", builtIn }, now).text;
    expect(text(true)).toBe("No usable copy yet. Mirage will try again.");
    expect(text(false)).toContain("Check the address");
  });

  test("flags held, cached and failed lists", () => {
    for (const syncStatus of ["quarantined", "using-cache", "failed"]) {
      expect(describeList({ syncStatus, lastSynced: now }, now).problem).toBe(true);
    }
  });
});

describe("describeProtection", () => {
  const status = (active, state, problems = []) =>
    describeProtection({ active, protection: { state, problems } });

  test("offers another attempt only when one can help", () => {
    const describe = (protection) =>
      describeProtection({
        active: true,
        protection: { state: "degraded", problems: ["x"], ...protection },
      });
    expect(describe({ canRetry: true, unusableRules: 0 })).toMatchObject({
      canRetry: true,
      hasUnusableRules: false,
    });
    expect(describe({ canRetry: false, unusableRules: 2 })).toMatchObject({
      canRetry: false,
      hasUnusableRules: true,
    });
  });

  test("says what is true", () => {
    expect(status(true, "on")).toEqual({ status: "Mirage is on", problems: [] });
    expect(status(false, "off")).toEqual({ status: "Mirage is off", problems: [] });
    expect(status(true, "applying").status).toBe("Mirage is updating");
    const problems = ["Lists are missing."];
    const degraded = { state: "degraded", problems, canRetry: true, unusableRules: 0 };
    expect(describeProtection({ active: true, protection: degraded })).toEqual({
      status: "Mirage is partly on",
      problems,
      canRetry: true,
      hasUnusableRules: false,
    });
    expect(status(false, "degraded", ["Still on."]).status).toBe("Mirage is not fully off");
  });
});

describe("a control that saves a change", () => {
  const control = () =>
    Object.assign(new EventTarget(), {
      setAttribute(name, value) {
        this[name] = value;
      },
    });
  const press = (target) => target.dispatchEvent(new Event("click", { cancelable: true }));

  test("is either ready or saving", () => {
    expect(CHANGE_TRANSITIONS).toEqual({ ready: ["saving"], saving: ["ready"] });
  });

  test("undoes a press while the change is being saved, and takes the next one", async () => {
    const saving = Promise.withResolvers();
    const run = mock(() => saving.promise);
    const button = control();
    onChoose(button, run);

    expect(press(button)).toBe(true);
    expect(button["aria-disabled"]).toBe(true);
    expect(press(button)).toBe(false);
    expect(run).toHaveBeenCalledTimes(1);

    saving.resolve();
    await Bun.sleep(0);
    expect(button["aria-disabled"]).toBe(false);
    press(button);
    expect(run).toHaveBeenCalledTimes(2);
  });

  test("controls that share a machine save one change at a time", () => {
    const changes = createChangeMachine();
    const run = mock(() => new Promise(() => {}));
    const [first, second] = [control(), control()];
    onChoose(first, run, changes);
    onChoose(second, run, changes);

    press(first);
    expect(press(second)).toBe(false);
    expect(changes.state).toBe("saving");
    expect(run).toHaveBeenCalledTimes(1);
  });
});
