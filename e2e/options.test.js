import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";

import { startHarness, waitFor } from "./harness.js";

setDefaultTimeout(30000);

const easylist = { domains: ["ads.test"], network: [], cosmetic: [] };
const mine = { domains: ["mine.test"], network: [], cosmetic: [] };

let mirage;
let options;

beforeAll(async () => {
  mirage = await startHarness({ filters: { easylist, mine }, pages: {} });
  ({ options } = mirage);
  await mirage.send({ type: "ADD_CUSTOM_RULE", pattern: "||own.test^", ruleType: "block" });
  await options.reload();
  await options.getByText("Where ads are left alone").click();
});

afterAll(async () => {
  await mirage?.stop();
});

const isFocused = (control) => control.evaluate((node) => node === document.activeElement);
const toast = (text) => options.locator("#toast.is-visible", { hasText: text }).waitFor();

describe("the settings page", () => {
  test.each([
    ["EasyList", "EasyList turned"],
    ["Observability", "Observability: ads are"],
    ["||own.test^", "Rule turned"],
  ])("the switch of %s keeps focus when it is used from the keyboard", async (name, saved) => {
    const control = options.getByRole("switch", { name, exact: true });
    const wasOn = await control.isChecked();
    await control.focus();
    for (const isOn of [!wasOn, wasOn]) {
      await options.locator("#toast").evaluate((node) => (node.textContent = ""));
      await options.keyboard.press("Space");
      expect(await isFocused(control)).toBe(true);
      await toast(saved);
      await waitFor(() => isFocused(control), "the focus to stay");
      expect(await control.isChecked()).toBe(isOn);
    }
  });

  test("a second press while a change is being saved does nothing", async () => {
    const control = options.getByRole("switch", { name: "EasyList", exact: true });
    await control.evaluate((node) => {
      node.click();
      node.click();
    });
    await toast("EasyList turned off");
    expect(await control.isChecked()).toBe(false);
    await control.click();
    await toast("EasyList turned on");
    expect(await control.isChecked()).toBe(true);
  });

  test("Update now says when it is working and when it is done, and keeps focus", async () => {
    const button = options.locator("#update-lists");
    await button.focus();
    mirage.holdDownloads();
    await options.keyboard.press("Enter");
    await options.getByRole("button", { name: "Updating" }).waitFor();
    expect(await isFocused(button)).toBe(true);
    mirage.releaseDownloads();
    await toast("Up to date");
    await options.getByRole("button", { name: "Update now" }).waitFor();
    expect(await isFocused(button)).toBe(true);
  });

  test("Update now says when a list could not be downloaded", async () => {
    mirage.setServiceUp(false);
    await options.locator("#update-lists").click();
    await toast("Some lists could not be updated");
    mirage.setServiceUp(true);
    await options.locator("#update-lists").click();
    await toast("Up to date");
  });

  test("an added list shows its download without a reload, and goes when it is removed", async () => {
    await options.getByText("Add another list").click();
    await options.locator("#list-name").fill("Mine");
    await options.locator("#list-url").fill("https://lists.test/mine.txt");
    mirage.holdDownloads();
    await options.getByRole("button", { name: "Add list" }).click();
    const row = options.locator("#lists li", { hasText: "Mine" });
    await row.getByText("Not downloaded yet").waitFor();
    mirage.releaseDownloads();
    await row.getByText("Updated just now").waitFor();

    options.once("dialog", (dialog) => dialog.accept());
    await row.getByRole("button", { name: "Remove Mine" }).click();
    await row.waitFor({ state: "detached" });
    expect(await options.locator("#lists li").count()).toBeGreaterThan(0);
  });
});
