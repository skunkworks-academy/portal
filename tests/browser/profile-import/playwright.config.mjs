import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { defineConfig } from "playwright/test";

const fixture = fileURLToPath(new URL(".", import.meta.url));
const artifacts = resolve(fixture, "../../../artifacts/profile-import-browser");
export default defineConfig({
  testDir: fixture,
  // Deliberately avoids .test/.spec: the repository's Vitest must not collect this suite.
  testMatch: "profile-import.browser.mjs",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: true,
  timeout: 30_000,
  expect: { timeout: 5_000 },
  outputDir: resolve(artifacts, "test-results"),
  reporter: [["list"], ["json", { outputFile: resolve(artifacts, "results.json") }], ["html", { outputFolder: resolve(artifacts, "html"), open: "never" }]],
  use: { baseURL: "http://127.0.0.1:4179", browserName: "chromium", serviceWorkers: "block", reducedMotion: "reduce", trace: "retain-on-failure", screenshot: "only-on-failure", actionTimeout: 5_000 },
  projects: [
    { name: "desktop-light", use: { viewport: { width: 1440, height: 1000 }, colorScheme: "light" } },
    { name: "desktop-dark", grep: /@layout/, use: { viewport: { width: 1440, height: 1000 }, colorScheme: "dark" } },
    { name: "mobile-light", grep: /@layout/, use: { viewport: { width: 375, height: 812 }, colorScheme: "light", isMobile: true, hasTouch: true } },
    { name: "mobile-dark", grep: /@layout/, use: { viewport: { width: 375, height: 812 }, colorScheme: "dark", isMobile: true, hasTouch: true } }
  ],
  webServer: {
    command: "node ../../../node_modules/vite/bin/vite.js --config vite.config.mjs",
    cwd: fixture,
    url: "http://127.0.0.1:4179",
    env: { PORTAL_PROFILE_BROWSER_ONLY: "1" },
    reuseExistingServer: false,
    timeout: 30_000
  }
});
