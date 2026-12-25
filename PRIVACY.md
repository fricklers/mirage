# Mirage Ad Blocker Privacy Policy

**Last updated:** December 25, 2026

## Summary

Mirage Ad Blocker processes the current site and page structure locally to block ads, trackers, and cookie
banners. It does not send browsing history, page content, settings, telemetry, personal
information, or extension-generated identifiers to Mirage.

## Local Processing

To provide its user-facing features, Mirage handles the following data only on your device:

- The current tab's URL and domain for the popup's site controls
- Page structure and consent controls used to hide ads and reject non-essential cookie choices
- Your settings, allowlists, custom rules, and filter-list configuration

Mirage does not build or retain a browsing-history log. Locally inspected page content and current
site information are not sent to Mirage or made available to a human reviewer.

## Network Requests

### Filter downloads

Mirage’s background service downloads built-in filter lists from `https://updates.mirageblocker.com`.
When you add a custom list or ask Mirage to update it, the service requests the HTTPS URL you entered.
If a custom list has never downloaded successfully, Mirage also tries again by itself, for example when Chrome starts.
Mirage does not add your current page address, page content, settings, or user identifiers to these requests.

The built-in update origin is hosted on Cloudflare infrastructure. Cloudflare may receive normal
HTTPS metadata such as IP address, user agent, timestamp, and requested list under its
own privacy terms. Custom list hosts can also see this metadata and the URL you provide.

### Requests made by websites

Actions Mirage takes on a page can cause the site to send requests of its own.

- **YouTube playback.** When a video has ads scheduled, Mirage can ask the YouTube player to request
  the same video again without ads. YouTube receives the video ID and the player’s usual playback
  information.
- **Cookie choices.** When Mirage uses a banner’s controls or calls a consent API to reject optional
  cookies, the site or its consent provider may receive and store that choice. Hiding a banner alone
  sends no choice.

Mirage’s servers do not receive these playback requests or consent choices. If you create a custom redirect
rule, Chrome sends matching requests to the destination you chose.

## Data Storage

Extension settings are stored locally on your device using `chrome.storage.local`:

- **Site pause list** — domains where you have manually paused protection
- **Compatibility groups you turned off**: names of built-in groups, such as `github`, where you asked Mirage to block ads anyway
- **Cookie-banner allowlist** — domains where you have manually chosen to show cookie banners normally
- **Custom rules** — network rules you have added
- **Filter-list configuration**: addresses, on/off state, when each list was last updated, and the filters read from each list
- **Active/inactive state** — whether protection is currently on or off
- **Protection status**: whether the browser accepted Mirage's rules, and what is missing if it did not

This settings data never leaves your device through Mirage. There is no account system, cloud
sync, remote settings storage, or Mirage-owned tracking cookie.

Mirage does not write consent records into a site’s storage itself.

## Permissions

Mirage requests the following permissions and uses them only as described:

| Permission                     | Why it's needed                                                                                                                                     |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `declarativeNetRequest`        | Block ad and tracker requests, and remove tracking cookies from some responses, with Chrome's built-in rule engine                                  |
| `scripting`                    | Add the scripts and styles listed below, except on sites you excluded; add the hiding styles for the current page; ask a consent platform to reject |
| `alarms`                       | Reliable filter-list update checks that survive service-worker restarts                                                                             |
| `storage`                      | Save your settings, filter-list cache, custom rules, and active state locally                                                                       |
| `unlimitedStorage`             | Keep larger filter-list caches on your device without hitting the default 10 MB limit                                                               |
| `<all_urls>` (host permission) | Let the rules, scripts, and styles work on all websites, and download the filter lists                                                              |

## Content Scripts

Mirage adds these scripts and styles to the pages you visit. They read the page to do their work. What they read stays on your device.

1. **Anti-detection script** (MAIN world, the page and its frames): reduces common ad-blocker detection by changing how the page's own `fetch`, `XMLHttpRequest`, `sendBeacon`, `getComputedStyle`, and storage calls answer when they look for an ad blocker. This is best-effort compatibility for sites that use anti-adblock walls.
2. **YouTube ad script** (MAIN world, YouTube pages and embedded YouTube players): removes the ad entries from the video data before the player reads it. On YouTube’s own video pages, when an ad was planned, it also asks YouTube for the same video once more without ads. It never does this in embedded players.
3. **Cookie consent handler** (ISOLATED world, the page itself): looks for cookie banners and rejects non-essential cookies with the banner's own controls, or hides the banner. When a known consent platform shows its prompt, Mirage also runs one short function in the page (MAIN world) that asks that platform to reject. Sites may still set cookies according to their own behavior.
4. **Sourcepoint handler** (ISOLATED world, frames with a `message_id` in their address): activates the reject choice inside consent frames from Sourcepoint.
5. **Ad hiding** (ISOLATED world, the page and its frames): asks the extension which hiding rules apply. The extension adds them as a stylesheet, and the script hides elements that a rule finds by their text.
6. **Two stylesheets**: one hides common ad containers in the page and its frames, the other hides cookie banners in the page itself before scripts run.

On sites you paused, and on work tools and dashboards where Mirage leaves ads alone, the anti-detection script is not added and no ads are hidden. A frame from another site inside a paused page can still get the anti-detection script and the ad stylesheet, because Chrome attaches them by the address of the frame. The cookie banner handler does not run on sites where you turned cookie handling off.

## Third-Party Services

Mirage uses **no** third-party analytics platforms, advertising SDKs, or tracking services. See
`THIRD_PARTY_NOTICES.md` for managed filter-list sources, attribution, and licensing information.

## Limited Use

Mirage uses Chrome extension APIs only to provide or improve its single purpose: blocking ads, trackers, and cookie banners. Mirage does not sell, transfer, or use user data for advertising or unrelated purposes. The use of information received from Chrome APIs adheres to the Chrome Web Store User Data Policy, including the Limited Use requirements.

## Open Source

Mirage's extension source and list-publishing code are open source and available for inspection in
the project repository. Deployment credentials are never included in it.

## Changes

If this privacy policy changes, the updated version will be included in the extension source code and noted in the changelog.

## Contact

Mirage is open source. For questions or concerns, open an issue on the project repository.
