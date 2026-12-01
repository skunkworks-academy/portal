import test from "node:test";
import assert from "node:assert/strict";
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
