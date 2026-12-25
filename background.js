// Mirage Background Service Worker (Manifest V3)
// Handles dynamic rule management, CSS injection, coverage status,
// filter-list sync, and user-defined custom rules. All persistent state
// lives in chrome.storage.local. Built-in lists come from Mirage's mirror;
// browsing data never leaves the browser.

import { forgetCosmeticMatcher } from "./background/hiding-rules.js";
import {
  scheduleFilterSync,
  syncBuiltInLists,
  syncDueLists,
  syncOnAlarm,
} from "./background/list-sync.js";
import { LOG_TAG, fireAndForget, logErr } from "./background/log.js";
import { handleMessage } from "./background/messages.js";
import { applyProtection, verifyProtection } from "./background/protection.js";
import { changeSettings } from "./background/settings.js";
import { installDefaults, migration } from "./lib/migrations.js";

// ─── Initialization ──────────────────────────────────────────────────────────

chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  try {
    if (reason === "install") {
      await changeSettings(installDefaults);
      console.log(`${LOG_TAG} Installed. Protection active.`);
    } else if (reason === "update") {
      await changeSettings(migration);
    }
    if (reason !== "install" && reason !== "update") return;
    await applyProtection({ force: true });
    scheduleFilterSync();
    fireAndForget(
      reason === "install" ? syncDueLists() : syncBuiltInLists(),
      `${reason} list sync`,
    );
  } catch (err) {
    logErr("onInstalled", err);
  }
});

chrome.runtime.onStartup.addListener(async () => {
  try {
    await changeSettings(migration);
    // Reconcile DNR with storage — if we were killed between the previous
    // session's storage write and DNR update, storage won the race and DNR
    // needs to catch up. Idempotent when they already agree.
    await verifyProtection();
    scheduleFilterSync();
    await syncDueLists();
  } catch (err) {
    logErr("onStartup", err);
  }
});

chrome.alarms.onAlarm.addListener(syncOnAlarm);

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.cosmeticIndex) forgetCosmeticMatcher();
});

chrome.runtime.onMessage.addListener(handleMessage);
// External messaging is blocked by default in MV3 (no `externally_connectable`).

async function resume() {
  const { state } = await applyProtection();
  if (state === "applying") await syncDueLists();
}

fireAndForget(resume(), "worker start");
