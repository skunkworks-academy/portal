# Academy Portal monochrome-first consumer pilot

Source: [Group PR #31](https://github.com/skunkworks-africa/brand/pull/31), commit d38846f13d5759efa0a51406208cb8aabc1aa842; Portal baseline e90222a68331611fd165cf9e29557102be32ff7f. Immutable source: `src/assets/group-tokens-d38846f13d57.css`, Git blob 30d32113d811cc7ac52312518290a800fcb239cc. The derived adapter changes only the explicit dark and OS fallback selectors to support existing Portal theme preferences: explicit data-theme first, then data-swa-theme, then OS. Do not modify the snapshot in place or treat this as a new published Group release.

## Scope
- Canonical neutral semantic mapping; no decorative body gradients. Neutral paired actions, focus and control boundaries; functional link and status colours retained.
- Microsoft sign-in, startup and post-sign-in choice use the same roles and existing normal/inverse logos.
- Staff/instructor workspace, student default workspace, sidebar, jobs, LMS, learner onboarding and certificate-wallet action colours migrate without changing route or application logic.
- Learner-selected teal, amber and high-contrast variants retain their opt-in accents and existing hero treatments; default is neutral. No preference/storage migration. Skunkie artwork remains untouched.
- Standalone Connections, registration, checkout, externally loaded global navigation/footer, specialist course/companion styles and other public surfaces need separate review. No claims of complete Portal conformance.
- Existing open PR #173 overlaps academy-brand-theme.css; review and reconcile before either merge. PRs #175/#176 cover Connections and must remain independently reviewable.

## Verification
Vitest checks immutable source identity, permitted selector adaptation, key role mappings and learner palette retention. The existing profile-import browser workflow adds a separate isolated Chromium CSS contract (28 OS/width/explicit preference cases), and retains all 13 synthetic account cases, updating only the expected canvas colours. The role fixture uses actual CSS but is not a signed-in end-to-end role journey. Existing CI continues to run full application/API build and tests; review browser and live visual/assistive-technology acceptance before any release.

## Boundaries
No auth, role, tenant, API, course progress, pricing, route, live data, infrastructure, GitHub Pages or application deployment configuration changes. No merge/deploy. Rollback by reverting the eventual consumer release; retain canonical pin and earlier revision.

Initial CI caught a themeVersion manifest mismatch, two static-test contract issues and an explicit-dark canvas regression. The follow-up synchronises only the themeVersion, uses canonical canvas roles directly, preserves visible focus on both theme-matched and inverse sidebars, and adds root-role diagnostics in the standards-mode browser fixture. Identity mode, shell version, CSP, deployment workflow generation and build timestamp remain unchanged.

The second run passed 641 application tests, the 28-case Chromium theme matrix, the production fixture-exclusion check and Identity BFF contract/security checks. Its existing profile-import suite still asserted the superseded canvas colours (#f7f9fc and #05050b); the final follow-up changes only that assertion to the approved neutral pair (#ffffff and #111111). The 13 existing account cases and all data-isolation, keyboard, layout and input-safety assertions remain mandatory. Re-run CI against the new head before release.
