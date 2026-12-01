import { describe, expect, it } from "vitest";
import { challengeTenant, discoverTenant, deploymentTenant, normalizeJobsOrigin, DOMAINS, JOBS_ORIGIN } from "../scripts/resolve-jobs-dataverse-tenant.mjs";
const africa=DOMAINS["skunkworks.africa"],digital=DOMAINS["skunkworks.digital"];
const challenge=(id)=>'Bearer authorization_uri="https://login.microsoftonline.com/'+id+'/oauth2/authorize"';
const fixture=(target,verified=true)=>async(url,options)=>{
  expect(options.redirect).toBe(url.startsWith(JOBS_ORIGIN)?"manual":"error");
  if(url.startsWith(JOBS_ORIGIN))return new Response(null,{status:401,headers:{"www-authenticate":challenge(target)}});
  const domain=Object.keys(DOMAINS).find(d=>url.includes("/"+d+"/"));
  return Response.json({issuer:"https://login.microsoftonline.com/"+(verified?DOMAINS[domain]:digital)+"/v2.0"});
};
describe("Jobs environment directory verification",()=>{
  it("resolves the Africa directory only from matched Microsoft metadata and the environment challenge",async()=>{
    const result=await discoverTenant(fixture(africa));
    expect(result).toMatchObject({tenantId:africa,domain:"skunkworks.africa",targetRecognized:true});
    expect(deploymentTenant(result)).toEqual({tenantId:africa,source:"verified-environment"});
    expect(()=>deploymentTenant(result,digital)).toThrow();
  });
  it("recognizes Digital without mistaking hosting identity for the Dataverse directory",async()=>{
    const result=await discoverTenant(fixture(digital));
    expect(result.tenantId).toBe(digital);
    expect(deploymentTenant(result,digital).source).toBe("verified-configuration");
  });
  it("does not infer tenants from missing or inconsistent discovery",async()=>{
    const result=await discoverTenant(fixture(africa,false));
    expect(result.tenantId).toBeNull();
    expect(deploymentTenant(result).tenantId).toBe("");
    expect(deploymentTenant(result,africa).source).toBe("explicit-unverified-by-probe");
    expect(()=>deploymentTenant(result,"11111111-1111-1111-1111-111111111111")).toThrow();
  });
  it("rejects non-Microsoft, non-GUID and conflicting authorization challenge values",()=>{
    expect(challengeTenant(challenge(africa))).toBe(africa);
    expect(challengeTenant(challenge("common"))).toBeNull();
    expect(challengeTenant(challenge(africa).replace("login.microsoftonline.com","evil.example"))).toBeNull();
    expect(challengeTenant(challenge(africa)+","+challenge(digital))).toBeNull();
    expect(challengeTenant(null)).toBeNull();
  });
});

describe("environment normalization and fail-closed mismatch", () => {
  it("accepts only the canonical Jobs origin with an optional trailing slash", () => {
    expect(normalizeJobsOrigin(JOBS_ORIGIN + "/")).toBe(JOBS_ORIGIN);
    expect(normalizeJobsOrigin("")).toBe(JOBS_ORIGIN);
    expect(() => normalizeJobsOrigin("https://org5419d8b2.crm4.dynamics.com")).toThrow();
    expect(() => normalizeJobsOrigin(JOBS_ORIGIN + "/api")).toThrow();
    expect(() => normalizeJobsOrigin(JOBS_ORIGIN + ".evil.example")).toThrow();
  });
  it("rejects an explicitly configured tenant contradicted by a challenge even without discovery corroboration", async () => {
    const result = await discoverTenant(fixture(africa, false));
    expect(result.tenantId).toBeNull();
    expect(result.observedTenantId).toBe(africa);
    expect(() => deploymentTenant(result, digital)).toThrow();
  });
});
