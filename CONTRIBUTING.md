# Contributing to Mirage Ad Blocker

Thanks for taking the time. The best way to help is to [open an issue](https://github.com/fricklers/mirage/issues/new/choose): a bug, a site that breaks, or a feature idea. Only collaborators can open pull requests for now.

This file covers setup, how the code works, and how to structure a change.

## Setup

```bash
bun install
```

There is no build step. Load the repo folder as an unpacked extension in Chrome (`chrome://extensions` → Developer mode → Load unpacked).

## Commands you'll run often

| Command                   | What it does                                                                   |
| ------------------------- | ------------------------------------------------------------------------------ |
| `bun run lint`            | bun lint over the source                                                       |
| `bun run lint:fix`        | bun lint auto-fix pass                                                         |
| `bun run format`          | bun fmt (write)                                                                |
| `bun run format:check`    | bun fmt (check only), what CI runs                                             |
| `bun run validate`        | check manifest.json, rules.json, and the consent selectors                     |
| `bun run suffixes:update` | rewrite `lib/public-suffixes.js` from the Public Suffix List                   |
| `bun run consent:css`     | rewrite `cookie-banners.css` from the consent selector list                    |
| `bun run version:check`   | fail if shipped files changed without a higher version                         |
| `bun run lockfile:check`  | fail if an older Bun damaged `bun.lock`, as Dependabot does                    |
| `bun run audit`           | check dev tooling for known vulnerabilities                                    |
| `bun run test`            | run the unit test suite                                                        |
| `bun run test:e2e`        | run the extension in Chromium against local fixtures                           |
| `bun run test:watch`      | tests in watch mode                                                            |
| `bun run test:coverage`   | tests with coverage output                                                     |
| `bun run check`           | lint + format:check + validate + version:check + lockfile:check + audit + test |
| `bun run release:bump`    | bump release metadata (`patch`, `minor`, or `major`)                           |
| `bun run release:check`   | fail unless this commit is on `main` and its versions agree                    |
| `bun run lists:prepare`   | download and safety-check the built-in lists                                   |
| `bun run lists:rollback`  | prepare older published lists; used by the rollback workflow                   |
| `bun run lists:check`     | check that Chromium accepts the prepared lists                                 |
| `bun run zip`             | build `dist/mirage-<version>.zip`                                              |

`bun install` registers a `pre-push` git hook that runs `bun run check` — CI runs the same checks plus the browser tests. In an emergency you can bypass it with `SKIP_SIMPLE_GIT_HOOKS=1 git push`, but please don't make a habit of it.

Run `bun run check` before opening a PR. If you changed the service worker, a content script, the popup, or
the options page, also run `bun run test:e2e`. It needs Chromium once: `bunx playwright install chromium`.

## How the codebase is laid out

- `background.js`: registers the service worker's listeners. Loaded as an ES module so it can import the rest.
- `background/messages.js`: answers every message.
- `background/list-sync.js`, `background/list-download.js`: which lists to download and when, and downloading and checking one.
- `background/hiding-rules.js`: the hiding CSS and text rules of a frame.
- `lib/migrations.js`: the settings of a new install, and the migration of older ones.
- `lib/queue.js`: runs tasks one after the other. Settings, rules, and list downloads each have a queue.
- `background/settings.js`, `lib/settings.js`: the one queue every settings change goes through, and the changes themselves.
- `background/protection.js`, `lib/protection.js`: brings Chrome to the stored settings, checks the result, and records it.
- `lib/user-rules.js`, `lib/url-filter.js`, `lib/rule-updates.js`: rules for paused sites and custom rules, patterns Chrome accepts, and applying rules when Chrome refuses some.
- `lib/site-policy.js`: which entry of a site list covers a hostname, and which addresses can be an entry. Domain names, `localhost`, and IP addresses can; other single names such as `intranet` cannot, because `com` would then cover every `.com` site.
- `lib/filter-list-state.js`: the list cache and the merge after a sync.
- `lib/dnr-limits.js`: the minimum Chrome version, the dynamic-rule budget, and reserved capacity.
- `lib/filter-rules.js` — managed DNR rule generation: packs domains and fits scoped rules into the budget.
- `lib/network-filters.js` — compiles ABP network filters scoped by path, resource type, party, or site into DNR rules.
- `lib/cosmetic-filters.js` — compiles element-hiding rules and builds the CSS for a hostname. Rejects selectors that could escape their CSS rule.
- `lib/procedural-filters.js`: compiles text-based hiding rules (`:has-text()`) into plans the content script runs.
- `lib/managed-lists.js`: built-in list URLs, attribution, and licensing.
- `lib/list-updates.js`: list parsing and the update safety check, shared with the publish job.
- `lib/parser.js` — pure utilities (ABP filter-list parser, domain/URL validators). Testable in isolation.
- `lib/product-surfaces.js`: the compatibility groups, where Mirage leaves ads alone.
- `lib/rule-priorities.js`: which kind of rule wins; see [below](#which-rule-wins).
- `background/badge.js`, `background/log.js`: the toolbar badge and logging.
- `lib/state-machine.js`: the state machine helper. `content/state-machine.js` is a copy, kept identical by a test.
- `lib/content-scripts.js`: which content scripts run where. `background/content-scripts.js` applies it.
- `content/anti-adblock.js`: MAIN-world script. Anti-adblock API patches (fetch/XHR/getComputedStyle/storage).
- `background/consent-api.js`: calls the reject function of a consent platform in the page when the lifecycle asks.
- `content/youtube-ads.js`: MAIN-world script for YouTube and its embeds. Removes the ad entries from the video data.
- `content/consent-*.js`: ISOLATED-world scripts. Selectors, labels, platforms, detection, tracking, actions, the preferences flow, and the lifecycle, in load order.
- `content/cosmetic.js`: ISOLATED-world script. Requests hiding CSS and runs text-based rules.
- `content/sourcepoint-frame.js`: rejects consent inside Sourcepoint iframes.
- `popup.*` — toolbar popup UI.
- `options.*` — settings page.
- `theme.css`, `lib/ui.js` — styles and helpers shared by the popup and settings page.
- `rules.json` — static `declarativeNetRequest` rules (IDs 1–1999). Dynamic rules use IDs 2000–4999 for user/safeguard rules and 5000+ for filter-list rules; count limits live in `lib/dnr-limits.js`.
- `tests/` — unit tests for `lib/`. Run with `bun run test`.
- `e2e/`: browser tests against local fixture sites. Run with `bun run test:e2e`. `e2e/harness.js` maps every site on port 80 to a server on this machine and refuses every other address, so a test never reaches the internet. The files run at the same time, each with its own browser, and the tests in a `describe.concurrent` share one. Tests there mostly wait for timers, so waiting together costs nothing. A test that changes settings must be `test.serial`, and one that measures CPU time belongs in `e2e/cpu.test.js`, which runs alone afterwards.

## How settings reach Chrome

What the user wants (`active`, the lists, sites, and rules) and what Chrome has are stored apart. `changeSettings()` writes a wish and raises `settingsRevision`. `applyProtection()` makes Chrome match, asks Chrome what it has, and writes the answer to `protection`. The popup, Settings, and the badge show `protection`.

| State      | Meaning                                                                | Badge     | May move to             |
| ---------- | ---------------------------------------------------------------------- | --------- | ----------------------- |
| `off`      | Mirage is off and Chrome has none of its rules or scripts              | `OFF`     | `applying`              |
| `applying` | Work, or the first list download, is not finished; also with no record | unchanged | `off`, `on`, `degraded` |
| `on`       | Chrome reports everything the settings ask for                         | none      | `applying`              |
| `degraded` | Something is missing, or could not be turned off; `problems` says what | `!`       | `applying`              |

The browser can stop the worker at any moment, so the machine is rebuilt from the stored record each time. When the worker starts and finds `applying`, or a `revision` that is not `settingsRevision`, it applies the settings again. Installs from before the record have neither key and take the same path.

`planApplying()` in `lib/protection.js` decides what one run does. Reading or updating network rules takes 150 ms or more with the real lists, so a run does only what the change can affect:

| Change                                                         | Applied                                                    | Installed rules read back |
| -------------------------------------------------------------- | ---------------------------------------------------------- | ------------------------- |
| Cookie exception                                               | scripts                                                    | no                        |
| Turn a compatibility group on or off                           | user rules, scripts                                        | no                        |
| Pause or resume a site                                         | user rules, scripts                                        | no                        |
| Add, switch, or remove a custom rule                           | user rules                                                 | no                        |
| Turn Mirage on or off                                          | all but hiding rules                                       | no                        |
| Add, switch, remove, or update a list                          | list rules, hiding rules                                   | no                        |
| Refresh that finds nothing new                                 | nothing                                                    | no                        |
| Browser start                                                  | nothing, or everything when Chrome differs from the record | yes                       |
| Install, update, **Try again**, unfinished or unexplained work | everything                                                 | yes                       |

- `updateDynamicRules` does all of a call or none of it, so a call that succeeded says what is installed. When a call fails without naming a rule, the installed rules are read back in that run too. The static ruleset, the scripts, and whether `cosmeticIndex` is stored are read every time. If one of them is gone although the change did not touch it, the record cannot be trusted and everything is applied.
- Paused sites and custom rules (IDs 2000 to 4999) and blocklists (5000 and up) go in one call when both change. If that fails without naming a rule, each range is tried on its own. A failed call leaves the rules it would have replaced.
- Chrome names the rule it refuses. That rule is left out and the rest are sent again. After 20 refused blocklist rules, the block of 100 IDs around the next one is left out instead, so the number of calls stays small.
- An error that names no rule is not about a rule. Nothing is left out; the state becomes `degraded` and can be tried again.
- **Try again** is offered only when something failed or is missing. It also downloads the lists when an active one has no usable copy. A rule only the user can correct leads to **Your rules** instead.

To test a failure, use `mirage.setRulesWritable(false)`, which makes Chrome refuse every rule update, and `mirage.stopWorker()`. Do not stub `chrome.*`.

## State machines

Anything that goes through phases is a machine built with `lib/state-machine.js`: named states, a table of allowed moves, and one `moveTo()` that refuses every other move. Do not keep a phase in a flag, a string, or a nullable value.

| Machine                  | States                                                                                             | Where                                                             |
| ------------------------ | -------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| Protection               | `off`, `applying`, `on`, `degraded`                                                                | `lib/protection.js`                                               |
| List status              | `never-synced`, `ok`, `using-cache`, `quarantined`, `failed`, `user-managed`                       | `lib/filter-list-state.js`                                        |
| Change made by a control | `ready`, `saving`                                                                                  | `lib/ui.js`, one per control in Settings, one for the whole popup |
| Consent lifecycle        | `detecting`, `identified`, `rejecting`, `verifying`, `rejected`, `hidden`, `unsupported`, `absent` | `content/consent-lifecycle.js`                                    |
| Consent detection window | `open`, `closed`                                                                                   | `content/consent-lifecycle.js`                                    |
| Consent API request      | `waiting`, `called`, `unavailable`, `expired`                                                      | `content/consent-lifecycle.js`                                    |
| Consent recheck          | `idle`, `scheduled`                                                                                | `content/consent-lifecycle.js`                                    |
| Consent preferences      | `opening`, `clearing`, `confirming`, `finished`, `abandoned`                                       | `content/consent-preferences.js`                                  |
| Sourcepoint frame        | `looking`, `optionsOpen`, `closing`, `done`, `leftAlone`, `gaveUp`                                 | `content/sourcepoint-frame.js`                                    |
| Text rule pass           | `running`, `idle`, `scheduled`, `stopped`                                                          | `content/cosmetic.js`                                             |
| YouTube reload           | `idle`, `looking`, `loading`, `requested`, `refused`                                               | `content/youtube-ads.js`                                          |

Work that must not overlap goes through a queue (`lib/queue.js`) instead. A queue has no phases: a task runs when the one before it has ended.

## Which rule wins

`lib/rule-priorities.js` is the only place with priority numbers. From weakest to strongest:

1. Blocklists: block, allow, `$important` block, `$important` allow. The static rules in `rules.json` are here too.
2. Compatibility exceptions (`lib/product-surfaces.js`).
3. The user's own block rules, then redirect rules.
4. Paused sites.
5. The user's own allow rules.

A compatibility exception protects a product from the lists, never from the user. Users can turn each group off; its id is then in `compatibilityGroupsOff`, and it adds no rule and no script exclusion. The static rules in `rules.json` that exclude some of these domains (`excludedInitiatorDomains`) cannot change at runtime and stay as they are.

## Pages and the frames inside them

A choice for a site is about the page the user sees, so frames follow the site in the address bar wherever Chrome tells Mirage what that is. Scripts and stylesheets registered with Chrome are the exception: a registration matches only the frame's own address.

| Part                                             | Decided by          | Frame from another site in a paused page | Frame from a paused site in another page |
| ------------------------------------------------ | ------------------- | ---------------------------------------- | ---------------------------------------- |
| Network rules                                    | both                | nothing blocked                          | its own requests are not blocked         |
| Ads and text hidden by blocklists                | page                | shown                                    | hidden                                   |
| Built-in hiding stylesheet (`cosmetic.css`)      | frame's own address | **still hidden**                         | **not hidden**                           |
| Anti-adblock patches (`content/anti-adblock.js`) | frame's own address | **still applied**                        | **not applied**                          |
| YouTube video ads (`content/youtube-ads.js`)     | frame's own address | **still blocked**                        | **not blocked**                          |

Compatibility groups work the same way with two differences: a frame from another site in such a page is not covered by the network exception, and a frame from such a site in another page keeps its listed ads.

Cookie banners are handled in the page itself, never in ordinary frames. The Sourcepoint frame script asks the service worker (`GET_CONSENT_HANDLING`) and follows the cookie exceptions of the page. A pause does not change it. It uses one reject control once, then waits in `closing` until that control is gone. When the control costs money, is already on, or has a label that says something else, it ends in `leftAlone`.

The bold cells are a known limit, pinned by `e2e/sites.test.js`. Do not work around it with an attribute, event, or global in the page: a site could read it to detect Mirage, or set it to turn the patches off.

## How a detection request is answered

`content/anti-adblock.js` opens an `XMLHttpRequest` to a known detection URL as a request for a `data:` URL with the answer, so the browser itself produces every event and value. A page can notice that `responseURL` is that `data:` URL and that a POST has no upload events. Where the page's content security policy has a `connect-src` without `data:`, the request fails with an `error` event, as a blocked one would.

## How YouTube video ads are blocked

YouTube describes its ads in the same data as the video and serves both from the same addresses, so no network rule can tell them apart. `content/youtube-ads.js` deletes the fields in `AD_FIELDS` from that data in the three places the player gets it: `ytInitialPlayerResponse` in the page, `JSON.parse()`, and `Response.json()`. It looks at the top level, at `playerResponse`, and at the entries of a list, and changes nothing else.

When an ad was planned (`adSlots` has entries), the server also holds back the video for 5 to 20 seconds, although the ad is gone. So on `/watch` the script asks the player to load the same video once more, and marks that one request with `AD_FREE_PARAMS`, for which YouTube plans no ads:

| State       | Meaning                                                                  | Moves to                                            |
| ----------- | ------------------------------------------------------------------------ | --------------------------------------------------- |
| `idle`      | Nothing to do                                                            | `looking` on a planned ad                           |
| `looking`   | Waits up to 5 seconds for the player to show a video with a planned ad   | `loading`, or `idle` when time is up                |
| `loading`   | The player was told to load the video. The next request for it is marked | `requested` when marked, `idle` after 10 seconds    |
| `requested` | The marked request is out. No other request is marked                    | `idle` when answered or after 10 seconds, `refused` |
| `refused`   | YouTube refused it. Loads the video unmarked; no more marked requests    | final                                               |

Loading a video this way can drop the playlist from the player, so `restorePlaylist()` hands the playlist of the page back to it. Without that, Next leaves a mix.

Opening another video also moves `loading` and `requested` to `idle`. Only data with both `playabilityStatus.status` and `videoDetails.videoId` counts as video data: nothing else loses its ad fields or counts as an answer. A refusal has both.

A request is marked only in `loading`, so pages without planned ads, such as those of Premium members, are requested as YouTube wrote them. The value of `AD_FREE_PARAMS` is an undocumented YouTube value, taken from the [uBlock Origin filters](https://github.com/uBlockOrigin/uAssets/blob/master/filters/quick-fixes.txt). It can stop working at any time. The channel marking (`clientScreen: "CHANNEL"`) was refused for signed-out sessions.

When ads come back, compare the video data of a page that shows one with `AD_FIELDS`. When videos start slowly, check that the marked request is still answered without `adSlots`. Check a direct visit, a video opened from search results, and an embed, since each gets its data differently.

## How a cookie banner is handled

`content/consent-lifecycle.js` runs one state machine per page. Each state may move only to the states listed here; the helper refuses and reports anything else.

| State         | Meaning                                                 | May move to                                       |
| ------------- | ------------------------------------------------------- | ------------------------------------------------- |
| `detecting`   | No usable prompt found yet                              | `identified`, `absent`                            |
| `identified`  | A prompt was found; decide what is safe                 | `rejecting`, `hidden`, `unsupported`, `detecting` |
| `rejecting`   | One reject action is running                            | `verifying`, `identified`, `hidden`               |
| `verifying`   | The action ran; check that the prompt went away         | `rejected`, `hidden`, `unsupported`               |
| `rejected`    | A reject action ran and the prompt is gone              | final                                             |
| `hidden`      | The prompt was hidden and no rejection was confirmed    | final                                             |
| `unsupported` | Nothing safe could be done; the prompt is left as it is | final                                             |
| `absent`      | No prompt appeared within 15 seconds                    | final                                             |

`identified` returns to `detecting` when the prompt disappears before anything was done. `rejecting` returns to `identified` when the platform has no reject API, so another action can be chosen. `verifying` ends in `unsupported` only on whole-page consent sites, where there is no banner to hide.

Actions are chosen in this order: hide a prompt that asks for payment, the platform's API, the platform's reject control, a control labelled as a rejection, the preferences panel, the Sourcepoint frame. A final state stops the observer and every timer. After `hidden`, scrolling may be restored twice more, after 1 and 3 seconds.

After `hidden`, the visitor must be able to scroll. If a stylesheet still locks a page that is taller than the window, `unlockScrolling()` sets an inline `overflow` on `html` and `body`. A page that fits the window and scrolls in an inner element is locked on purpose and stays as it is. Test this with `page.mouse.wheel()`: `window.scrollTo()` also moves a locked page.

A prompt counts as gone when it left the page, is no longer shown, or gained a class such as `tc-hide` or `is-closed` after the reject action. Classes it had before do not count, because `overflow-hidden` and similar names appear on visible prompts.

### Adding a consent platform

1. Add an entry to `PLATFORMS` in `content/consent-providers.js`: `root` (any part of the platform), `prompt` (the element that is visible only while it asks), and `reject` (its reject controls inside `prompt`). A control is used only when it is shown there, none of its labels says something else, it is not already on (`aria-pressed`, `aria-checked`), and it submits no form around the prompt.
2. Add its container to `CONSENT_CONTAINER_SELECTOR` in `content/consent-selectors.js`. To hide it before scripts run, also add it to `PRE_HIDDEN_BANNER_SELECTORS` and run `bun run consent:css`.
3. If it has a reject API, set `hasApi: true` and add the call to `background/consent-api.js`. A unit test compares the two lists.
4. Add a fixture page to `e2e/fixtures.js`, a test to `e2e/consent.test.js`, and assert its final state with `mirage.consentOutcome(page)`. It reads the state from the extension's isolated world, so the page never sees it. Cover the prompt, the page without a prompt, and a paid rejection.

## Style

- Vanilla JS, no build step, no TypeScript. Keep it that way.
- Small files and small functions. Split a file when a single concern outgrows about 500 lines.
- Comments explain _why_, not _what_. Self-documenting identifiers over commentary.
- Inclusive language: use _allowlist_ / _blocklist_, _turn on_ / _turn off_, _primary_ / _replica_. Never _whitelist_ / _blacklist_ / _master_ / _slave_.
- Validate input at message-handler boundaries. Never trust the shape of a `chrome.storage.local` read — always coerce.
- All persistent state goes in `chrome.storage.local`. The service worker is ephemeral.

## Message passing

Messages between popup/options and the service worker follow `{ type: 'MESSAGE_TYPE', ...payload }`. Handlers in `background/messages.js` reply with `{ ok: true, ... }` or `{ ok: false, error: string }`. When adding a new message type:

1. Add the case to the `switch` in `background/messages.js`.
2. Validate every field before using it (see `isValidSite`, `normalizeUrlFilter`, `isBoolean`). A setting is validated in its change in `lib/settings.js` and written through `changeSettings()`. Never name a payload field `type`; rule types travel as `ruleType`.
3. Use the `send()` helper in `lib/ui.js` — it surfaces messaging errors as `{ ok: false, error }` instead of a silent throw.
4. Add it to the list in [AGENTS.md](AGENTS.md#message-passing-contract), which also names the storage keys.

## Filter-list changes

The parser in `lib/parser.js` supports a conservative subset of ABP/hosts syntax that can be represented safely as DNR `requestDomains`. If you want to support a new modifier or anchor form, edit `parseAbpList`, add test cases in `tests/parser.test.js`, then run `bun run test`. Path-scoped, resource-scoped, and `$domain=` rules are compiled by `lib/network-filters.js`, tested in `tests/network-filters.test.js`. Do not turn a scoped rule into a global host block: return `skip(reason)` for any option whose scope cannot be preserved.

Built-in lists are defined in `lib/managed-lists.js` and served unmodified; see
[docs/filter-lists.md](docs/filter-lists.md). Confirm redistribution terms before adding one, and update
`THIRD_PARTY_NOTICES.md` whenever a source changes.

## Testing changes manually

1. Reload the extension on the `chrome://extensions` page.
2. Open a test site (try a news site with ads — CNN, Forbes, The Guardian).
3. Open the popup: the current site, the sun button, and the cookie switch should render.
4. Open the service-worker console (Inspect views → service worker) and look for warnings prefixed `[Mirage]`.
5. Pause the current site, reload it, and confirm ads come back.
6. For cookie-banner changes, test on at least three distinct CMPs (OneTrust, Cookiebot, a generic one).

## Commit style

- Write commit messages that explain _why_ the change was made. The _what_ is in the diff.
- One logical change per commit. Keep reformats and renames in their own commits.
- Reference an issue (`Fixes #123`) when relevant.

## Pull requests

Only collaborators can open them for now.

- Fill out the PR template.
- Keep PRs focused. If you find related cleanup while working, either include a very small amount inline or split it.
- If you changed shipped code, add a line under `[Unreleased]` in `CHANGELOG.md` and run `bun run release:bump -- <patch|minor|major>` in the same PR. CI checks this.
- Include a test plan — even if it's manual steps.
- Link to a screencast or screenshot for UI changes.

## Releasing

Maintainers only. Steps:

1. Each PR that changes shipped code already raised the version. `bun run release:bump` updates `manifest.json`, `package.json`, and moves `[Unreleased]` entries into a dated `CHANGELOG.md` section.
2. On `main`, after merging, run `git fetch origin && bun run release:check && bun run check && bun run zip`.
3. Tag the merged commit (`git tag v<version>`), push the tag, and wait for the **Release Artifact** workflow. It refuses a tag that does not match the version or a commit that is not on `main`, then runs the checks and builds the zip with read-only access. A second job, which installs no dependencies, is the only one that can write: it checks the checksum, attests the files, and fills a draft release. It publishes only after comparing the files GitHub stored with the ones it built.
4. If the workflow fails, fix the cause and run it again. An unfinished draft is completed. A published release is never changed; raise the version instead.
5. Compare the local zip with the workflow artifact when needed; upload the reviewed `mirage-<version>.zip` to the Chrome Web Store developer console.

`bun run test:e2e` rehearses steps 2 and 3 up to the zip, from a fresh clone made the way the workflow makes it. It needs the full git history.

### Chrome Web Store submission checklist

Things that live outside the repo and have to be produced by a human for each release:

- [ ] **`homepage_url` in `manifest.json`** points at a live GitHub repo.
- [ ] **Screenshots** — at least one at 1280×800 or 640×400 (PNG/JPG), up to five. Show the popup and/or the settings page.
- [ ] **Promo tile** (optional): 440×280 PNG for the store listing card.
- [ ] **Showcase video** (optional): public YouTube URL demonstrating the extension's user-facing features.
- [ ] **Short description** (≤132 chars) — reviewers may use `manifest.json > description` or a store-specific short one. Keep them consistent with [docs/STORE_LISTING.md](docs/STORE_LISTING.md).
- [ ] **Long description** — store-detail copy. Mirror [docs/STORE_LISTING.md](docs/STORE_LISTING.md) and the README's "What It Does" sections.
- [ ] **Support email** — set on the Chrome Developer Dashboard (not the manifest).
- [ ] **Privacy policy URL** — host `PRIVACY.md` somewhere public (GitHub raw file, project site) and link it in the dashboard.
- [ ] **Permission justifications** — reviewers ask why `<all_urls>`, `declarativeNetRequest`, etc. Use [docs/STORE_LISTING.md](docs/STORE_LISTING.md) and `PRIVACY.md`.
- [ ] **Data handling disclosures** — disclose local current-site and website-content processing even though Mirage does not transmit them.
- [ ] **Third-party terms** — confirm managed-list redistribution requirements and keep `THIRD_PARTY_NOTICES.md` current.
- [ ] **Single-purpose declaration** — "Mirage blocks ads, trackers, and cookie banners." Must match the description.

## Code of conduct

See [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).

## Questions

Open a GitHub issue using one of the existing templates.
