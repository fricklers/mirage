import { buildContentScripts } from "../lib/content-scripts.js";
import { logErr } from "./log.js";

export async function syncContentScripts(settings) {
  const wanted = buildContentScripts(settings);
  const wantedIds = new Set(wanted.map(({ id }) => id));
  const registered = await chrome.scripting.getRegisteredContentScripts();
  const registeredIds = new Set(registered.map(({ id }) => id));

  const stale = [...registeredIds].filter((id) => !wantedIds.has(id));
  if (stale.length > 0) await chrome.scripting.unregisterContentScripts({ ids: stale });

  const missing = wanted.filter(({ id }) => !registeredIds.has(id));
  const existing = wanted.filter(({ id }) => registeredIds.has(id));
  if (missing.length > 0) await chrome.scripting.registerContentScripts(missing);
  if (existing.length > 0) await update(existing);
  return wanted;
}

async function update(scripts) {
  try {
    await chrome.scripting.updateContentScripts(scripts);
  } catch (err) {
    logErr("updateContentScripts (registering again)", err);
    await chrome.scripting.unregisterContentScripts({ ids: scripts.map(({ id }) => id) });
    await chrome.scripting.registerContentScripts(scripts);
  }
}
