# Public-page sign-in and Connections branding

## Behaviour

An opted-in public Academy Sign in link supplies an encoded `returnTo` navigation hint to the Portal root. The Portal validates it, stores only the URL and timestamp in tab-scoped session storage for at most 30 minutes, and removes the hint from the address bar before MSAL records the login request URL. Once Microsoft resolves an unambiguous account, a focused, keyboard-accessible page offers **Return to page** or **Open my portal**. Private workspace components wait for that choice. Invalid or expired destinations fall back to the normal Portal.

Expiry is checked after asynchronous authentication and while the chooser is open. Cancellation, startup failure, logout and either choice clear pending context. Blocked storage does not fail the navigation helper; an immediate in-memory choice is possible, but redirect persistence is unavailable. The return link remains a native anchor and suppresses the referrer.

This feature does not copy tokens, share authentication cookies, change registered OIDC redirects, relax the BFF local return-path policy or grant permissions. Each public origin must independently verify its authenticated session.

Approved destinations use exact HTTPS host matching. Credentials, custom ports, authentication/API routes, OAuth response parameters, nested redirects, malformed encodings and duplicate entry hints are rejected. Only the public Connections route is allowed on the Portal host.

## Brand and navigation

The public entry and chooser use the current Academy colour tokens, local Inter/Open Sans fonts and official black/white marks, including explicit light/dark theme preferences. The Jobs entry retains its own sign-in return path. The Connections catalogue, saved pathways and planner retain their existing behaviour.

Connections marks its native fallback header for preservation before requesting the canonical runtime. It removes that fallback only after observing the canonical header. Failed scripts and delayed loads do not remove usable navigation, and an already-present canonical header does not create a duplicate.

## Validation and rollout

The repository tests exercise the real Portal bootstrap with a mocked Microsoft client, account selection, both chooser actions, cancellation, timeout, logout, blocked storage and callback cleanup. DOM tests exercise landing actions, Jobs compatibility, canonical marks and the real Connections menu under failed/late script loading. URL tests retain the security rejection matrix. These are automated component/integration checks, not observed Microsoft authentication.

Run `npm test`, `npm run build` and `npm run build:api`, followed by current GitHub checks. Then complete the real Microsoft and mobile/desktop acceptance in `docs/academy-identity-first-release.md`. The public helper and per-origin BFF/session rollout remain gated until their own acceptance conditions pass.
