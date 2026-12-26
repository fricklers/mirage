# AGENTS.md

Guidance for AI coding agents working in this repo.

## What this is

Mirage Ad Blocker is a Manifest V3 Chromium ad blocker. Vanilla JS, no build step, no TypeScript. Read [README.md](README.md) for the feature rundown and [CONTRIBUTING.md](CONTRIBUTING.md) for deeper style/process notes.

## Ground rules

- **No dependencies at runtime.** Only dev tooling (`playwright`, `simple-git-hooks`, `wrangler`). Don't add a framework, bundler, or runtime dep.
- **No build step.** The folder is the extension. Don't introduce TypeScript, JSX, or anything that needs transpilation.
- **Vanilla JS, ES modules.** The service worker loads as `"type": "module"` — `import` from `./lib/parser.js` is fine. Content scripts cannot be modules.
- **All persistent settings in `chrome.storage.local`.** The service worker is ephemeral; don't rely on in-memory state surviving restarts.
- **Inclusive language.** Use _allowlist_ / _blocklist_, _turn on_ / _turn off_, _primary_ / _replica_. Never _whitelist_ / _blacklist_ / _master_ / _slave_.

## Where things live

- `background.js`: registers the service worker's listeners and nothing else. The work is in `background/`, decisions without `chrome.*` in `lib/`.
- `background/messages.js`: answers every message. `background/list-sync.js`: which lists to download and when, one sync at a time. `background/list-download.js`: downloads and checks one list. `background/hiding-rules.js`: the hiding CSS and text rules of a frame. `background/badge.js`, `background/log.js`: the toolbar badge and logging.
- A list is downloaded only when it is due, was just added, or the user asks. Text with the same fingerprint is not compiled again, and rules are applied only when a list changed. `e2e/work.test.js` counts downloads, builds, rule updates, and writes; keep it exact.
- `lib/migrations.js`: the settings of a new install, and the migration of older ones.
- `background/settings.js`: `changeSettings(change, args)` is the only way to write a setting. It queues, reads the latest value, applies a pure change from `lib/settings.js`, writes it, and counts it in `settingsRevision`. Never call `chrome.storage.local.set` for a settings key. Never hold a value read before a download; merge into the stored one, as `mergeListSync()` does.
- `background/protection.js`: `applyProtection()` is the only code that changes DNR rules, the static ruleset, content script registrations, or the badge. It brings Chrome to the stored settings, takes the rule counts from calls that succeeded (it reads all rules back only when the record cannot be trusted or a call failed; `planApplying()` decides), and records it in `protection`. Call it after every settings change. The state table is in CONTRIBUTING.md; change it together with `lib/protection.js`.
- `lib/user-rules.js` builds the rules for product surfaces, paused sites, and custom rules. `lib/url-filter.js` turns a pattern into one Chrome accepts, or says what to change. `lib/rule-updates.js` applies a set of rules and leaves out the ones Chrome names.
- `lib/site-policy.js`: the only place that decides whether a site is covered by an entry (`coveringSite()`, itself or a parent domain, as Chrome does for `requestDomains`) and whether it can be an entry (`isValidSite()`). Never compare hostnames with `includes()` or `endsWith()` elsewhere.
- `lib/rule-priorities.js`: every DNR priority, lowest first: lists, compatibility exceptions, then the user's own rules and pauses. Never write a priority number elsewhere, except in `rules.json`, where it must stay below `compatibility`.
- `lib/product-surfaces.js`: compatibility groups. Read them through `compatibilityDomains()` or `compatibilityGroupFor()` with the stored `compatibilityGroupsOff`, so a group the user turned off has no effect.
- `lib/filter-list-state.js`: list cache, list status, totals, and the merge after a sync. The status table is in `docs/filter-lists.md`; change both together.
- `lib/parser.js`: pure, side-effect-free ABP parser + domain/URL validators. **Put new pure utilities here, not in `background/`.**
- `content/`: every content script. Scripts in one registration share an isolated world and the `mirageContent` namespace; load order is `CONSENT_SCRIPT_FILES` in `lib/content-scripts.js`. MAIN-world files are self-contained and leave no global in the page.
- `content/anti-adblock.js`: MAIN-world script. Anti-adblock API patches. It has nothing to do with cookies, so a cookie exception must not turn it off. How it answers requests is in CONTRIBUTING.md.
- `content/youtube-ads.js`: MAIN-world script for YouTube and its embeds only. Removes the ad entries from the video data before the player reads it, and on `/watch` loads a video with planned ads once more without them, because YouTube holds it back otherwise. It holds its own copy of the state machine, since MAIN-world files are self-contained. Add a field to `AD_FIELDS` only after seeing it carry ads on the live site. How it works is in CONTRIBUTING.md.
- `content/consent-*.js`: ISOLATED-world scripts that decline cookie banners. `consent-selectors.js` is the only place to edit banner selectors; run `bun run consent:css` afterwards to rewrite `cookie-banners.css`. `consent-lifecycle.js` is the one state machine that owns the page: act only from `rejecting`, take at most one reject action, and end in `rejected`, `hidden`, `unsupported`, or `absent`. The table is in CONTRIBUTING.md; change both together.
- Consent rules: search the whole page once, in `startTracking()`, then follow mutations. Never search it with `CONSENT_CONTAINER_SELECTOR` or a selector built from it. Never write consent records into a site's storage. Never choose anything with payment wording. Change a consent switch, or count it as off, only when `isPurposeName()` understands every word of each of its names (`aria-labelledby`, `aria-label`, labels, own text, and all visible text of its row, or the text beside it when it shares its parent with other switches). Leave one out as necessary only when it is on and `isNecessaryName()` understands them all. Any other switch that is not locked reads `unknown`, and nothing is saved. Never turn a switch on. A prompt `cookie-banners.css` hides must end `rejected` or `hidden`, with scrolling restored.
- `background/consent-api.js`: calls the reject function of one consent platform in the page's MAIN world, once, when the lifecycle asks. It leaves nothing behind in the page.
- Every lifecycle is a machine built with `lib/state-machine.js`; never encode a phase in a flag, a string, or a nullable value. The table of all machines is in CONTRIBUTING.md; add yours. `content/state-machine.js`: copy of `lib/state-machine.js` for content scripts. A unit test keeps every copy identical.
- `lib/content-scripts.js` decides what is registered, `background/content-scripts.js` makes Chrome's registrations match it exactly. A registration can only match a frame's own address; decide by the page wherever the service worker is asked. The table is in CONTRIBUTING.md. Never put a signal in the page to work around this.
- `content/sourcepoint-frame.js`: ISOLATED-world script for Sourcepoint consent iframes. Uses reject choices only and does nothing when rejecting costs money; type 11 is "accept" and must never be used. It asks the service worker first (`GET_CONSENT_HANDLING`) and does nothing without a yes.
- `popup.*`, `options.*`: extension UI. `theme.css` holds the shared colors, the sun button, and switches; `lib/ui.js` holds shared helpers. A control that saves uses `onChoose()`, and rows are updated in place, so the focus stays where it is; never rebuild a list or turn a control off while it saves. Use the sun color only for the sun.
- The mirageblocker.com site is a separate repo, `mirage-website`. Its colors and sun repeat `theme.css`; change both together.
- `rules.json` — static `declarativeNetRequest` rules. IDs must be `< 2000` (validated by `bun run validate`). Dynamic rule IDs: 2000–4999 user, 5000+ filter-list; quota constants live in `lib/dnr-limits.js`.
- `lib/network-filters.js`: ABP network filter to DNR compiler. Never drop part of a filter: `return skip(reason)` for anything whose scope DNR cannot preserve. The rule is at the top of `docs/filter-lists.md`.
- `lib/cosmetic-filters.js`: element-hiding compiler and matcher. Selectors come from the network, so reject anything that could escape its CSS rule. `content/cosmetic.js` asks the service worker for the frame's CSS and text-rule plans.
- `lib/procedural-filters.js`: compiles text-based hiding rules (`:has-text()`) into plain-data plans that `content/cosmetic.js` runs. Return `null` for any operator it does not support.
- `lib/filter-rules.js` — managed DNR generation: packs domains 1,000 per rule, then fits scoped rules in the remaining budget, exceptions first. Product-surface compatibility uses separate high-priority allow rules; don't duplicate the full exception set into every managed rule.
- `lib/managed-lists.js`: built-in list URLs, minimum sizes, attribution, and licensing. Keep `THIRD_PARTY_NOTICES.md` aligned with it.
- `lib/public-suffixes.js`: generated by `bun run suffixes:update`; never edit it. Read it through `isPublicSuffix()`.
- `lib/list-updates.js`: list parsing and the update safety check, shared by the extension and the publish job so they cannot drift.
- `tests/` — `bun:test` unit tests for `lib/`.
- `e2e/`: browser tests that load the extension in Chromium against local fixture sites and a local list server. The harness refuses every other address; keep it that way. Files run in parallel. In a `describe.concurrent`, a test that changes settings must be `test.serial`. Tests that measure CPU time go in `e2e/cpu.test.js`, which runs alone.
- `scripts/`: `validate.mjs` (manifest + rules parser) and `zip.mjs` (release packaging). `release-files.mjs` lists every shipped file; add new runtime files there. `check-lockfile.mjs` refuses a `bun.lock` that an older Bun damaged, as Dependabot does. `check-version.mjs`, `check-release.mjs`, and `publish-release.mjs` guard releases and must fail when they cannot tell. `publish-lists.mjs` prepares and verifies the hosted lists, `rollback-lists.mjs` prepares older ones; see `docs/filter-lists.md`.

## Commands you will run

```bash
bun install      # install dev deps + activate the pre-push git hook
bun run test    # unit tests
bun run test:e2e # browser tests; run `bunx playwright install chromium` once first
bun run lint     # bun lint
bun run format   # bun fmt (write)
bun run audit    # check dev tooling for known vulnerabilities
bun run check    # lint + format:check + validate + version:check + lockfile:check + audit + test — same as pre-push; CI also runs test:e2e
bun run release:bump -- patch # bump manifest/package/changelog deliberately (patch|minor|major)
bun run zip      # build dist/mirage-<version>.zip
```

**Always run `bun run check` before declaring a task done.** If you modify `background.js`, `background/`, `lib/parser.js`, UI code, or `manifest.json`, run it.
**Every PR that changes shipped code must raise the version.** CI fails otherwise. Add a changelog line under `[Unreleased]`, then run `bun run release:bump -- patch` for fixes or `minor` for features, in the same PR. Docs, tests, and workflow changes need no bump. Use the script for release metadata; don't hand-edit version numbers unless you are fixing that script.

## Message-passing contract

Messages from the popup, the settings page, and content scripts to the service worker are `{ type: "MESSAGE_TYPE", ...payload }`. Handlers in `background/messages.js` respond with `{ ok: true, ... }` or `{ ok: false, error: string }`.

Known message types:

- `GET_STATS`, `GET_OVERVIEW`
- `SET_ACTIVE`
- `RETRY_PROTECTION`: applies everything again, also when nothing changed, and downloads the lists when an active one has no usable copy
- `ADD_TO_ALLOWLIST`, `REMOVE_FROM_ALLOWLIST`
- `COOKIE_ALLOW_SITE`, `COOKIE_BLOCK_SITE`
- `SET_COMPATIBILITY_GROUP_ACTIVE` (`id`, `active`): `active: true` means ads are left alone on that group
- `APPLY_COSMETIC_FILTERS`: from `content/cosmetic.js`
- `GET_CONSENT_HANDLING`: from `content/sourcepoint-frame.js`, before it acts. Answers `{ ok: true, handle: boolean }` for the top-level site of the sender's tab
- `CONSENT_API_REJECT` (`platform`): from the consent lifecycle in a tab's top frame only. The platform must be in `CONSENT_API_PLATFORMS`. Answers `{ ok: true, called: boolean }`
- `SYNC_FILTER_LISTS` (`id`, optional): downloads the active built-in lists, or one list. Answers when the lists are checked and applied
- `GET_FILTER_LISTS`, `SET_FILTER_LIST_ACTIVE`, `ADD_FILTER_LIST`, `REMOVE_FILTER_LIST`
- `GET_CUSTOM_RULES`, `ADD_CUSTOM_RULE`, `SET_CUSTOM_RULE_ACTIVE`, `DELETE_CUSTOM_RULE`

Every message that changes a setting, and `RETRY_PROTECTION`, also answers with `protection: { state, problems, canRetry, unusableRules }`; so do `GET_STATS` and `GET_OVERVIEW`. `GET_CUSTOM_RULES` adds `invalid`, a reason, to a rule that cannot be used.

The steps for a new type are in CONTRIBUTING.md, under "Message passing".

## Storage-key contract

Canonical keys in `chrome.storage.local`:

- `active` (bool)
- `allowlist` (string[]) — per-site ad-blocking opt-out
- `cookieAllowlist` (string[]) — per-site cookie-banner opt-out
- `compatibilityGroupsOff` (string[]): ids from `PRODUCT_SURFACE_EXCEPTIONS` that the user turned off, so ads are blocked there. Missing or empty means every group is on. Unknown ids are ignored. Written by `setCompatibilityGroupActive`, which touches `userRules` and `scripts`
- `customRules` (object[])
- `filterListsConfig` (object[]), `filterListCache` (object; the `fingerprint` of an entry covers its text and the version of Mirage that compiled it), `cosmeticIndex` (object, derived from the cache so a waking service worker can read it alone). DNR rule objects are derived from the cache and must not be duplicated in storage.
- `settingsRevision` (number): goes up with every settings change. `partRevisions` (object): its value at the last change to each part, `staticRules`, `userRules`, `listRules`, `hidingRules` (`cosmeticIndex`), and `scripts`. Missing means 0. Each change in `lib/settings.js` names its parts in `touches`; name every part it can affect and no other.
- `protection` (object): what was applied, written only by `background/protection.js`. `state` (`off`, `applying`, `on`, `degraded`), `revision` (the one applied, `null` when unknown), `revisions` (the one applied for each part, `null` when it is missing), `problems` (string[], shown to the user), `canRetry` (whether another attempt can help), `unusableRules` (number of active custom rules that cannot be used), `invalidRules` (`{ id, reason }[]`), `rejectedListRules` (number), `missingLists` (names of active lists without a usable copy), `applied` (what Chrome has: `staticRules`, `userRules`, `listRules`, `hidingRules` (whether `cosmeticIndex` is stored), `scripts`), `checkedAt`. Missing means never applied. Settings are the wish and `protection` is the fact: never show `active` as if it were the state.
- Legacy stats keys (`blockedCount`, `blockedToday`, `lastResetDay`, `dailyHistory`, `recentBlocks`, `lastMatchedCheck`), list totals (`filterListsLastSync`, `filterListDomainCount`, `filterListNetworkRuleCount`, `filterListCosmeticCount`), and update-service keys (`managedManifestGeneratedAt`, `updateServiceBaseUrl`) are removed during migration. Do not reintroduce `declarativeNetRequestFeedback` or request-history storage for production builds.

Legacy `whitelist` is migrated to `allowlist` on update (`migration` in `lib/migrations.js`, run through `changeSettings()`). Don't reintroduce it.

## What _not_ to do

- Don't add runtime dependencies. If you think you need lodash, write the three lines.
- Don't convert to TypeScript or introduce a bundler.
- Don't use `webRequest` for blocking — `declarativeNetRequest` only.
- Don't fetch code from the network at runtime — Chrome Web Store bans it, and the CSP blocks it. Filter-list _text_ fetches are fine; executing remote code is not.
- Don't swallow errors with empty catches in non-defensive code. Use `logErr(context, err)` in the service worker and the `send()` helper in UI scripts. Empty catches in `content/` are intentional resilience against third-party JS and can stay.
- Don't hand-edit `rules.json` IDs. The `validate` script enforces `< 2000` and uniqueness.
- Don't raise managed-list coverage without preserving capacity for product safeguards, the site allowlist, and custom rules. `minimum_chrome_version` is declared in `lib/dnr-limits.js` and checked against the manifest. It is 123: the safe dynamic-rule quota needs 121, `light-dark()` in `theme.css` needs 123.
- Don't touch git config or force-push.

## Testing scope

Pure functions in `lib/` must have `bun:test` coverage. Code that talks to `chrome.*` is covered by the browser tests in `e2e/`, which run the real extension in Chromium. Run `bun run test:e2e` when you change the service worker, a content script, the popup, or the options page, and add a case for new behaviour. Check real sites by hand as described in the "Testing changes manually" section of CONTRIBUTING.md.

If you add a new pure utility, put it in `lib/` with a matching test. Don't stub `chrome.*` to test the service worker directly: the boundary between pure logic (testable) and side-effectful wiring (browser tested) is deliberate.
