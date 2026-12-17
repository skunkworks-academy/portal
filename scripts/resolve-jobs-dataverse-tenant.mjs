/**
 * Resolve the directory of the pinned Jobs environment from its own
 * unauthenticated Microsoft challenge, corroborated with Entra domain metadata.
 * Never guess a publisher or grant application privileges.
 */
import { appendFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
export const JOBS_ORIGIN = "https://sw.crm14.dynamics.com";
export const DOMAINS = Object.freeze({
  "skunkworks.digital": "338a8916-80d9-467c-a94a-7f61d04ef7d5",
  "skunkworks.africa": "972e8de4-e365-43a3-99ec-c86a0cc249e8"
});
const guid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
export function normalizeJobsOrigin(value = "") {
  const normalized = value.trim().replace(/\/$/, "");
  if (normalized && normalized !== JOBS_ORIGIN) throw Error("Refusing a non-approved Dataverse environment.");
  return JOBS_ORIGIN;
}
export function challengeTenant(header) {
  if (typeof header !== "string") return null;
  const tenants = new Set();
  for (const match of header.matchAll(/(?:^|[\s,])authorization_uri\s*=\s*(?:"([^"]+)"|([^,\s]+))/gi)) {
    try {
      const url = new URL(match[1] || match[2]);
      const path = url.pathname.match(/^\/([0-9a-f-]{36})\/oauth2(?:\/v2\.0)?\/authorize\/?$/i);
      if (url.origin !== "https://login.microsoftonline.com" || url.username || url.password || url.search || url.hash || !path || !guid.test(path[1])) return null;
      tenants.add(path[1].toLowerCase());
    } catch { return null; }
  }
  return tenants.size === 1 ? [...tenants][0] : null;
}
async function verifyDomain(fetcher, domain, expected) {
  try {
    const response = await fetcher("https://login.microsoftonline.com/" + domain + "/v2.0/.well-known/openid-configuration", {
      method: "GET", redirect: "error", cache: "no-store", signal: AbortSignal.timeout(8000)
    });
    if (!response.ok) return false;
    const value = await response.json();
    return value.issuer === "https://login.microsoftonline.com/" + expected + "/v2.0";
  } catch { return false; }
}
export async function discoverTenant(fetcher = fetch) {
  const verified = await Promise.all(Object.entries(DOMAINS).map(async ([domain, tenantId]) => ({
    domain, tenantId, verified: await verifyDomain(fetcher, domain, tenantId)
  })));
  let target = null;
  try {
    const response = await fetcher(JOBS_ORIGIN + "/api/data/v9.2/WhoAmI", {
      method: "GET", redirect: "manual", cache: "no-store", signal: AbortSignal.timeout(8000)
    });
    if (response.status === 401) target = challengeTenant(response.headers.get("www-authenticate"));
  } catch { /* No inference if the public challenge cannot be verified. */ }
  const authority = verified.find(item => item.verified && item.tenantId === target);
  return { domainChecks: verified.map(({domain, verified})=>({domain, verified})),
    targetRecognized: Boolean(authority),
    tenantId: authority?.tenantId ?? null, domain: authority?.domain ?? null,
    challengePresent: Boolean(target), observedTenantId: target };
}
export function deploymentTenant(result, configured = "") {
  const explicit = configured.trim().toLowerCase();
  if (explicit && !Object.values(DOMAINS).includes(explicit)) throw Error("Jobs tenant is not an approved directory.");
  if (explicit && result.observedTenantId && explicit !== result.observedTenantId) throw Error("Configured Jobs tenant does not match the environment authentication challenge.");
  if (!explicit && result.tenantId) return {tenantId:result.tenantId,source:"verified-environment"};
  if (explicit && result.tenantId) return {tenantId:explicit,source:"verified-configuration"};
  // An existing explicit setting may be retained through a transient discovery
  // outage. No new tenant is inferred or activated from a missing challenge.
  return {tenantId:explicit || "",source:explicit?"explicit-unverified-by-probe":"setup-required"};
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const origin = normalizeJobsOrigin(process.env.JOBS_DATAVERSE_URL || "");
  if (process.env.GITHUB_ENV) appendFileSync(process.env.GITHUB_ENV, "JOBS_DATAVERSE_URL=" + origin + "\n");
  const report = await discoverTenant();
  const selected = deploymentTenant(report, process.env.JOBS_DATAVERSE_TENANT_ID || "");
  const config = { prefixConfigured: Boolean(process.env.JOBS_DATAVERSE_PREFIX),
    appIdConfigured: Boolean(process.env.JOBS_DATAVERSE_CLIENT_ID),
    secretReferenceConfigured: Boolean(process.env.JOBS_DATAVERSE_SECRET_URI) };
  console.log(JSON.stringify({ ...report, source: selected.source, ...config }));
  if (selected.tenantId && selected.source !== "explicit-unverified-by-probe" && process.env.GITHUB_ENV) {
    appendFileSync(process.env.GITHUB_ENV, "JOBS_DATAVERSE_TENANT_ID=" + selected.tenantId + "\n");
  }
  if (!selected.tenantId || !config.prefixConfigured) {
    console.log("::warning::Jobs requires verified Dataverse directory, schema prefix and authorized application user.");
  }
}
