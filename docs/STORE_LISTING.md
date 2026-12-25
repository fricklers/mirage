# Chrome Web Store Listing Prep

This document keeps the public listing copy, permission justifications, and reviewer notes aligned with the source code. Update it whenever `manifest.json`, permissions, privacy behavior, or the core feature set changes.

## Product Name

Mirage Ad Blocker

## Single Purpose

Mirage Ad Blocker blocks ads, trackers, and cookie banners in Chromium browsers.

## Short Description

Blocks ads, trackers, and many cookie banners with sensible privacy defaults.

## Long Description

Mirage Ad Blocker is an open-source Manifest V3 ad blocker for Chrome 123 and newer Chromium browsers. It
blocks common ad and tracking requests, syncs filter lists from Mirage-hosted copies,
auto-declines many non-essential cookie banners, and applies targeted compatibility patches for
common anti-adblock walls.

Highlights:

- Blocks common ad networks, analytics pixels, session replay scripts, and data-broker domains with Chrome's `declarativeNetRequest` engine.
- Applies every supported domain, path, and site-scoped network rule from Mirage-hosted copies of EasyList and EasyPrivacy when enabled.
- Lets you add HTTPS custom filter lists and custom network rules.
- Attempts to reject non-essential consent across known consent platforms, with a generic fallback for unknown banners.
- Leaves ads alone on work tools and ad dashboards that blocking would break, in named groups such as Google,
  Meta, GitHub, and payments. The popup says so on those sites, and each group can be turned off there or in
  Settings.
- Stores settings, cached list metadata, parsed domain snapshots, and custom rules locally in `chrome.storage.local`.
- Collects no telemetry, analytics, personal information, browsing history, page content, or extension-generated identifiers.

## Permission Justifications

| Permission              | Reviewer-facing justification                                                                                                             |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `declarativeNetRequest` | Blocks ad and tracker requests with Chrome's built-in Manifest V3 rules engine.                                                           |
| `scripting`             | Dynamically registers content scripts and CSS so site allowlists and cookie-banner allowlists take effect without broad static injection. |
| `alarms`                | Runs periodic filter-list update checks in the ephemeral MV3 service worker.                                                              |
| `storage`               | Stores settings, allowlists, cached filter-list metadata, parsed domain snapshots, custom rules, and active state on the user's device.   |
| `unlimitedStorage`      | Keeps cached filter-list rules, which can exceed the default 10 MB quota when custom lists are added, on the user's device.               |
| `<all_urls>`            | Applies blocking, cosmetic filtering, anti-adblock compatibility, and cookie-banner handling across the sites the user visits.            |

## Data Handling and Dashboard Disclosures

- **Does Mirage collect personal information?** No.
- **Does Mirage handle web-browsing activity?** Yes, locally. It reads the current tab's URL and
  domain for user-facing site controls, but does not create a browsing-history log or transmit the
  URL to Mirage.
- **Does Mirage handle website content?** Yes, locally. Content scripts inspect page structure to
  hide ads, reject cookie banners, and reduce anti-adblock breakage; page content is not stored as
  a history or sent to Mirage.
- **Does Mirage use analytics or telemetry?** No.
- **Does Mirage sell, transfer, or use data for advertising?** No.
- **Does Mirage execute remote code?** No. All executable code ships in the package. Mirage reads downloaded filter lists as data.

Chrome Web Store disclosures must describe the local handling above even though Mirage does not
send that data off-device. The dashboard answers, this file, `PRIVACY.md`, and actual behavior must
remain consistent.

## Network Traffic

Mirage’s background service downloads filter lists from these sources.

- Built-in lists are fetched from Mirage-hosted copies at `https://updates.mirageblocker.com`.
- Custom lists fetch only the HTTPS URLs the user adds manually. A list that has never downloaded
  successfully is tried again automatically.

The extension runs a safety check on built-in list updates before applying them.

The built-in update origin runs on Cloudflare infrastructure, which may receive ordinary HTTPS
metadata such as IP address, user agent, request time, and requested list. Mirage does not add the
current browsing URL, page content, settings, telemetry, or an extension identifier.

On YouTube, Mirage can ask the player to request the same video again without ads. YouTube receives the video ID and usual playback information. When Mirage rejects
optional cookies, the site or its consent provider may receive and store the choice. Mirage’s servers do
not receive these requests or choices. Custom redirect rules send matching requests to the
destination the user specifies.

## Store Assets

- Icon assets: already included in `icons/` at 16, 32, 48, and 128 px.
- Screenshots: prepare at least one PNG/JPG screenshot at 1280x800 or 640x400 (up to five).
- Optional promo tile: prepare a 440x280 PNG.
- Optional showcase video: provide a public YouTube URL demonstrating the extension's user-facing features.
- Privacy policy URL: link to the public `PRIVACY.md` page.
- Support contact: set in the Chrome Developer Dashboard.

## Reviewer Notes

- Mirage is open source and has no backend account system.
- Built-in filter-list updates pass a safety check before they apply.
- Mirage applies managed network rules within a 29,000-rule budget while reserving capacity for product
  safeguards, allowlisted sites, and user rules.
- A custom filter list is downloaded when the user adds it. Mirage retries by itself until the first
  download succeeds, and after that downloads it only when the user asks.
- The groups where ads are left alone are listed in `lib/product-surfaces.js` and in Settings, under **Where ads
  are left alone**. They cover business and developer tools whose own features look like ads or tracking. All are
  on after installing, the user's own rules still apply there, and cookie banners are still declined.
- `bun run zip` produces the reviewed extension package and excludes tests, CI files, dev tooling, `node_modules`, `.git`, `dist`, and generated local update artifacts.
- Source attribution and licensing are recorded in `THIRD_PARTY_NOTICES.md`; the hosted copies keep the upstream headers.

## Pre-Submission Check

```bash
bun run check
bun run zip
unzip -t dist/*.zip
```

Manual QA:

- Load the unpacked extension in Chrome.
- Confirm the popup sun button, cookie switch, turning Mirage off everywhere, list updates, site exceptions, and custom rules.
- Confirm the service-worker console has no new `[Mirage]` warnings.
- Confirm `PRIVACY.md`, this listing copy, and `manifest.json` describe the same single purpose and data behavior.
- Confirm the submitted product name is **Mirage Ad Blocker** on every Store surface.
