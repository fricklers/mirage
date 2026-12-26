# Built-in Filter Lists

**Every filter Mirage accepts keeps the meaning of the original, as far as Mirage supports it. A filter
whose scope cannot be represented exactly is skipped and counted with a reason. Nothing is ever
broadened.** The tests of `lib/network-filters.js`, `lib/cosmetic-filters.js`, and `lib/list-updates.js`
enforce this, also against excerpts of the real lists in `tests/fixtures/`.

- Dropping one part of a filter changes its meaning, so one unsupported option or site skips all of it.
  Pop-ups are the one thing left out of a filter that also names other types: Mirage never acts on them.
- An exception from any active list applies to every active list, whether it names a whole domain or
  part of one.
- A hiding exception (`$generichide`, `$elemhide`) may name a host, or a host and the start of a path.
  Every other form is skipped.

Mirage serves unmodified copies of EasyList and EasyPrivacy, so its
users do not add load to the upstream servers. Any ad blocker that reads Adblock Plus syntax can
subscribe to them. The one possible difference is [a line that marks an accepted
update](#accepting-a-held-update).

- `https://updates.mirageblocker.com/easylist.txt`
- `https://updates.mirageblocker.com/easyprivacy.txt`

`lib/managed-lists.js` is the only place that defines the lists.

## Publishing

`.github/workflows/publish-lists.yml` runs every day and on demand:

1. `bun run lists:prepare` downloads each upstream list and the copy now live, compiles both, runs the
   safety check, prints how many filters each list leaves out and why, and writes the result to
   `.updates/public/`.
2. `bun run lists:check` loads the prepared lists in the extension and fails unless Chromium accepts
   every compiled rule.
3. `bun run lists:deploy` uploads that folder to Cloudflare as static files (`wrangler.jsonc`).
   Only this step can read the Cloudflare credentials.
4. The published files are kept for 90 days as the run's `published-lists` artifact, to roll back to.
5. `bun run lists:verify` waits until the live files match, byte for byte.

If one list cannot be downloaded or fails the safety check, its live copy is published again, the
other lists still update, and the run ends red. If the live copy cannot be read or Chromium refuses a
rule, nothing is deployed.

### Accepting a held update

To publish a held list after reviewing it, run the workflow by hand and choose the list under
`accept`. This skips the comparison with the live copy and nothing else.

Every extension would hold the same update, because it compares it with its own copy. So the accepted
list carries `! Accepted by Mirage: <date>` as its second line for 14 days, and the extension skips that
comparison too while the date is today or at most 14 days back, in UTC. A date that is older, in the
future, or not in the calendar counts for nothing. `isAcceptanceCurrent()` in `lib/list-updates.js`
decides for both. The lists are unsigned, so the line never switches off any other check. An upstream
list that already contains it is held.

### Rolling back

To replace a bad list that is already live, run the **Roll Back Filter Lists** workflow
(`rollback-lists.yml`) on `main` with a date. It:

1. deactivates `publish-lists.yml`, so the next daily run cannot bring the bad list back;
2. restores both lists as last published on or before that day, in UTC, from the stored artifacts;
3. runs the checks that need no earlier copy, and marks the lists as accepted today, so every extension
   takes them;
4. deploys, verifies the live files, and fails if publishing is not paused.

Extensions take the restored lists at their next daily check. If the run fails, publishing stays paused;
fix the cause and run it again. Publishing stays paused until someone resumes it, once the upstream lists
are good again:

```bash
gh workflow enable publish-lists.yml
gh workflow run publish-lists.yml
```

Start a new publish instead of re-running an old one: GitHub deletes the stored lists of a run that is run
again. A rollback to that day then uses the lists of the day before.

GitHub deactivates schedules in public repositories after 60 days without activity. The
`keep-schedule` job reactivates the workflow on every run to prevent that.

### Setup

Create a `production-updates` environment restricted to `main`, with these secrets:

- `CLOUDFLARE_ACCOUNT_ID`
- `CLOUDFLARE_API_TOKEN`, an account API token whose only permission is **Individual Workers: Editor**
  on **Specified Workers: `mirage-updates`**

The token cannot reach other Workers, create or delete Workers, or change domains. For that reason
the Worker must already exist, and `updates.mirageblocker.com` is connected to it as a custom domain
in the Cloudflare dashboard. Do not add `routes` to `wrangler.jsonc`: the deploy would fail.

## Safety Check

`assessListUpdate()` in `lib/list-updates.js` judges the compiled list. It holds an update that:

- blocks a critical domain or a public suffix, as a whole domain or through a scoped rule
  (`isUnsafeBlockTarget()` decides for both), or every file of a common type, or limits a rule to a public suffix, or blocks everything on
  a critical site;
- has fewer domains, scoped rules, or hiding rules than the `minimum` in `lib/managed-lists.js`, which
  also judges a first copy;
- exceeds the per-list limits;
- adds a broad exception, compared with the previous copy: one that unblocks a whole domain, or is not tied
  to a domain at all (`isBroadException()`). A wildcard in the host, a country suffix such as `com.ar`, or a
  path without four letters or digits in a row also counts as broad. An exception limited to named sites, to
  a longer path, or to a site's own requests does not;
- shrinks or grows sharply, or removes most existing domains, compared with the previous copy.

The publish job and the extension run the same check, so the extension does not rely on the server for
it. After a held or failed update, the extension keeps the last good list.

Hiding rules must be plain selectors that cannot end their CSS rule, and cannot hide the whole page.
Text rules may use only simple regular expressions. A frame gets at most 50 of them, a rule that makes a
pass take longer than 50 ms is dropped for that page, and after 10 seconds in total they stop.

## List Status

`nextListStatus()` in `lib/filter-list-state.js` is the only place that sets `syncStatus`:

| Status         | Meaning                                    | May move to                                                  |
| -------------- | ------------------------------------------ | ------------------------------------------------------------ |
| `never-synced` | First download not finished                | `ok`, `user-managed`, `failed`                               |
| `ok`           | Built-in list, latest copy in use          | `ok`, `using-cache`, `quarantined`, `failed`                 |
| `using-cache`  | Download failed, the stored copy is in use | `ok`, `using-cache`, `quarantined`, `failed`, `user-managed` |
| `quarantined`  | Update held, the stored copy is in use     | `ok`, `using-cache`, `quarantined`, `failed`                 |
| `failed`       | No usable copy                             | `ok`, `using-cache`, `quarantined`, `failed`, `user-managed` |
| `user-managed` | Custom list, downloaded                    | `user-managed`, `using-cache`, `failed`                      |

A built-in list's stored copy is found by the list's id, so it survives a new address. A custom list is
identified by its address. An active list without a copy makes protection `degraded`, or `applying` while
its first download runs; see [CONTRIBUTING.md](../CONTRIBUTING.md#how-settings-reach-chrome).

## When Lists Are Downloaded

The built-in lists are downloaded once a day, an hour after a failed download, when the user chooses **Update now**, and when a list that is
turned on has no copy or one older than a day. Turning a list on otherwise uses the stored copy. A custom
list is downloaded when it is added. Until its first download succeeds, an active one is tried again when
Chrome starts, and when Mirage or any list is turned on. After that it is downloaded only when the user asks.

The stored copy keeps a fingerprint of the text and of the version of Mirage that compiled it. When both
are the same, the list is not compiled again and no rules are updated.

## Trust Model

Lists arrive over HTTPS and are not signed. They are treated as data: they can block or allow
requests and hide elements, but cannot run code, redirect requests, or read page content. Someone who
controlled the domain or the Cloudflare account could serve altered lists, limited by the safety check.

Custom lists come from HTTPS URLs that users add, are updated by hand, and skip the safety check.
