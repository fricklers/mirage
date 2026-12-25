import {
  createChangeMachine,
  describeProtection,
  onChoose,
  onStoredChange,
  send,
  siteFromUrl,
} from "./lib/ui.js";
import { coveringSite, isValidSite } from "./lib/site-policy.js";
import { compatibilityGroupFor } from "./lib/product-surfaces.js";

const $ = (id) => document.getElementById(id);
const sun = $("sun");
const cookieSwitch = $("cookie-switch");

const SITE_STATUS = { on: "Blocking ads", degraded: "Partly protected" };

async function openSettings() {
  await chrome.runtime.openOptionsPage();
  window.close();
}

$("settings").addEventListener("click", openSettings);
$("see-rules").addEventListener("click", openSettings);

const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
const site = siteFromUrl(tab?.url);
const changes = createChangeMachine();
let stats = await send("GET_STATS");

function view() {
  if (!stats.ok) {
    return { on: false, status: "Mirage is not responding", hint: "Close this and try again." };
  }
  const { status } = describeProtection(stats);
  if (!stats.active) {
    return { on: false, status, action: "Turn Mirage on" };
  }
  if (!site) return { on: true, status, hint: "Open a website to control it here." };
  const pausedFor = coveringSite(site, stats.allowlist);
  if (pausedFor) {
    return {
      on: false,
      status: pausedFor === site ? "Paused on this site" : `Paused for ${pausedFor}`,
      action: `Block ads on ${pausedFor === site ? "this site" : pausedFor}`,
    };
  }
  const group = compatibilityGroupFor(site, stats.compatibilityGroupsOff);
  if (group) {
    return {
      on: false,
      status: "Not blocking ads here",
      note: `Blocking could break this site, so Mirage holds back. It belongs to the group ${group.vendor}. Your own rules still apply.`,
      action: "Block ads on this whole group",
    };
  }
  return {
    on: true,
    status: SITE_STATUS[stats.protection.state] ?? status,
    ...(isValidSite(site)
      ? { action: "Pause on this site" }
      : { hint: "This address cannot be paused." }),
  };
}

function render() {
  const { on, status, note, hint, action } = view();
  document.body.dataset.state = on ? "on" : "off";
  $("site").textContent = site || "Mirage Ad Blocker";
  $("status").textContent = status;
  $("hint").textContent = action || hint;
  sun.disabled = !action;
  $("group-note").hidden = !note;
  $("group-note").textContent = note ?? "";
  const { problems, canRetry, hasUnusableRules } = stats.ok
    ? describeProtection(stats)
    : { problems: [] };
  $("retry").hidden = !canRetry;
  $("see-rules").hidden = !hasUnusableRules;
  $("problems").hidden = problems.length === 0;
  $("problem-list").replaceChildren(
    ...problems.map((problem) => {
      const item = document.createElement("li");
      item.textContent = problem;
      return item;
    }),
  );
  const cookiesFor = coveringSite(site, stats.cookieAllowlist);
  $("cookie-row").hidden = !stats.active || !(cookiesFor || isValidSite(site));
  cookieSwitch.checked = stats.ok && !cookiesFor;
  $("cookie-note").hidden = !cookiesFor || cookiesFor === site;
  $("cookie-note").textContent = `Turned off for ${cookiesFor}`;
  $("everywhere").hidden = !stats.active;
}

async function load() {
  stats = await send("GET_STATS");
  render();
}

async function change(type, payload) {
  const response = await send(type, payload);
  $("error").hidden = response.ok;
  $("error").textContent = response.ok ? "" : `Could not save that change: ${response.error}`;
  if (response.ok && site) $("reload").hidden = false;
  await load();
}

const onChange = (control, run) => onChoose(control, run, changes);

onChange(sun, () => {
  if (!stats.active) return change("SET_ACTIVE", { value: true });
  const pausedFor = coveringSite(site, stats.allowlist);
  if (pausedFor) return change("REMOVE_FROM_ALLOWLIST", { domain: pausedFor });
  const group = compatibilityGroupFor(site, stats.compatibilityGroupsOff);
  return group
    ? change("SET_COMPATIBILITY_GROUP_ACTIVE", { id: group.id, active: false })
    : change("ADD_TO_ALLOWLIST", { domain: site });
});

onChange(cookieSwitch, () => {
  const cookiesFor = coveringSite(site, stats.cookieAllowlist);
  return cookiesFor
    ? change("COOKIE_BLOCK_SITE", { domain: cookiesFor })
    : change("COOKIE_ALLOW_SITE", { domain: site });
});

onChange($("retry"), () => change("RETRY_PROTECTION"));

onChange($("everywhere"), () => change("SET_ACTIVE", { value: false }));

$("reload").addEventListener("click", async () => {
  await chrome.tabs.reload(tab.id);
  window.close();
});

render();
onStoredChange("protection", () => {
  if (changes.is("ready")) load();
});
