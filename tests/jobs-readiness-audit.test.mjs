import { test } from "vitest";
import assert from "node:assert/strict";
import { auditJobsReadiness, HEALTH_URL, PROTECTED_URL, summary } from "../scripts/jobs-readiness-audit.mjs";
const json = (status, payload, cache = "no-store") =>
  Response.json(payload, { status, headers: { "Cache-Control": cache } });
const denied = (status = 401, cache = "private, no-store") =>
  new Response("Auth required", { status, headers: { "Cache-Control": cache } });
const mock = (health, privateEndpoint) => async (url, opts) => {
  assert.ok([HEALTH_URL, PROTECTED_URL].includes(url), "unapproved network destination");
  assert.equal(opts.method, "GET");
  assert.equal(opts.redirect, "error");
  assert.equal(opts.cache, "no-store");
  return url === HEALTH_URL ? health : privateEndpoint;
};
const now = () => new Date("2026-12-01T12:00:00.000Z");
test("healthy storage still demands a protected private endpoint", async () => {
  const r = await auditJobsReadiness(mock(json(200,{status:"ready"}),denied()),now);
  assert.equal(r.result,"ready"); assert.equal(r.protection.authDenied,true);
  assert.equal(r.protection.noStore,true);
});
test("configured-but-not-ready is not a deployment readiness success", async () => {
  const r = await auditJobsReadiness(mock(json(503,{status:"setup_required"}),denied(403)),now);
  assert.equal(r.result,"setup_required");
  assert.equal(r.health.httpStatus,503);
  assert.match(summary(r),/SETUP REQUIRED/);
  assert.match(summary(r),/NOT proof/);
});
test("operational outage, anonymous exposure and cache mistakes fail closed", async () => {
  assert.equal((await auditJobsReadiness(mock(json(503,{status:"unavailable"}),denied()),now)).result,"unavailable");
  assert.equal((await auditJobsReadiness(mock(json(200,{status:"ready"}),new Response("",{status:200})),now)).result,"error");
  assert.equal((await auditJobsReadiness(mock(json(200,{status:"ready"}),denied(401,"public, max-age=3600")),now)).result,"error");
  assert.equal((await auditJobsReadiness(mock(json(200,{status:"ready"},"public"),denied()),now)).result,"error");
});
test("incorrect health code and malformed JSON never pass", async () => {
  for(const health of [
    json(200,{status:"setup_required"}), json(503,{status:"ready"}),
    new Response("<html>not json</html>",{status:200,headers:{"Cache-Control":"no-store"}})
  ]) assert.equal((await auditJobsReadiness(mock(health,denied()),now)).result,"error");
});
test("health response fields never become published applicant data", async () => {
  const r = await auditJobsReadiness(mock(json(200,{status:"ready",applicant:"secret-candidate",token:"secret-token"}),denied()),now);
  const out=JSON.stringify(r)+summary(r);
  assert.equal(r.result,"ready");
  assert.ok(!out.includes("secret-candidate")&&!out.includes("secret-token"));
  assert.deepEqual(Object.keys(r),["schema","checkedAt","health","protection","result"]);
});
test("network exception is redacted and reported as a failed audit", async () => {
  const r=await auditJobsReadiness(async()=>{throw Error("secret endpoint exception");},now);
  assert.equal(r.result,"error");
  assert.ok(!JSON.stringify(r).includes("secret endpoint exception"));
});
