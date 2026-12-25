import { isValidSite, normalizeHostname } from "./site-policy.js";
import { createStateMachine } from "./state-machine.js";

export const CHANGE_TRANSITIONS = Object.freeze({
  ready: ["saving"],
  saving: ["ready"],
});

export async function send(type, payload = {}) {
  try {
    const response = await chrome.runtime.sendMessage({ ...payload, type });
    return response || { ok: false, error: "Mirage did not respond." };
  } catch (err) {
    console.warn(`[Mirage] ${type} failed:`, err);
    return { ok: false, error: "Mirage did not respond. Try again." };
  }
}

export function siteFromUrl(url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
  const hostname = normalizeHostname(parsed.hostname);
  const withoutWww = hostname.replace(/^www\./, "");
  return (isValidSite(withoutWww) ? withoutWww : hostname) || null;
}

const STATUS = Object.freeze({
  on: "Mirage is on",
  off: "Mirage is off",
  applying: "Mirage is updating",
});

export function describeProtection({
  active,
  protection: { state, problems, canRetry, unusableRules },
}) {
  if (state !== "degraded") return { status: STATUS[state], problems: [] };
  return {
    status: active ? "Mirage is partly on" : "Mirage is not fully off",
    problems,
    canRetry,
    hasUnusableRules: unusableRules > 0,
  };
}

export function onStoredChange(key, callback) {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes[key]) callback();
  });
}

export function createChangeMachine() {
  return createStateMachine({
    name: "change",
    initial: "ready",
    transitions: CHANGE_TRANSITIONS,
    onEnter: ({ to, detail: control }) => control.setAttribute("aria-disabled", to === "saving"),
  });
}

export function onChoose(control, run, changes = createChangeMachine()) {
  control.addEventListener("click", async (event) => {
    if (changes.is("saving")) {
      event.preventDefault();
      return;
    }
    changes.moveTo("saving", control);
    try {
      await run();
    } finally {
      changes.moveTo("ready", control);
    }
  });
}

export function timeAgo(timestamp, now = Date.now()) {
  const minutes = Math.floor((now - timestamp) / 60000);
  if (minutes < 1) return "just now";
  const [count, unit] =
    minutes < 60
      ? [minutes, "minute"]
      : minutes < 1440
        ? [Math.floor(minutes / 60), "hour"]
        : [Math.floor(minutes / 1440), "day"];
  return `${count} ${unit}${count === 1 ? "" : "s"} ago`;
}

export function describeList(list, now = Date.now()) {
  const updated = list.lastSynced ? `Updated ${timeAgo(list.lastSynced, now)}` : null;
  if (list.syncStatus === "quarantined") {
    return {
      text: "The latest update looked wrong, so the previous one is in use.",
      problem: true,
    };
  }
  if (list.syncStatus === "using-cache") {
    return { text: "Could not update. The previous version is in use.", problem: true };
  }
  if (list.syncStatus === "failed") {
    return {
      text: list.builtIn
        ? "No usable copy yet. Mirage will try again."
        : "Could not download this list. Check the address or try again.",
      problem: true,
    };
  }
  return { text: updated || "Not downloaded yet", problem: false };
}
