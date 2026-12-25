import { MANAGED_FILTER_LISTS } from "./managed-lists.js";
import { PARTS } from "./protection.js";

// ─── Built-in filter lists ──────────────────────────────────────────────────
// Built-ins are unmodified upstream lists served from Mirage's mirror, which
// spares the upstream servers. Updates pass a safety check before they apply.

const BUILT_IN_FILTER_LISTS = MANAGED_FILTER_LISTS.map((list) => ({
  ...list,
  active: true,
  builtIn: true,
  managedBy: "mirage",
  syncStatus: "never-synced",
}));

const DEFAULT_SETTINGS = {
  active: true,
  allowlist: [],
  customRules: [],
  cookieAllowlist: [],
  compatibilityGroupsOff: [],
  filterListsConfig: BUILT_IN_FILTER_LISTS.map((l) => ({
    ...l,
    lastSynced: null,
    domainCount: 0,
    createdAt: new Date().toISOString(),
  })),
  filterListCache: {},
};

// Returns true when `value` is shape-compatible with `defaultVal`. Used by
// migrateStorage to decide whether a stored entry is safe to keep or needs to
// be reset to its default (e.g. allowlist stored as a string after a corrupted
// write from an older build or an extension conflict).
function matchesDefaultShape(value, defaultVal) {
  if (Array.isArray(defaultVal)) return Array.isArray(value);
  if (typeof defaultVal === "boolean") return typeof value === "boolean";
  return true;
}

export const installDefaults = {
  keys: [],
  touches: PARTS,
  reduce: () => ({ patch: DEFAULT_SETTINGS }),
};
export const migration = { keys: null, touches: PARTS, reduce: migrateStorage };

function migrateStorage(existing) {
  const patch = {};
  const remove = [];

  // Rename legacy `whitelist` → `allowlist` (pre-2.0.0 storage shape).
  // Only copy when `allowlist` has never been set — an empty array means the
  // user explicitly cleared it and we should respect that.
  if (Array.isArray(existing.whitelist)) {
    if (!Array.isArray(existing.allowlist)) {
      patch.allowlist = existing.whitelist;
    }
    remove.push("whitelist");
  }

  for (const key of [
    "blockedCount",
    "blockedToday",
    "lastResetDay",
    "dailyHistory",
    "recentBlocks",
    "lastMatchedCheck",
    "filterListRules",
    "managedManifestGeneratedAt",
    "updateServiceBaseUrl",
    "filterListsLastSync",
    "filterListDomainCount",
    "filterListNetworkRuleCount",
    "filterListCosmeticCount",
  ]) {
    if (existing[key] !== undefined) remove.push(key);
  }

  for (const [key, defaultVal] of Object.entries(DEFAULT_SETTINGS)) {
    if (patch[key] !== undefined) continue;
    if (existing[key] === undefined) {
      patch[key] = defaultVal;
    } else if (!matchesDefaultShape(existing[key], defaultVal)) {
      console.warn(
        `[Mirage] Resetting corrupted storage key "${key}" (was ${typeof existing[key]})`,
      );
      patch[key] = defaultVal;
    }
  }

  // Custom lists have generated IDs, even if they use the same source URL.
  const retiredId = "peter-lowe";
  if (Object.hasOwn(existing.filterListCache ?? {}, retiredId)) {
    const { [retiredId]: _removed, ...cache } = existing.filterListCache;
    patch.filterListCache = cache;
  }

  // Ensure built-in lists are present and their source metadata stays current
  // after updates, without clobbering user-controlled active state.
  if (Array.isArray(existing.filterListsConfig)) {
    const kept = existing.filterListsConfig.filter((list) => list?.id !== retiredId);
    let changed = kept.length !== existing.filterListsConfig.length;
    const builtInsById = new Map(BUILT_IN_FILTER_LISTS.map((l) => [l.id, l]));
    const nextConfig = kept.map((list) => {
      const builtIn = builtInsById.get(list?.id);
      if (!builtIn) return list;
      const next = {
        ...list,
        name: builtIn.name,
        url: builtIn.url,
        sourceUrl: builtIn.sourceUrl,
        description: builtIn.description,
        category: builtIn.category,
        builtIn: true,
        managedBy: builtIn.managedBy,
      };
      changed ||= [
        "name",
        "url",
        "sourceUrl",
        "description",
        "category",
        "builtIn",
        "managedBy",
      ].some((key) => list?.[key] !== next[key]);
      return next;
    });
    const haveIds = new Set(nextConfig.map((l) => l.id));
    const missing = BUILT_IN_FILTER_LISTS.filter((l) => !haveIds.has(l.id));
    if (missing.length > 0) changed = true;
    if (changed)
      patch.filterListsConfig = nextConfig.concat(
        missing.map((l) => ({
          ...l,
          lastSynced: null,
          domainCount: 0,
          createdAt: new Date().toISOString(),
        })),
      );
  }

  return Object.keys(patch).length > 0 ? { patch, remove } : { remove };
}
