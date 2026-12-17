/** Read-only preflight. The Azure deployment identity is not the Jobs runtime
 * identity. No candidate records, access tokens, error bodies or identity IDs
 * from WhoAmI are logged. Never grant roles or create metadata here.
 */
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { appendFileSync } from "node:fs";
import { JOBS_ORIGIN, DOMAINS, challengeTenant } from "./resolve-jobs-dataverse-tenant.mjs";

const digital = DOMAINS["skunkworks.digital"];
const root = JOBS_ORIGIN + "/api/data/v9.2/";
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const solutionName = "SkunkworksAcademyJobs";
const tables = ["jobprofile", "jobvacancy", "jobentry"];
const guid = value => typeof value === "string" && uuid.test(value);
const prefixValid = value => typeof value === "string" && /^[a-z][a-z0-9]{0,7}$/.test(value);
function cli(args) {
  return execFileSync("az", args, {
    encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 25000,
    maxBuffer: 256 * 1024
  }).trim();
}
function environmentChallengeTenant(header) {
  if (typeof header !== "string" || header.length > 8192) return null;
  // Accept a single Bearer challenge only. Parse complete parameters so text
  // inside a quoted realm cannot masquerade as an authority or resource.
  const bearer = /^Bearer[ \t]+(.+)$/i.exec(header.trim());
  if (!bearer) return null;
  const params = new Map();
  const parameter = /([a-z_][a-z0-9_]*)[ \t]*=[ \t]*(?:"([^"\\\x00-\x1f\x7f]*)"|([^,\s"\\\x00-\x1f\x7f]+))[ \t]*(?:,[ \t]*(?=\S)|$)/giy;
  let offset = 0;
  while (offset < bearer[1].length) {
    const match = parameter.exec(bearer[1]);
    if (!match || params.has(match[1].toLowerCase())) return null;
    params.set(match[1].toLowerCase(), match[2] ?? match[3]);
    offset = parameter.lastIndex;
  }
  if (!params.has("authorization_uri") || !params.has("resource_id")) return null;
  const tenant = challengeTenant("authorization_uri=" + JSON.stringify(params.get("authorization_uri")));
  const resource = params.get("resource_id");
  return resource === JOBS_ORIGIN || resource === JOBS_ORIGIN + "/" ? tenant : null;
}

export function validContext(context, expectedTenant, expectedSubscription) {
  return guid(expectedTenant) && guid(expectedSubscription) &&
    expectedTenant.toLowerCase() === digital &&
    context?.tenantId?.toLowerCase() === digital &&
    context?.subscriptionId?.toLowerCase() === expectedSubscription.toLowerCase();
}
export function scopedToken(token) {
  try {
    const parts = token.split(".");
    if (parts.length !== 3 || !parts[1] || token.length > 32000) return false;
    // This is an outbound routing guard, not a replacement for Microsoft's
    // signature validation. WhoAmI must accept the CLI-issued token.
    const claims = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
    return claims.tid?.toLowerCase() === digital &&
      typeof claims.aud === "string" &&
      claims.aud.replace(/\/$/, "") === JOBS_ORIGIN &&
      Number.isFinite(claims.exp) && claims.exp > Date.now() / 1000;
  } catch { return false; }
}
async function read(fetcher, token, path) {
  const url = new URL(path, root);
  if (url.origin !== JOBS_ORIGIN || !url.pathname.startsWith("/api/data/v9.2/")) {
    throw Error("Non-approved Dataverse metadata endpoint.");
  }
  try {
    const response = await fetcher(url, {
      method: "GET", redirect: "error", cache: "no-store",
      headers: { Authorization: "Bearer " + token, Accept: "application/json",
        "OData-Version": "4.0", "OData-MaxVersion": "4.0" },
      signal: AbortSignal.timeout(10000)
    });
    if (response.status !== 200) return {
      status: response.status, data: null,
      // The pinned endpoint's 401 challenge can identify a directory mismatch.
      // Never log the header, change authority or retry with another identity.
      challengeTenant: response.status === 401
        ? environmentChallengeTenant(response.headers.get("www-authenticate")) : null
    };
    const body = await response.text();
    if (body.length > 65536) return { status: 200, data: null };
    try { return { status: 200, data: JSON.parse(body) }; }
    catch { return { status: 200, data: null }; }
  } catch { return { status: null, data: null }; }
}

export async function preflight({ token, context, expectedTenant, expectedSubscription, fetcher = fetch }) {
  const report = { schema: "skunkworks-academy/jobs-dataverse-preflight/v1",
    azureContextVerified: validContext(context, expectedTenant, expectedSubscription),
    tokenScopeVerified: false, whoAmIStatus: null,
    environmentTenantMatchesDeployment: null, identityAccepted: false,
    solutionStatus: null, solutionState: "not-checked", publisherStatus: null,
    publisherPrefix: null, tables: {}, result: "context-unverified" };
  if (!report.azureContextVerified) return report;
  if (!token || !scopedToken(token)) { report.result = "token-unavailable-or-scope-mismatch"; return report; }
  report.tokenScopeVerified = true;
  const who = await read(fetcher, token, "WhoAmI");
  report.whoAmIStatus = who.status;
  if (who.challengeTenant) {
    report.environmentTenantMatchesDeployment = who.challengeTenant === digital;
    if (!report.environmentTenantMatchesDeployment) {
      report.result = "deployment-directory-mismatch";
      return report;
    }
  }
  if (who.status !== 200 || !guid(who.data?.OrganizationId) ||
      !guid(who.data?.UserId) || !guid(who.data?.BusinessUnitId)) {
    report.result = "deployment-identity-not-accepted";
    return report;
  }
  report.identityAccepted = true;
  const query = new URLSearchParams({
    "$select": "uniquename,ismanaged,_publisherid_value",
    "$filter": "uniquename eq '" + solutionName + "'", "$top": "2"
  });
  const solution = await read(fetcher, token, "solutions?" + query);
  report.solutionStatus = solution.status;
  if (solution.status !== 200 || !Array.isArray(solution.data?.value) || solution.data?.["@odata.nextLink"]) {
    report.result = "solution-metadata-unavailable";
    return report;
  }
  if (!solution.data.value.length) {
    report.solutionState = "missing";
    report.result = "schema-provisioning-required";
    return report;
  }
  const selected = solution.data.value[0];
  if (solution.data.value.length !== 1 || selected?.uniquename !== solutionName ||
      typeof selected.ismanaged !== "boolean" || !guid(selected._publisherid_value)) {
    report.result = "solution-metadata-invalid";
    return report;
  }
  report.solutionState = selected.ismanaged ? "managed" : "unmanaged";
  const publisher = await read(fetcher, token, "publishers(" + selected._publisherid_value +
    ")?$select=customizationprefix");
  report.publisherStatus = publisher.status;
  if (publisher.status !== 200 || !prefixValid(publisher.data?.customizationprefix)) {
    report.result = "publisher-metadata-unavailable";
    return report;
  }
  report.publisherPrefix = publisher.data.customizationprefix;
  for (const name of tables) {
    const logical = report.publisherPrefix + "_" + name;
    const query = "?$select=LogicalName,EntitySetName,PrimaryIdAttribute";
    const table = await read(fetcher, token, "EntityDefinitions(LogicalName='" + logical + "')" + query);
    report.tables[name] = { status: table.status,
      metadataVerified: table.status === 200 && table.data?.LogicalName === logical &&
        table.data?.PrimaryIdAttribute === logical + "id" &&
        typeof table.data?.EntitySetName === "string" && /^[a-z][a-z0-9_]*$/.test(table.data.EntitySetName) };
  }
  report.result = Object.values(report.tables).every(t => t.metadataVerified)
    ? "table-metadata-present-runtime-identity-unverified"
    : "schema-incomplete-or-metadata-denied";
  return report;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  // Run only with the existing approved Digital subscription context.
  // CLI stdout and stderr for token acquisition never reach Actions logs.
  let context = null, token = "";
  const expectedTenant = process.env.AZURE_TENANT_ID || "";
  const expectedSubscription = process.env.AZURE_SUBSCRIPTION_ID || "";
  try {
    context = JSON.parse(cli(["account", "show", "--query",
      "{tenantId:tenantId,subscriptionId:id}", "-o", "json", "--only-show-errors"]));
    if (validContext(context, expectedTenant, expectedSubscription)) {
      token = cli(["account", "get-access-token", "--resource", JOBS_ORIGIN,
        "--query", "accessToken", "-o", "tsv", "--only-show-errors"]);
    }
  } catch { /* A missing or denied token is a configuration blocker. */ }
  const report = await preflight({ token, context, expectedTenant, expectedSubscription });
  console.log(JSON.stringify(report));
  const summary = [
    "## Read-only Jobs Dataverse preflight",
    "",
    "**" + report.result + "**",
    "",
    "Azure hosting identity accepted by dedicated Dataverse: " + report.identityAccepted,
    "Environment challenge matches the deployment directory: " +
      (report.environmentTenantMatchesDeployment === null ? "not established" : report.environmentTenantMatchesDeployment),
    "Jobs solution: " + report.solutionState,
    "Publisher prefix: " + (report.publisherPrefix || "not verified"),
    "",
    "No candidate records or credentials were logged. Metadata presence does not establish schema completeness, runtime permissions, or recruitment readiness.",
    ""
  ].join("\n");
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
  if (report.result !== "table-metadata-present-runtime-identity-unverified") {
    console.log("::error::Dataverse preflight requires investigation or authorized configuration. Issue skunkworks-academy/jobs#16 remains open.");
    process.exitCode = 1;
  }
}

