import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";
import { preflight, scopedToken, validContext } from "./jobs-dataverse-access-preflight.mjs";
import { DOMAINS, JOBS_ORIGIN } from "./resolve-jobs-dataverse-tenant.mjs";
const tenant = DOMAINS["skunkworks.digital"];
const subscription = "11111111-1111-4111-8111-111111111111";
const id = "22222222-2222-4222-8222-222222222222";
const ctx = { tenantId: tenant, subscriptionId: subscription };
const jwt = (claims = {}) => "e30." + Buffer.from(JSON.stringify({
  tid: tenant, aud: JOBS_ORIGIN, exp: Math.floor(Date.now()/1000) + 3600, ...claims
})).toString("base64url") + ".fixture";
const args = { context: ctx, expectedTenant: tenant, expectedSubscription: subscription };
const who = () => Response.json({ OrganizationId: id, UserId: id, BusinessUnitId: id });
function mockFetch(resolve) {
  const calls = [];
  return { calls, fetcher: async (url, options) => {
    assert.equal(url.origin, JOBS_ORIGIN);
    assert.ok(url.pathname.startsWith("/api/data/v9.2/"));
    assert.equal(options.method, "GET");
    assert.equal(options.redirect, "error");
    assert.equal(options.cache, "no-store");
    calls.push(url);
    return resolve(url);
  }};
}
test("wrong Azure tenant/subscription and wrong token audience never contact Dataverse", async () => {
  const f = mockFetch(() => { throw Error("unexpected fetch"); });
  assert.equal(validContext(ctx, tenant, subscription), true);
  assert.equal(scopedToken(jwt()), true);
  assert.equal(scopedToken(jwt({tid:DOMAINS["skunkworks.africa"]})), false);
  assert.equal(scopedToken(jwt({aud:"https://wrong.crm4.dynamics.com"})), false);
  assert.equal(scopedToken(jwt({exp:0})), false);
  const invalid = await preflight({...args, context:{...ctx,subscriptionId:id},token:jwt(),fetcher:f.fetcher});
  assert.equal(invalid.result,"context-unverified");
  const wrong = await preflight({...args,token:jwt({aud:"https://graph.microsoft.com"}),fetcher:f.fetcher});
  assert.equal(wrong.result,"token-unavailable-or-scope-mismatch");
  assert.equal(f.calls.length,0);
});
test("denied deployment identity stops before solution or candidate metadata", async () => {
  const f = mockFetch(() => new Response("private provider details",{status:403}));
  const report = await preflight({...args,token:jwt(),fetcher:f.fetcher});
  assert.equal(report.result,"deployment-identity-not-accepted");
  assert.equal(report.whoAmIStatus,403);
  assert.equal(f.calls.length,1);
  assert.ok(!JSON.stringify(report).includes("private provider details"));
});
const challenge = (directory, resource = JOBS_ORIGIN + "/") =>
  `Bearer authorization_uri=https://login.microsoftonline.com/${directory}/oauth2/authorize, resource_id=${resource}`;
test("a different environment directory is diagnosed without switching identity or reading metadata", async () => {
  for (const directory of [DOMAINS["skunkworks.africa"], id]) {
    const f = mockFetch(() => new Response("private provider details", {
      status:401, headers:{"www-authenticate":challenge(directory)}
    }));
    const report = await preflight({...args,token:jwt(),fetcher:f.fetcher});
    assert.equal(report.azureContextVerified,true);
    assert.equal(report.tokenScopeVerified,true);
    assert.equal(report.whoAmIStatus,401);
    assert.equal(report.environmentTenantMatchesDeployment,false);
    assert.equal(report.identityAccepted,false);
    assert.equal(report.solutionState,"not-checked");
    assert.equal(report.result,"deployment-directory-mismatch");
    assert.deepEqual(report.tables,{});
    assert.equal(f.calls.length,1);
    for (const privateValue of [directory,jwt(),"private provider details",challenge(directory)]) {
      assert.ok(!JSON.stringify(report).includes(privateValue));
    }
  }
});
test("a matching directory challenge does not imply the application user is accepted", async () => {
  const f = mockFetch(() => new Response("",{status:401,headers:{"www-authenticate":challenge(tenant)}}));
  const report = await preflight({...args,token:jwt(),fetcher:f.fetcher});
  assert.equal(report.environmentTenantMatchesDeployment,true);
  assert.equal(report.result,"deployment-identity-not-accepted");
  assert.equal(report.identityAccepted,false);
  assert.equal(f.calls.length,1);
});
test("quoted Bearer parameters and case variants retain the directory diagnostic", async () => {
  for (const directory of [tenant, DOMAINS["skunkworks.africa"]]) {
    const header = `bEaReR realm="", RESOURCE_ID="${JOBS_ORIGIN}/", AUTHORIZATION_URI="https://login.microsoftonline.com/${directory}/oauth2/authorize"`;
    const f = mockFetch(() => new Response("", {status:401,headers:{"www-authenticate":header}}));
    const report = await preflight({...args,token:jwt(),fetcher:f.fetcher});
    assert.equal(report.environmentTenantMatchesDeployment,directory === tenant);
    assert.equal(report.identityAccepted,false);
    assert.equal(f.calls.length,1);
  }
});
test("duplicate authorities, other schemes and malformed parameters cannot establish a directory", async () => {
  const authority = `authorization_uri=https://login.microsoftonline.com/${DOMAINS["skunkworks.africa"]}/oauth2/authorize`;
  const resource = `resource_id=${JOBS_ORIGIN}/`;
  const headers = [
    `Bearer ${authority}, ${authority}, ${resource}`,
    `Basic ${authority}, ${resource}`,
    `Bearer ${authority}, Basic ${resource}`,
    `Bearer realm="embedded ${authority}, ${resource}", error=denied`,
    `Bearer ${authority}, ${resource},`,
    `Bearer ${authority} ${resource}`,
    `Bearer ${authority}, ${resource}, realm="unterminated`,
    `Bearer ${authority}, resource_id="${JOBS_ORIGIN}/"suffix`
  ];
  for (const header of headers) {
    const f = mockFetch(() => new Response("",{status:401,headers:{"www-authenticate":header}}));
    const report = await preflight({...args,token:jwt(),fetcher:f.fetcher});
    assert.equal(report.environmentTenantMatchesDeployment,null,header);
    assert.equal(report.result,"deployment-identity-not-accepted");
    assert.equal(report.identityAccepted,false);
    assert.equal(report.solutionState,"not-checked");
    assert.deepEqual(report.tables,{});
    assert.equal(f.calls.length,1);
  }
});
test("ambiguous, untrusted or unrelated challenges remain an unclassified identity denial", async () => {
  const africa=DOMAINS["skunkworks.africa"];
  const headers=[
    "", challenge("common"), challenge(africa).replace("login.microsoftonline.com","evil.example"),
    challenge(africa,"https://wrong.crm4.dynamics.com/"),
    challenge(africa,JOBS_ORIGIN+"/?untrusted=1"),
    challenge(africa).split(", resource_id=")[0],
    challenge(africa)+", resource_id="+JOBS_ORIGIN+"/",
    challenge(africa)+", "+challenge(tenant),
    challenge(africa)+", trace="+"x".repeat(8192)
  ];
  for (const header of headers) {
    const f=mockFetch(()=>new Response("",{status:401,headers:{"www-authenticate":header}}));
    const report=await preflight({...args,token:jwt(),fetcher:f.fetcher});
    assert.equal(report.environmentTenantMatchesDeployment,null);
    assert.equal(report.result,"deployment-identity-not-accepted");
    assert.equal(f.calls.length,1);
  }
});
test("a non-401 response cannot supply the environment directory diagnostic", async () => {
  const f=mockFetch(()=>new Response("",{status:403,headers:{"www-authenticate":challenge(DOMAINS["skunkworks.africa"])}}));
  const report=await preflight({...args,token:jwt(),fetcher:f.fetcher});
  assert.equal(report.environmentTenantMatchesDeployment,null);
  assert.equal(report.result,"deployment-identity-not-accepted");
  assert.equal(f.calls.length,1);
});
test("missing Jobs solution is not treated as ready or created automatically", async () => {
  const f = mockFetch(url => url.pathname.endsWith("/WhoAmI") ? who() : Response.json({value:[]}));
  const report = await preflight({...args,token:jwt(),fetcher:f.fetcher});
  assert.equal(report.identityAccepted,true);
  assert.equal(report.result,"schema-provisioning-required");
  assert.equal(report.solutionState,"missing");
  assert.equal(f.calls.length,2);
  assert.equal(f.calls[1].searchParams.get("$filter"),"uniquename eq 'SkunkworksAcademyJobs'");
  assert.ok(!JSON.stringify(report).includes(id));
});
test("inspect exact solution, publisher and table metadata only; do not assert runtime readiness", async () => {
  const f = mockFetch(url => {
    if (url.pathname.endsWith("/WhoAmI")) return who();
    if (url.pathname.endsWith("/solutions")) return Response.json({value:[{
      uniquename:"SkunkworksAcademyJobs",ismanaged:false,_publisherid_value:id
    }]});
    if (url.pathname.includes("/publishers(")) return Response.json({customizationprefix:"sw"});
    const logical = decodeURIComponent(url.pathname).match(/LogicalName='([^']+)'/)?.[1];
    assert.ok(["sw_jobprofile","sw_jobvacancy","sw_jobentry"].includes(logical));
    return Response.json({LogicalName:logical,EntitySetName:logical+"s",PrimaryIdAttribute:logical+"id"});
  });
  const report = await preflight({...args,token:jwt(),fetcher:f.fetcher});
  assert.equal(report.publisherPrefix,"sw");
  assert.equal(report.result,"table-metadata-present-runtime-identity-unverified");
  assert.equal(f.calls.length,6);
  assert.ok(Object.values(report.tables).every(x=>x.metadataVerified));
  assert.ok(!JSON.stringify(report).includes(id));
});
test("untrusted or malformed publisher prevents further metadata requests", async () => {
  const f=mockFetch(url=>{
    if(url.pathname.endsWith("/WhoAmI"))return who();
    if(url.pathname.endsWith("/solutions"))return Response.json({value:[{uniquename:"SkunkworksAcademyJobs",ismanaged:false,_publisherid_value:id}]});
    return Response.json({customizationprefix:"bad'prefix"});
  });
  const report=await preflight({...args,token:jwt(),fetcher:f.fetcher});
  assert.equal(report.result,"publisher-metadata-unavailable");
  assert.equal(report.publisherPrefix,null);
  assert.equal(f.calls.length,3);
});

test("CLI fails a denied token acquisition without exposing CLI output", () => {
  const directory = mkdtempSync(join(tmpdir(), "jobs-dataverse-preflight-"));
  const summaryPath = join(directory, "summary.md");
  const privateOutput = "credential-fixture-do-not-log";
  const privateError = "private-provider-error-fixture";
  try {
    writeFileSync(join(directory, "az"), `#!/usr/bin/env node
const command = process.argv.slice(2);
if (command[0] === "account" && command[1] === "show") {
  process.stdout.write(${JSON.stringify(JSON.stringify(ctx))});
} else if (command[0] === "account" && command[1] === "get-access-token") {
  process.stdout.write(${JSON.stringify(privateOutput)});
  process.stderr.write(${JSON.stringify(privateError)});
  process.exitCode = 1;
} else {
  process.exitCode = 2;
}
`, { mode: 0o700 });
    const result = spawnSync(process.execPath, [fileURLToPath(new URL(
      "./jobs-dataverse-access-preflight.mjs", import.meta.url
    ))], {
      encoding: "utf8", timeout: 10000,
      env: { ...process.env, PATH: directory + delimiter + (process.env.PATH || ""),
        AZURE_TENANT_ID: tenant, AZURE_SUBSCRIPTION_ID: subscription,
        GITHUB_STEP_SUMMARY: summaryPath }
    });
    assert.ifError(result.error);
    assert.equal(result.signal, null);
    assert.equal(result.status, 1);
    const report = JSON.parse(result.stdout.split(/\r?\n/).find(line => line.startsWith("{")));
    assert.equal(report.azureContextVerified, true);
    assert.equal(report.tokenScopeVerified, false);
    assert.equal(report.whoAmIStatus, null);
    assert.equal(report.result, "token-unavailable-or-scope-mismatch");
    assert.equal(result.stderr, "");
    const summary = readFileSync(summaryPath, "utf8");
    assert.ok(summary.includes(report.result));
    for (const output of [result.stdout, result.stderr, summary]) {
      assert.ok(!output.includes(privateOutput));
      assert.ok(!output.includes(privateError));
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

