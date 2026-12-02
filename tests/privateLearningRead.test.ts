import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HttpError } from "../api/http.js";
import type { HttpRequest, HttpResponseInit } from "@azure/functions";

const mocks = vi.hoisted(() => ({
  routes: new Map<string, { handler: (request: HttpRequest) => Promise<HttpResponseInit> }>(),
  requireUser: vi.fn(), get: vi.fn(), put: vi.fn(), delete: vi.fn()
}));
vi.mock("@azure/functions", () => ({ app: { http: (name: string, route: never) => mocks.routes.set(name, route) } }));
vi.mock("../api/auth.js", () => ({ requireUser: mocks.requireUser }));
vi.mock("../api/lmsCosmosStore.js", () => ({ CosmosLmsStore: class {
  get = mocks.get; put = mocks.put; delete = mocks.delete;
} }));
import "../api/skunkieAssessmentFunctions.js";

const request = { headers: new Headers() } as HttpRequest;
beforeEach(() => {
  vi.stubEnv("ENTRA_TENANT_ID", "home-tenant");
  vi.stubEnv("LMS_HOME_ORGANIZATION_ID", "academy");
  vi.stubEnv("LMS_COSMOS_ENDPOINT", "https://example.documents.azure.com");
  vi.stubEnv("LMS_COSMOS_DATABASE", "academy");
  vi.stubEnv("LMS_COSMOS_CONTAINER", "lms");
  mocks.requireUser.mockResolvedValue({ tenantId: "home-tenant", subject: "verified-learner", roles: [] });
});
afterEach(() => { vi.unstubAllEnvs(); vi.resetAllMocks(); });

describe.each([
  ["studentIdrGet", "student-idr-v1"],
  ["skunkieLearnerAssessmentGet", "skunkie-assessment-v1"]
])("private read %s", (routeName, collection) => {
  it("reads only the verified learner key, without a role requirement or any write", async () => {
    mocks.get.mockResolvedValue(null);
    const result = await mocks.routes.get(routeName)!.handler(request);
    expect(result.status).toBe(200);
    expect(result.jsonBody).toBeNull();
    expect(result.headers).toMatchObject({ "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" });
    expect(mocks.get).toHaveBeenCalledWith(collection, "academy:verified-learner");
    expect(mocks.put).not.toHaveBeenCalled();
    expect(mocks.delete).not.toHaveBeenCalled();
  });
  it("rejects external membership before touching storage", async () => {
    mocks.requireUser.mockResolvedValue({ tenantId: "external-tenant", subject: "other-learner", roles: ["Portal.Admin"] });
    const result = await mocks.routes.get(routeName)!.handler(request);
    expect(result.status).toBe(403);
    expect(result.headers).toMatchObject({ "Cache-Control": "private, no-store" });
    expect(result.body).toContain("membership is not provisioned");
    expect(mocks.get).not.toHaveBeenCalled();
  });
  it("preserves scope denial and distinguishes missing storage", async () => {
    mocks.requireUser.mockRejectedValueOnce(new HttpError(403, "A delegated Portal API access_as_user scope is required."));
    expect((await mocks.routes.get(routeName)!.handler(request)).status).toBe(403);
    expect(mocks.get).not.toHaveBeenCalled();
    vi.stubEnv("LMS_COSMOS_ENDPOINT", "");
    expect((await mocks.routes.get(routeName)!.handler(request)).status).toBe(503);
  });
});

describe("Africa learner private records", () => {
  it("uses the tenant-qualified record key instead of a Digital learner's record", async () => {
    const africa = "972e8de4-e365-43a3-99ec-c86a0cc249e8";
    const oid = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
    const subject = africa + ":" + oid;
    vi.stubEnv("ENTRA_TENANT_ID", "338a8916-80d9-467c-a94a-7f61d04ef7d5");
    mocks.requireUser.mockResolvedValue({ tenantId: africa, subject, roles: [] });
    mocks.get.mockResolvedValue(null);
    const response = await mocks.routes.get("skunkieLearnerAssessmentGet")!.handler(request);
    expect(response.status).toBe(200);
    expect(mocks.get).toHaveBeenCalledWith("skunkie-assessment-v1", "academy:" + subject);
    expect(mocks.get).not.toHaveBeenCalledWith("skunkie-assessment-v1", "academy:" + oid);
  });
});
