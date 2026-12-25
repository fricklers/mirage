# Mirage Ad Blocker

[![CI](https://github.com/fricklers/mirage/actions/workflows/ci.yml/badge.svg)](https://github.com/fricklers/mirage/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Manifest V3](https://img.shields.io/badge/manifest-v3-success.svg)](manifest.json)

**Open-source ad blocker with practical privacy defaults.** Zero configuration needed. Website: [mirageblocker.com](https://mirageblocker.com)

Mirage Ad Blocker is a Manifest V3 browser extension that blocks ads and trackers, auto-declines many cookie banners, and applies best-effort compatibility patches for common anti-adblock walls.

- Manifest V3 for Chromium browsers, no remote code, no telemetry
- 75 static DNR rules plus every supported network and element-hiding filter from Mirage-hosted copies of
  EasyList and EasyPrivacy: about 100,000 domains, 13,000 scoped
  rules and exceptions, and 25,000 element-hiding rules
- Cookie-banner handling for known CMPs plus a generic multi-language fallback
- Settings, cached list metadata, parsed domain snapshots, and custom rules live in `chrome.storage.local`; no telemetry or cloud sync

<p>
  <img src="docs/assets/popup-preview.png" alt="The Mirage popup on example.com: Blocking ads, with a switch to decline cookie banners" width="240" />
  <img src="docs/assets/options-preview.png" alt="Mirage Settings: blocklists, site exceptions, and your own rules" width="420" />
</p>

---

## Install

### Chromium browsers (load unpacked)

Mirage requires Chrome 123 or another Chromium browser of the same version or newer.

1. Download `mirage-<version>.zip` from the [latest release](https://github.com/fricklers/mirage/releases/latest) and unzip it into a folder you will keep. Chrome runs Mirage from there.
2. Open `chrome://extensions` (or `edge://extensions`, `brave://extensions`, etc.).
3. Turn on **Developer mode** (top-right toggle).
4. Choose **Load unpacked** and select that folder.
5. The Mirage Ad Blocker icon appears in your toolbar and starts applying its rules.

Mirage does not update itself when installed this way; only its blocklists do. To update, replace the files in the same
folder with those of a newer release and choose the reload icon on the Mirage card. Your settings stay.

To run the source instead, clone this repository and select its folder in step 4.

Firefox is not currently a supported target. Mirage relies on Chromium MV3 APIs and dynamically registered MAIN-world scripts; Firefox support needs a dedicated compatibility pass and Mozilla signing.

---

## What It Does

### Network blocking

Requests to known ad and tracking domains are blocked using Chrome's `declarativeNetRequest` API:

- Google Ads (DoubleClick, AdSense, AdServices)
- Facebook tracking pixel
- Taboola, Outbrain, Criteo, Rubicon, PubMatic, OpenX
- Analytics (Hotjar, Clarity, Amplitude, Segment, Mixpanel, Heap, FullStory)
- Session replay (Mouseflow, CrazyEgg, Inspectlet, SmartLook, Lucky Orange)
- Data brokers (BlueKai, Exelator, Eyeota, Demdex)
- Fingerprinting (New Relic, Bidswitch, MediaMath)
- **Third-party Set-Cookie stripping** — tracking cookies are removed at the network level
- **Built-in list updates**: lists sync daily from Mirage's unmodified copies and pass a safety
  check before they apply. Domains are packed 1,000 to a rule, which leaves room in Chrome's
  30,000-rule quota for path, resource-type, and site-scoped rules and for the upstream exceptions
  that keep sites working
- **Compatibility groups**: on work tools and ad dashboards that blocking would break, Mirage leaves ads alone. You can [turn each group off](#sites-where-ads-are-left-alone)

### YouTube video ads

- Ads before and during videos are removed from the video data before the player reads it, on YouTube and in embedded
  players. Pausing Mirage on youtube.com turns this off

### Cookie-banner auto-decline

- **Known CMP handlers** — OneTrust, Cookiebot, Quantcast Choice, Didomi, TrustArc, Osano, CookieYes, Klaro, Cookie Consent (cc), Iubenda, Sourcepoint, Funding Choices, plus page-level consent flows
- **CMP API rejection**: when a known platform shows its prompt, Mirage asks that platform once to reject, then falls back to its reject button. Pages that only load a consent platform are left alone
- **Checked result**: after rejecting, Mirage checks that the prompt went away. If it did not, the prompt is hidden
- **Preference panels**: when a banner has no reject button but opens a settings panel Mirage recognises, optional purposes and "legitimate interest" switches are turned off. The choice is saved only if every one of them reads as off
- **Generic fallback**: on unknown banners, Mirage uses a button only when its label is a known way to reject, in English and many other languages. A button it does not recognise is left alone
- **Pay-or-consent banners**: when rejecting would also subscribe or pay, Mirage makes no choice. It hides the banner and keeps the page scrollable
- **Accept-only bars**: floating cookie bars with no usable reject option are hidden. Hiding makes no choice, so the site is not told that you rejected
- **CSS pre-hide** — banners hide before Mirage rejects them (respects the cookie allowlist)
- **Per-site override**: one switch in the popup shows cookie banners normally on sites that break

### Anti-adblock compatibility

MAIN-world patches reduce common anti-adblock detection:

- **fetch / XHR interception** — known detection endpoints return a benign "no adblock" response
- **sendBeacon suppression** — known detection beacons report success without sending
- **getComputedStyle spoofing** — bait elements report as visible
- **Storage interception** — detection-flag keys (e.g. `adblock_detected`) are silently dropped
- **Cosmetic filtering** — hides ad elements and the empty boxes blocked ads leave behind, using generic, site-specific, and text-based rules from the managed lists (respects the allowlist and active state)

### Privacy-first

- No analytics, no telemetry, no cloud sync, no user-data collection
- Settings, cached filter-list metadata, parsed domain snapshots, and custom rules are stored in `chrome.storage.local`
- No `tabs` or `history` permission; current-tab URLs are used only locally for the popup's current-site controls
- The background service downloads built-in lists and custom lists you add. On a page, Mirage can ask the YouTube player to reload a video or a consent provider to record a rejection. See [Network Requests](PRIVACY.md#network-requests).
- Managed-list sources, attribution, and licensing are documented in
  [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)
- Read the code yourself

### Known limits

- A page can contain frames from other sites. On a paused page, those frames still get Mirage's own ad styles and
  anti-adblock patches; see [Allow a site](#allow-a-site)
- When a cookie banner offers only accepting or paying, Mirage hides it and answers nothing. The site may ask
  again, or limit what it shows
- Some filters in the lists cannot be expressed exactly in Manifest V3 and are left out; see
  [Which filters work](#which-filters-work)
- Mirage runs no list code (scriptlets), so ads that need one can get through. YouTube video ads are handled by a script
  of its own, which can need an update when YouTube changes its player.

---

## Repo layout

```
mirage/
├── manifest.json, background.js   # the extension and its service worker
├── background/                    # service worker modules
├── lib/                           # logic without browser calls, covered by unit tests
├── content/                       # scripts that run in pages
├── cosmetic.css, cookie-banners.css # styles that hide ads and cookie banners
├── popup.*, options.*, theme.css  # toolbar popup and Settings
├── rules.json                     # 75 built-in blocking rules
├── tests/, e2e/                   # unit tests, and browser tests in Chromium
├── scripts/                       # validation, release, and list publishing
└── docs/                          # filter lists and store listing
```

[CONTRIBUTING.md](CONTRIBUTING.md#how-the-codebase-is-laid-out) says what each file does. `AGENTS.md` and `CLAUDE.md` hold the
rules for AI coding agents.

For Chrome Web Store copy,
data-handling disclosures, and permission justifications, see
[docs/STORE_LISTING.md](docs/STORE_LISTING.md).

---

## Using the extension

### Allow a site

Open Mirage from the toolbar and choose **Pause on this site**. This covers the site and its subdomains. On a subdomain, the popup names the site that was paused. `localhost` and IP addresses can be paused too.

Frames inside a page follow the site in the address bar, with one limit:

| Part                              | Frame from another site in a paused page | Frame from a paused site in another page |
| --------------------------------- | ---------------------------------------- | ---------------------------------------- |
| Blocked requests                  | nothing is blocked                       | its own requests are not blocked         |
| Ads hidden by blocklists          | shown                                    | hidden                                   |
| Ads hidden by Mirage's own styles | still hidden                             | not hidden                               |
| Anti-adblock patches              | still applied                            | not applied                              |
| Cookie banner choices in frames   | follow the page's cookie setting         | follow the page's cookie setting         |

The third and fourth rows follow the frame's own address, because Chrome lets an extension attach styles and scripts by that address only.

### Sites where ads are left alone

Blocking can break work tools and ad dashboards, so Mirage leaves ads alone on a list of them: the business dashboards of companies such as Google, Meta, Microsoft, Amazon, and Shopify, and tools for development, project work, cloud hosting, monitoring, payments, and design. The full list is in Settings and in [`lib/product-surfaces.js`](lib/product-surfaces.js). The popup says so and names the group. Cookie banners are still declined. Your own rules still apply there. To block ads on a group too, choose the sun in the popup, or open **Settings** and, under **Site exceptions**, turn the group off in **Where ads are left alone**. A few rules built into Mirage make a fixed exception for the ad dashboards of the same company; those do not change.

### Show cookie banners on a site

If a site breaks because cookies were auto-declined, open Mirage and turn off **Decline cookie banners**. The site and its subdomains will show their normal cookie banners on the next visit.

### Filter lists

Open **Settings** from the popup and, under **Blocklists**, turn Mirage-managed lists on or off. Built-in lists sync daily from Mirage-hosted copies. Custom lists must use HTTPS. One is downloaded when you add it. Mirage retries by itself until the first download succeeds, and after that downloads it only when you choose **Update**.

### Which filters work

Mirage reads Adblock Plus syntax and hosts files, in built-in and custom lists:

| Works          | Examples                                                                                                         |
| -------------- | ---------------------------------------------------------------------------------------------------------------- |
| Domains        | `\|\|ads.example^`, `0.0.0.0 ads.example`, `ads.example`                                                         |
| Addresses      | `\|\|example.com/ads/*`, `\|https://ads.example/`                                                                |
| Options        | resource types such as `$script` and `$image`, `third-party`, `domain=`, `denyallow=`, `match-case`, `important` |
| Exceptions     | `@@\|\|good.example^`, `$generichide`, `$elemhide`                                                               |
| Hiding         | `##.ad`, `news.example##.ad`, `news.example#@#.ad`                                                               |
| Hiding by text | `news.example#?#.card:has-text(Sponsored)`, `:-abp-contains()`                                                   |

Skipped: regular expressions, scriptlets, options that change a request or response (`redirect`, `removeparam`,
`csp`, `rewrite`), pop-up filters, and other text or parent selectors such as `:upward()`. A filter Mirage can
apply only in part is skipped as a whole, so it never blocks more than its author meant. The daily publishing
job prints how many filters of each list were skipped, and why. The exact rules are in
[docs/filter-lists.md](docs/filter-lists.md).

### Custom rules

Open **Settings** and, under **Your rules**, add AdBlock-Plus-style URL patterns:

```
||example-ads.com^     block domain and subdomains
||tracker.com/pixel    block specific path
```

Custom network rules can block, allow, or redirect matching requests. International site names are stored in the form Chrome matches, so `||bücher.example^` becomes `||xn--bcher-kva.example^`. If a rule cannot be used, Settings says why.

### Toggle protection

Choose **Turn off everywhere** in the popup, or at the top of Settings.

Turning protection off stops rules and future script registration. Reload already open pages to remove MAIN-world compatibility patches that were injected before protection was paused.

If the toolbar button shows `!`, Mirage is only partly on. Open it to see what is missing and choose **Try again**.

---

## Development

### Prereqs

- [Bun](https://bun.com) 1.5.0 (used for the package manager and script runner)
- Chrome 123 or a newer Chromium-based browser for manual testing

### Setup

```bash
bun install
```

### Common commands

```bash
bun run check     # everything CI checks, except the browser tests
bun run test:e2e  # run the extension in Chromium (once first: bunx playwright install chromium)
bun run format    # format the source
bun run zip       # build dist/mirage-<version>.zip for the Web Store
```

All commands are in [CONTRIBUTING.md](CONTRIBUTING.md#commands-youll-run-often). `bun install` also installs a git hook that runs `bun run check` before each push.

### Built-in lists

Mirage serves unmodified copies of the built-in lists. A daily GitHub Actions job safety-checks and
publishes them; see [docs/filter-lists.md](docs/filter-lists.md) for the URLs, publishing, and trust
model. Browsing history, page content, and settings are never sent to Mirage.

### Loading the dev build

1. `chrome://extensions` → **Load unpacked** → select this folder.
2. Edit any file, then use the reload icon on the extension card.
3. Tail the service-worker console via the **Inspect views: service worker** link.

### Adding static rules

Edit `rules.json` using `declarativeNetRequest` format:

```json
{
  "id": 31,
  "priority": 1,
  "action": { "type": "block" },
  "condition": {
    "urlFilter": "||new-ad-domain.com^",
    "domainType": "thirdParty",
    "resourceTypes": ["script", "image", "sub_frame", "xmlhttprequest", "ping"]
  }
}
```

Whole-host block rules need `"domainType": "thirdParty"` so the company's own site keeps working.
`bun run validate` enforces this.

### Adding cosmetic selectors

Edit `cosmetic.css`:

```css
[data-ad-unit],
.my-custom-ad-class {
  display: none !important;
  visibility: hidden !important;
}
```

---

## Contributing

Bug reports, site reports, and feature ideas are welcome: [open an issue](https://github.com/fricklers/mirage/issues/new/choose). Only collaborators can open pull requests for now. [CONTRIBUTING.md](CONTRIBUTING.md) explains how the code works and how to change it.

For security reports, see [SECURITY.md](SECURITY.md).

---

## License

MIT. See [LICENSE](LICENSE).

Mirage started as a [Replit](https://replit.com) project.
