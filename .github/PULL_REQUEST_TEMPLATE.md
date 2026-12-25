## What & why

<!-- One or two sentences. Why this change is needed. -->

## Changes

<!-- Bullet list of what actually changed in the diff. -->

-
-

## Test plan

<!-- How you verified it. Manual steps are fine. -->

- [ ] `bun run check` passes
- [ ] Version raised with `bun run release:bump` if shipped code changed
- [ ] Loaded the unpacked extension and confirmed the relevant behavior
- [ ] Service-worker console shows no new warnings
- [ ] For UI changes: screenshot or screencast attached

## Notes for reviewers

<!-- Anything tricky, any tradeoffs, anything deliberately left out of scope. -->
<!-- Dependency age-gate emergency bypasses must name the package, version, reason, and rollback. -->
