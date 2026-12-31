/**
 * Read-only Jobs API production audit.
 * Never collect tokens, applicant data or response bodies in report output.
 */
import { appendFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

export const HEALTH_URL = "https://api.skunkworksacademy.com/api/health/jobs";
export const PROTECTED_URL = "https://api.skunkworksacademy.com/api/jobs-workspace";
const SCHEMA = "skunkworks-academy/jobs-readiness/v1";

async function probe(fetcher, url) {
  try {
    return await fetcher(url, {
      method: "GET", redirect: "error", cache: "no-store",
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(15000)
    });
  } catch { return null; }
}
async function parseHealth(response) {
  if (!response || ![200, 503].includes(response.status)) return "unexpected";
  if (!/\bno-store\b/i.test(response.headers.get("cache-control") || "")) return "unexpected";
  let data;
  try {
    const raw = await response.text();
    if (raw.length > 4096) return "unexpected";
    data = JSON.parse(raw);
  } catch { return "unexpected"; }
  if (!data || typeof data !== "object" || Array.isArray(data)) return "unexpected";
  if (response.status === 200 && data.status === "ready") return "ready";
  if (response.status === 503 && data.status === "setup_required") return "setup_required";
  if (response.status === 503 && data.status === "unavailable") return "unavailable";
  return "unexpected";
}
export async function auditJobsReadiness(fetcher = fetch, date = () => new Date()) {
  const health = await probe(fetcher, HEALTH_URL);
  const readiness = await parseHealth(health);
  const protectedResponse = await probe(fetcher, PROTECTED_URL);
  const authDenied = [401, 403].includes(protectedResponse?.status);
  const noStore = /\bno-store\b/i.test(protectedResponse?.headers.get("cache-control") || "");
  return {
    schema: SCHEMA, checkedAt: date().toISOString(),
    health: { httpStatus: health?.status ?? null, readiness },
    protection: { httpStatus: protectedResponse?.status ?? null, authDenied, noStore },
    result: !authDenied || !noStore || readiness === "unexpected" ? "error" : readiness
  };
}
export function summary(report) {
  const status = report.result === "ready" ? "READY" :
    report.result === "setup_required" ? "SETUP REQUIRED" :
    report.result === "unavailable" ? "SERVICE UNAVAILABLE" : "PROBE FAILED";
  return [
    "## Academy Jobs production readiness",
    "",
    "**" + status + "** — " + report.checkedAt,
    "",
    "| Check | Result |", "| --- | --- |",
    "| Jobs health | HTTP " + (report.health.httpStatus ?? "no response") +
      "; " + report.health.readiness + " |",
    "| Authentication | HTTP " + (report.protection.httpStatus ?? "no response") +
      "; anonymous denied: " + report.protection.authDenied +
      "; cache disabled: " + report.protection.noStore + " |",
    "",
    "No applicant data, tokens, credentials or response bodies were collected.",
    "503 setup_required is a known configuration blocker, NOT proof of Jobs database readiness.",
    ""
  ].join("\n");
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const report = await auditJobsReadiness();
  console.log(JSON.stringify(report));
  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary(report));
  } else console.log(summary(report));
  if (report.result === "ready") {
    console.log("::notice::Jobs storage reports ready; authenticated user acceptance is still required.");
  } else if (report.result === "setup_required") {
    console.log("::warning::Jobs Dataverse storage is not configured; track P0 issue #16.");
  } else {
    console.error("::error::Jobs readiness or security audit failed.");
    process.exitCode = 1;
  }
}
