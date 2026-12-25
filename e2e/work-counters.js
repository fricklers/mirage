const CUSTOM_LISTS_ORIGIN = "https://lists.test";
const LIST_SERVER_ORIGIN = "http://list-server.invalid";

const nothingDone = () => ({
  downloads: 0,
  userRuleBuilds: 0,
  ruleBuilds: 0,
  hidingBuilds: 0,
  ruleUpdates: 0,
  writes: [],
});

globalThis.mirageWork = nothingDone();
globalThis.resetMirageWork = () => {
  globalThis.mirageWork = nothingDone();
};

const { fetch } = globalThis;
globalThis.fetch = (url, options) => {
  globalThis.mirageWork.downloads++;
  return fetch(url.replace(CUSTOM_LISTS_ORIGIN, LIST_SERVER_ORIGIN), options);
};

const { declarativeNetRequest, storage } = chrome;
const updateDynamicRules = declarativeNetRequest.updateDynamicRules.bind(declarativeNetRequest);
declarativeNetRequest.updateDynamicRules = (change) => {
  globalThis.mirageWork.ruleUpdates++;
  return updateDynamicRules(change);
};

const set = storage.local.set.bind(storage.local);
storage.local.set = (items) => {
  globalThis.mirageWork.writes.push(...Object.keys(items));
  return set(items);
};
