# Security Policy

## Reporting a vulnerability

If you've found a security issue, **do not open a public GitHub issue**. Use GitHub's private
vulnerability-reporting form at
`https://github.com/fricklers/mirage/security/advisories/new`. If that form is unavailable, email
support@mail.mirageblocker.com. We treat reports as confidential and coordinate disclosure after a fix
is available.

Include:

- A description of the issue and the impact.
- Steps to reproduce (a proof-of-concept, ideally).
- The version of Mirage affected (check `manifest.json` or the extension details page in `chrome://extensions`).
- Your preferred credit name, if you'd like to be acknowledged in the release notes.

## What counts as a security issue

In scope:

- Content-script sandbox escape or privilege escalation via message passing.
- XSS or HTML injection in the popup, options page, or anywhere the extension renders remote or user-controlled data.
- Ways to bypass message-handler input validation (domain, URL filter, rule-type checks).
- Any path that executes remote code or bypasses the MV3 CSP.
- Leaking browsing history, page content, or extension settings off the device. Filter downloads must never include browsing history, page content, or Mirage user identifiers. See [Network Requests](PRIVACY.md#network-requests) for how playback, consent choices, and custom redirects work.

Out of scope:

- Content scripts necessarily inspect page structure to provide ad blocking and cookie-consent handling; that expected access is not a vulnerability by itself.
- Filter-list URLs returning stale or incorrect rules (report upstream).
- Detection of the extension by pages (anti-adblock compatibility is best-effort; detection itself isn't a vulnerability).
- Bugs only reproducible with another malicious extension installed.

## Our commitments

- Acknowledge your report within 3 business days.
- Triage and share a timeline within 7 business days.
- Credit reporters in the release notes (if desired).
- Publish a GitHub Security Advisory once a fix is released.

## Supply chain

Mirage release packages are prepared for Chrome Web Store distribution. Published zips should come from GitHub Actions artifacts built from a reviewed commit or tag. Dependencies (`oxlint`, `oxfmt`, `playwright`, `simple-git-hooks`, `wrangler`) are dev-only and are not shipped to users.

Dependency installs use Bun's 14-day minimum package age gate and exact package pins. Do not bypass the age gate unless a reviewed PR notes the package, version, reason, and rollback plan.
