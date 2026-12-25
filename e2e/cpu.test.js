import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";

import { MANY_SWITCHES, easylist, pages } from "./fixtures.js";
import { startHarness, waitFor } from "./harness.js";

setDefaultTimeout(30000);

let mirage;

beforeAll(async () => {
  mirage = await startHarness({ filters: { easylist }, pages });
});

afterAll(async () => {
  await mirage?.stop();
});

const LARGE_DIALOG_BUDGET_MS = 300;
const MANY_SWITCHES_BUDGET_MS = 150;
const LARGE_PAGE_BUDGET_MS = 200;
const TEXT_RULE_BUDGET_MS = 500;
const savedOn = async (path) => {
  const page = await mirage.open(`http://news.test${path}`);
  await waitFor(() => page.evaluate(() => saves.length > 0), "the saved preferences");
  return page;
};

const visible = (page, selector) => page.locator(selector).isVisible();

describe("CPU time", () => {
  test("stays cheap on a consent dialog with thousands of controls", async () => {
    const page = await mirage.open("http://news.test/large-dialog");
    expect(await page.locator(".fc-consent-root *").count()).toBeGreaterThan(9000);
    await page.close();
    const cpuMs = await mirage.scriptCpuTime(
      "http://news.test/large-dialog",
      "/content/consent-",
      12000,
    );
    console.log(`consent scripts CPU time: ${Math.round(cpuMs)} ms`);
    expect(cpuMs).toBeLessThan(LARGE_DIALOG_BUDGET_MS);
  });

  test("turns off hundreds of switches in one parent, and stays cheap", async () => {
    const page = await savedOn("/many-switches");
    const [choices, ...others] = await page.evaluate(() => window.saves);
    expect(others).toEqual([]);
    expect(Object.values(choices)).toEqual(Array(MANY_SWITCHES).fill(false));
    await page.close();
    const cpuMs = await mirage.scriptCpuTime(
      "http://news.test/many-switches",
      "/content/consent-",
      5000,
    );
    console.log(`consent scripts CPU time on ${MANY_SWITCHES} switches: ${Math.round(cpuMs)} ms`);
    expect(cpuMs).toBeLessThan(MANY_SWITCHES_BUDGET_MS);
  });

  test("costs next to nothing on a large page without a banner", async () => {
    const page = await mirage.open("http://news.test/large-page");
    expect(await page.locator("*").count()).toBeGreaterThan(20000);
    await page.close();
    const cpuMs = await mirage.scriptCpuTime(
      "http://news.test/large-page",
      "/content/consent-",
      12000,
    );
    console.log(`consent scripts CPU time on a large page: ${Math.round(cpuMs)} ms`);
    expect(cpuMs).toBeLessThan(LARGE_PAGE_BUDGET_MS);
  });

  test("drops a slow text rule on a busy page and keeps the others", async () => {
    const page = await mirage.open("http://busy.test/");
    await waitFor(async () => !(await visible(page, "#sponsored")), "the cheap rule");
    await page.close();
    const cpuMs = await mirage.scriptCpuTime("http://busy.test/", "/content/cosmetic.js", 4000);
    console.log(`text rule CPU time on a busy page: ${Math.round(cpuMs)} ms`);
    expect(cpuMs).toBeLessThan(TEXT_RULE_BUDGET_MS);
  });
});
