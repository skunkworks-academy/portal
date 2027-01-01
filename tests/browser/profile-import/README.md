# Synthetic profile-import browser acceptance

This suite renders the actual `AccountPages`, import panel, profile controller
and existing Portal styles in Chromium. Its account objects and profile service
are synthetic; saves update an in-memory map. It does not sign in to Microsoft,
call the Portal API or establish live profile persistence.

## Run

From a complete Portal checkout:

```bash
npm ci
npm ci --ignore-scripts --prefix tests/browser/profile-import
node tests/browser/profile-import/node_modules/playwright/cli.js install --with-deps --only-shell chromium
npm test --prefix tests/browser/profile-import
```

The separate GitHub Actions workflow runs with read-only repository permissions
on relevant pull requests. It has no secret inputs or deployment steps. It also
builds the production Portal and rejects synthetic-fixture markers in `dist`.
Screenshots, JSON/HTML reports and failure traces are retained in GitHub Actions
artifacts for seven days; no public report-storage service is used.

## Coverage and boundaries

The 13 cases consist of two core scenarios across 1440 px desktop / 375 px mobile
viewports and light / dark themes, four delayed-file success/rejection cases, and
one blocked-tab-storage case. The core scenarios exercise the real file input,
preview status and account context, current/proposed values, keyboard Apply and
Discard with focus restoration, preservation of phone and omitted manual edits,
the existing explicit Save boundary, unchanged saved role, inert hostile text,
responsive comparison columns, control sizing and absence of horizontal overflow.

The lifecycle cases switch between tenant profiles that share a home account ID
and replace the client instance for the same account. They prove that the actual
page remounts/recreates its controller and ignores delayed file-read success and
failure. The storage case checks the established page-only fallback and explicit
Save. Existing unit/jsdom tests retain the more exhaustive schema and race matrix.

Every test uses a fresh browser context. The network guard permits only loopback
fixture asset GETs and the local Vite WebSocket; external requests and `/api`
requests fail the test. Service workers are blocked. The only service alias is
`AccountPages`' `./api` import; loading the real API module fails closed. The
fixture requires both an explicit test-server flag and the exact loopback origin.
The delayed-read seam delays the native browser `File.text()` result only when a
test explicitly arms it.

The fixture is outside all production build inputs. Its `.browser.mjs` filename
and custom Playwright `testMatch` prevent root Vitest collection. JavaScript
configuration/spec files are outside TypeScript checking with the repository's
`allowJs: false`; fixture TSX and API types use only existing Portal dependencies.
No production application or package/lockfile is modified.

The isolated package pins `playwright` to **1.62.1**, using its exported
`playwright/test` runner. Lockfile versions, dependency relationships and SHA-512
integrities were sourced from the installed trusted runtime's Playwright package
metadata and pnpm lock, including `playwright-core` 1.62.1 and optional Darwin
`fsevents` 2.3.2. `npm ci` checks the pinned tarball integrities. Browser binaries
are installed by that same pinned Playwright version.

These are genuine Chromium rendering and interaction tests around synthetic
account services. Mobile viewport emulation is not physical-device acceptance.
Passing tests do not certify accessibility, authenticate a real participant,
verify backend authorisation or prove production deployment.

Primary tool references: [Playwright command line](https://playwright.dev/docs/test-cli)
and [Playwright continuous integration](https://playwright.dev/docs/ci).
