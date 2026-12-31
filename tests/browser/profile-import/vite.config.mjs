import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

if (process.env.PORTAL_PROFILE_BROWSER_ONLY !== "1") throw new Error("Set PORTAL_PROFILE_BROWSER_ONLY=1 for the isolated synthetic fixture.");
const fixture = fileURLToPath(new URL(".", import.meta.url));
const repository = resolve(fixture, "../../..");
const accountPage = resolve(repository, "src/AccountPages.tsx").replaceAll("\\", "/");
const syntheticApi = resolve(fixture, "profile-api.ts");
const realApi = resolve(repository, "src/api.ts").replaceAll("\\", "/");

export default defineConfig({
  root: fixture,
  publicDir: false,
  envDir: resolve(fixture, "no-environment-files"),
  envPrefix: "PORTAL_SYNTHETIC_FIXTURE_",
  cacheDir: resolve(repository, "artifacts/profile-import-browser/vite-cache"),
  define: { PORTAL_PROFILE_BROWSER_ONLY: "true" },
  plugins: [{
    name: "synthetic-profile-service-only",
    enforce: "pre",
    resolveId(source, importer) {
      if (source === "./api" && importer?.split("?")[0].replaceAll("\\", "/") === accountPage) return syntheticApi;
    },
    load(id) {
      if (id.split("?")[0].replaceAll("\\", "/") === realApi) throw new Error("Real Portal API must not load in synthetic browser acceptance.");
    }
  }, react()],
  server: { host: "127.0.0.1", port: 4179, strictPort: true, hmr: false, fs: { allow: [repository] } },
  build: { outDir: resolve(repository, "artifacts/profile-import-browser/fixture-build"), emptyOutDir: true }
});
