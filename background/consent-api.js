import { httpHostname } from "../lib/parser.js";
import { coveringSite } from "../lib/site-policy.js";
import { logErr } from "./log.js";

export const CONSENT_API_PLATFORMS = Object.freeze([
  "onetrust",
  "cookiebot",
  "quantcast",
  "didomi",
  "osano",
  "klaro",
  "iubenda",
  "sourcepoint",
  "civic",
]);

export async function rejectThroughConsentApi(platform, sender) {
  if (!CONSENT_API_PLATFORMS.includes(platform)) {
    return { ok: false, error: "unknown consent platform" };
  }
  const isTopFrame = sender.id === chrome.runtime.id && sender.tab && sender.frameId === 0;
  if (!isTopFrame || !sender.documentId || !/^https?:/.test(sender.url || "")) {
    return { ok: false, error: "not a page's top frame" };
  }
  try {
    const [injection] = await chrome.scripting.executeScript({
      target: { tabId: sender.tab.id, documentIds: [sender.documentId] },
      world: "MAIN",
      func: callRejectApi,
      args: [platform],
    });
    return { ok: true, called: injection?.result === true };
  } catch (err) {
    logErr("rejectThroughConsentApi", err);
    return { ok: false, error: "the page could not be reached" };
  }
}

async function callRejectApi(platform) {
  const TCF_ANSWER_MS = 1000;
  const page = window;

  const call = (path, ...args) => {
    const names = path.split(".");
    const method = names.pop();
    const owner = names.reduce((value, name) => value?.[name], page);
    if (typeof owner?.[method] !== "function") return false;
    owner[method](...args);
    return true;
  };

  const rejectThroughTcf = () =>
    new Promise((resolve) => {
      const answer = (_data, success) => resolve(success === true);
      if (!call("__tcfapi", "postCustomConsent", 2, answer, [], [], [])) resolve(false);
      setTimeout(resolve, TCF_ANSWER_MS, false);
    });

  const rejectDidomi = () => {
    const none = { enabled: [], disabled: ["*"] };
    const nothing = { consent: none, legitimate_interest: none };
    return (
      call("Didomi.setUserDisagreeToAll") ||
      call("Didomi.setUserStatus", { purposes: nothing, vendors: nothing })
    );
  };

  const rejectKlaro = () => {
    const manager = page.klaro?.getManager?.();
    if (typeof manager?.saveAndApplyConsents !== "function") return false;
    manager.changeAll?.(false);
    manager.saveAndApplyConsents();
    return true;
  };

  const rejectOneTrust = () => {
    if (!call("OneTrust.RejectAll")) return call("Optanon.RejectAll");
    call("OneTrust.Close");
    return true;
  };

  const rejectCookiebot = () => {
    if (call("Cookiebot.decline")) return true;
    if (!call("Cookiebot.submitCustomConsent", false, false, false)) return false;
    call("Cookiebot.hide");
    return true;
  };

  const actions = {
    onetrust: rejectOneTrust,
    cookiebot: rejectCookiebot,
    quantcast: async () => (await rejectThroughTcf()) || call("__cmpConsent", "rejectAll"),
    didomi: rejectDidomi,
    osano: () => call("Osano.cm.denyAll"),
    klaro: rejectKlaro,
    iubenda: () => call("_iub.cs.api.rejectAll"),
    sourcepoint: async () => call("_sp_.gdpr.rejectAll") || rejectThroughTcf(),
    civic: () => call("CookieControl.rejectAll"),
  };

  try {
    return await actions[platform]();
  } catch {
    return false;
  }
}

export async function handlesConsent(sender) {
  const pageHost = httpHostname(sender.tab?.url);
  if (!pageHost) return { ok: false, error: "not a page in a tab" };
  const { active, cookieAllowlist } = await chrome.storage.local.get(["active", "cookieAllowlist"]);
  return { ok: true, handle: active !== false && !coveringSite(pageHost, cookieAllowlist) };
}
