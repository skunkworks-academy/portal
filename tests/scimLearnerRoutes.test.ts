import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HttpError } from "../api/http.js";
import type { HttpRequest, HttpResponseInit } from "@azure/functions";
const mocks = vi.hoisted(() => ({
  routes: new Map<string, {handler:(r:HttpRequest)=>Promise<HttpResponseInit>}>(),
  user: vi.fn(), list: vi.fn(), get: vi.fn(), put: vi.fn(), delete: vi.fn()
}));
vi.mock("@azure/functions", () => ({ app: { http: (name: string, route: {handler:(r:HttpRequest)=>Promise<HttpResponseInit>}) => mocks.routes.set(name, route) } }));
vi.mock("../api/auth.js", () => ({ requireUser: mocks.user }));
vi.mock("../api/lmsCosmosStore.js", () => ({ CosmosLmsStore: class {
  list = mocks.list; get = mocks.get; put = mocks.put; delete = mocks.delete;
} }));
import "../api/skunkieAssessmentFunctions.js";
import "../api/learnerPreferencesFunctions.js";
import "../api/careerApplicationFunctions.js";

const subject = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const entry = { id:"bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", organizationId:"academy",
  externalId:subject, userName:"learner@example.test", active:true,
  createdAt:"2026-01-01T00:00:00Z", modifiedAt:"2026-01-01T00:00:00Z" };
const request = { headers: new Headers(), params: {}, method: "GET" } as unknown as HttpRequest;
const names = ["skunkieLearnerAssessmentGet","studentIdrGet","learnerPreferencesGet","careerApplicationsList"];
beforeEach(() => {
  vi.stubEnv("SCIM_ENFORCE_PROVISIONED_USERS","true");
  vi.stubEnv("ENTRA_TENANT_ID","home");
  vi.stubEnv("LMS_HOME_ORGANIZATION_ID","academy");
  vi.stubEnv("LMS_COSMOS_ENDPOINT","https://academy.documents.azure.com");
  vi.stubEnv("LMS_COSMOS_DATABASE","academy");
  vi.stubEnv("LMS_COSMOS_CONTAINER","lms");
  mocks.user.mockReset().mockResolvedValue({tenantId:"home",subject,roles:[]});
  mocks.list.mockReset().mockResolvedValue([{...entry,active:false}]);
  mocks.get.mockReset().mockResolvedValue(null);
  mocks.put.mockReset();mocks.delete.mockReset();
});
afterEach(() => { vi.unstubAllEnvs(); vi.clearAllMocks(); });
describe("SCIM learner deprovisioning", () => {
  it.each(names)("denies a revoked learner on %s before reading private data",async name => {
    const route=mocks.routes.get(name);expect(route).toBeDefined();
    const response=await route!.handler(request);
    expect(response.status).toBe(403);
    expect(response.headers).toMatchObject({"Cache-Control":"private, no-store"});
    expect(mocks.list).toHaveBeenCalledWith("scimUsers","academy:");
    expect(mocks.get).not.toHaveBeenCalled();
    expect(mocks.put).not.toHaveBeenCalled();
    expect(mocks.delete).not.toHaveBeenCalled();
  });
  it("permits active provisioned users matched to the immutable Entra subject",async () => {
    mocks.list.mockImplementation(async (collection:string)=>collection==="scimUsers"?[{...entry}]:[]);
    for (const name of names) {
      const response=await mocks.routes.get(name)!.handler(request);
      expect(response.status).toBe(200);
    }
  });
  it("preserves the existing default-disabled enforcement policy",async () => {
    vi.stubEnv("SCIM_ENFORCE_PROVISIONED_USERS","false");
    mocks.list.mockResolvedValue([]);
    const response=await mocks.routes.get("skunkieLearnerAssessmentGet")!.handler(request);
    expect(response.status).toBe(200);
    expect(mocks.list).not.toHaveBeenCalled();
  });
  it("rejects invalid identity before accessing provisioning storage",async () => {
    mocks.user.mockRejectedValueOnce(new HttpError(401,"Sign in"));
    const response=await mocks.routes.get("learnerPreferencesGet")!.handler(request);
    expect(response.status).toBe(401);expect(mocks.list).not.toHaveBeenCalled();
  });
});

const partnerTenant = "aaaaaaaa-1111-4aaa-8aaa-aaaaaaaaaaaa";
const partnerPartition = "entra-" + partnerTenant;
function configurePartner() {
  vi.stubEnv("ACADEMY_PARTNER_LEARNER_TENANT_ID", partnerTenant);
  vi.stubEnv("SCIM_ENABLED", "true");
  vi.stubEnv("SCIM_PUBLIC_BASE_URL", "https://example.invalid/api/scim/v2");
  vi.stubEnv("SCIM_TOKEN_SIGNING_KEY", Buffer.alloc(32, 1).toString("base64url"));
  vi.stubEnv("SCIM_CLIENTS_JSON", JSON.stringify([{clientId:"partner",organizationId:partnerPartition,
    entraTenantId:partnerTenant,enabled:true,secretHashes:[{salt:"a".repeat(32),hash:"b".repeat(128),expiresAt:"2099-01-01T00:00:00Z"}]}]));
  vi.stubEnv("SCIM_ENFORCE_PROVISIONED_USERS", "false");
  mocks.user.mockResolvedValue({tenantId:partnerTenant,subject:partnerTenant+":"+subject,directoryObjectId:subject,roles:[]});
}
describe("approved external partner private learner routes", () => {
  const partnerNames = names.filter(name => name !== "careerApplicationsList");
  it.each(partnerNames)("denies inactive partner on %s despite disabled global enforcement", async name => {
    configurePartner();
    mocks.list.mockResolvedValue([{...entry,organizationId:partnerPartition,active:false}]);
    expect((await mocks.routes.get(name)!.handler(request)).status).toBe(403);
    expect(mocks.list).toHaveBeenCalledWith("scimUsers",partnerPartition+":");
    expect(mocks.get).not.toHaveBeenCalled();
  });
  it.each(partnerNames)("allows provisioned partner on %s using namespaced learner storage", async name => {
    configurePartner();
    mocks.list.mockResolvedValue([{...entry,organizationId:partnerPartition,active:true}]);
    expect((await mocks.routes.get(name)!.handler(request)).status).toBe(200);
    expect(mocks.get.mock.calls[0][1]).toBe("academy:"+partnerTenant+":"+subject);
  });
});
