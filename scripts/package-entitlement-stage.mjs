import assert from "node:assert/strict";
import { mkdir, readFile, writeFile, copyFile, rm } from "node:fs/promises";
import { join } from "node:path";

const out = "entitlement-stage-package";
const modules = [
  "entitlementOnlyEntrypoint", "entitlementStageConfig", "courseEntitlementFunctions",
  "enrolmentService", "courseEntitlements", "coursePublication", "auth", "config", "http"
];
await rm(out, { recursive: true, force: true });
await mkdir(join(out, "api-dist", "api"), { recursive: true });
const registrations = [];
for (const module of modules) {
  const source = join("api-dist", "api", module + ".js");
  const content = await readFile(source, "utf8");
  for (const [, dependency] of content.matchAll(/(?:from\s+|import\s*(?:\(\s*)?)["'](\.[^"']+)["']/g)) {
    assert.ok(modules.some(name => dependency === "./" + name + ".js"), "Unexpected emitted runtime dependency: " + dependency);
  }
  for (const match of content.matchAll(/app\.http\(["']([^"']+)["']/g)) registrations.push(match[1]);
  await copyFile(source, join(out, source));
}
assert.deepEqual(registrations, ["verifyCourseEntitlement"]);
const route = await readFile(join(out, "api-dist/api/courseEntitlementFunctions.js"), "utf8");
assert.match(route, /methods:\s*\["GET"\]/);
assert.match(route, /route:\s*"course-entitlement"/);
const pkg = JSON.parse(await readFile("package.json", "utf8"));
pkg.main = "api-dist/api/entitlementOnlyEntrypoint.js";
delete pkg.scripts;
await writeFile(join(out, "package.json"), JSON.stringify(pkg, null, 2) + "\n");
await copyFile("package-lock.json", join(out, "package-lock.json"));
await copyFile("host.json", join(out, "host.json"));
console.log("Isolated entitlement package: one GET route, explicit staging guard, no deployment.");
