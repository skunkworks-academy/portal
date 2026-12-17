import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { auditOpenIssues, validateManifest } from "./open-issue-acceptance.mjs";
const data=JSON.parse(readFileSync(new URL("../docs/open-issue-acceptance.json",import.meta.url),"utf8"));
test("every known open issue has a unique release acceptance gate",()=>{
  assert.deepEqual(validateManifest(data),[]);
  const refs=new Set(data.issues.map(x=>x.repository+"#"+x.number));
  // Regression baseline, not a permanently frozen issue count.
  const baseline=[73,112,114,115,118,121,122,128,138,140,142,148,150,164]
    .map(n=>"skunkworks-academy/portal#"+n);
  baseline.push("skunkworks-academy/jobs#16");
  for(const ref of baseline)assert.ok(refs.has(ref),"Missing initial acceptance gate: "+ref);
});
test("detects missing repositories instead of falsely reporting their issues closed",()=>{
  const missing={...data,repositories:["skunkworks-academy/portal"]};
  assert.ok(validateManifest(missing).some(x=>x.includes("Repository coverage")));
});
test("rejects fake acceptance or duplicate records",()=>{
  const dup={...data,issues:[...data.issues,data.issues[0]]};
  assert.ok(validateManifest(dup).some(x=>x.includes("Duplicate")));
  const fake={...data,issues:[{...data.issues[0],closure:"complete"}]};
  assert.ok(validateManifest(fake).some(x=>x.includes("Never declare closure")));
});
test("distinguishes open, unmapped and historical issues without claiming release",async()=>{
  const fetcher=async url=>{
    const jobs=url.includes("/jobs/"); const issues=jobs?[{number:16},{number:19}]:[{number:73},{number:150},{number:999,pull_request:{}}];
    return Response.json(issues);
  };
  const report=await auditOpenIssues(data,fetcher);
  assert.equal(report.openCount,4);
  assert.ok(report.unmapped.includes("skunkworks-academy/jobs#19"));
  assert.ok(report.historical.includes("skunkworks-academy/portal#164"));
  assert.ok(!JSON.stringify(report).includes("personal email"));
});
