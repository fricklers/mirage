import { createQueue } from "../lib/queue.js";
import { nextRevisions } from "../lib/settings.js";

const enqueue = createQueue();

export function changeSettings(change, args = {}) {
  return enqueue(() => apply(change, args));
}

async function apply({ keys, touches, reduce }, args) {
  const stored = await chrome.storage.local.get(
    keys && [...keys, "settingsRevision", "partRevisions"],
  );
  const {
    error,
    patch,
    remove = [],
    result = {},
    touches: touched = touches,
  } = reduce(stored, args);
  if (error) return { ok: false, error };
  const revisions = touched.length > 0 ? nextRevisions(stored, touched) : {};
  if (patch) await chrome.storage.local.set({ ...patch, ...revisions });
  if (remove.length > 0) await chrome.storage.local.remove(remove);
  return { ok: true, ...result };
}
