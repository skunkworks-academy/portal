import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { randomBytes, scryptSync } from "node:crypto";
import { HttpRequest, type HttpResponseInit, type InvocationContext } from "@azure/functions";
import { generateKeyPair, SignJWT } from "jose";
import { config } from "../api/config.js";
import { requireUser, requireAdmin, requireInstructor, portalRoleFromPrincipal } from "../api/auth.js";
import { USER_SCHEMA, PATCH_SCHEMA } from "../api/scimDomain.js";
import { SKUNKWORKS_AFRICA_TENANT_ID as africa, SKUNKWORKS_DIGITAL_TENANT_ID as digital } from "../src/academy-tenant-policy.js";
import { MemoryStore } from "./helpers/scimMemoryStore.js";

// In-process application acceptance: real handlers, JWT verification, role
// mapping, SCIM OAuth/domain and access gates. Only external dependencies
// (Microsoft key discovery, Azure host/identity and Cosmos) are substituted.
type Handler = (r: HttpRequest, ctx: InvocationContext) => Promise<HttpResponseInit>;
const mocks = vi.hoisted(() => ({
  routes: new Map<string, { handler: Handler }>(),
  keys: new Map<string, Awaited<ReturnType<typeof generateKeyPair>>>(),
  store: undefined as MemoryStore | undefined
}));
vi.mock("@azure/functions", async original => ({
  ...await original<typeof import("@azure/functions")>(),
  app: { http: (name: string, route: { handler: Handler }) => mocks.routes.set(name, route) }
}));
vi.mock("@azure/identity", () => ({
  DefaultAzureCredential: class { async getToken() { throw Error("Azure credential use forbidden in synthetic tests"); } }
}));
vi.mock("jose", async original => ({
  ...await original<typeof import("jose")>(),
  createRemoteJWKSet: (url: URL) => async () => {
    const key = mocks.keys.get(url.pathname.split("/")[1]);
    if (!key) throw Error("Unexpected synthetic tenant key discovery");
    return key.publicKey;
  }
}));
vi.mock("../api/lmsCosmosStore.js", () => ({
  CosmosLmsStore: vi.fn(function () {
    if (!mocks.store) throw Error("Synthetic store not initialised");
    return mocks.store;
  })
}));
import "../api/scimFunctions.js";
import "../api/lmsFunctions.js";
import "../api/learnerPreferencesFunctions.js";
import "../api/skunkieAssessmentFunctions.js";
import "../api/skunkieOrchestrationFunctions.js";

const foreign = "11111111-2222-4333-8444-555555555555";
const learnerOid = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const otherOid = "b1111111-2222-4333-8444-555555555555";
const partition = "entra-" + africa;
const foreignPartition = "entra-" + foreign;
const org = "synthetic-academy";
const base = "https://scim-staging.example.invalid/api/scim/v2";
const email = "synthetic-learner@example.invalid";
const claimedRoles = ["Portal.Admin", "Portal.Staff", "Portal.Instructor"];
const preferences = { version: 1, focus: "cloud", goal: "skills", format: "practice", pace: "30", palette: "teal", textSize: "standard", reduceMotion: false, confidence: 2 };
const assessment = { schemaVersion: 1, assessmentId: "synthetic-assessment", consentToStore: true, studyGoal: "skills", preferredApproaches: ["hands_on"], preferredSessionMinutes: 30, selfRatedConfidence: 2, interests: [], supportNeeds: [] };
const params = { courseId: "published", lessonId: "lesson", assessmentId: "quiz", sessionId: "session" };
const readRoutes = ["lmsMyCoursesList", "lmsMyEnrolments", "learnerPreferencesGet", "skunkieLearnerAssessmentGet", "studentIdrGet", "skunkieLearningContext"];
const writeRoutes = [
  ["lmsEnrol", "POST"], ["lmsLessonComplete", "POST"], ["lmsAssessmentSubmit", "POST"],
  ["learnerPreferencesSave", "PUT"], ["learnerPreferencesDelete", "DELETE"],
  ["skunkieLearnerAssessmentSave", "PUT"], ["skunkieLearnerAssessmentDelete", "DELETE"],
  ["studentIdrSaveDraft", "PUT"], ["skunkieNetworkingAssess", "POST"], ["skunkieActivityEvaluate", "POST"],
  ["lmsCoursesCreate", "POST"], ["lmsCourseReview", "POST"], ["lmsCoursePublish", "POST"],
  ["lmsLessonCreate", "POST"], ["skunkieCurriculumBind", "PUT"]
] as const;
const ctx = { error: vi.fn() } as unknown as InvocationContext;
const secret = randomBytes(32).toString("base64url");
const secret2 = randomBytes(32).toString("base64url");
function registration(clientId: string, tenant: string, organizationId: string, clientSecret: string) {
  const salt = randomBytes(16);
  return { clientId, entraTenantId: tenant, organizationId, enabled: true,
    secretHashes: [{ salt: salt.toString("hex"), hash: scryptSync(clientSecret, salt, 64).toString("hex"), expiresAt: "2099-01-01T00:00:00Z" }] };
}
const registrations = [
  registration("africa-synthetic", africa, partition, secret),
  registration("foreign-synthetic", foreign, foreignPartition, secret2)
];
function request(token: string, method = "GET", routeParams: Record<string, string> = params, payload?: unknown, query = "") {
  return new HttpRequest({ url: "https://scim-staging.example.invalid/api/test" + query,
    method, params: routeParams, headers: { authorization: "Bearer " + token, "content-type": "application/json" },
    ...(payload !== undefined ? { body: { string: JSON.stringify(payload) } } : {}) });
}
function handler(name: string) {
  const route = mocks.routes.get(name);
  if (!route) throw Error("Missing application route: " + name);
  return route.handler;
}
function call(name: string, jwt: string, method = "GET", payload?: unknown) {
  return handler(name)(request(jwt, method, params, payload), ctx);
}
async function portalToken(tenant = africa, oid: string | null = learnerOid, roles: string[] = [], signAs = tenant) {
  return new SignJWT({ tid: tenant, ...(oid === null ? {} : { oid }), ver: "2.0", scp: "access_as_user",
    roles, name: "Synthetic learner", preferred_username: email })
    .setProtectedHeader({ alg: "RS256" }).setIssuer("https://login.microsoftonline.com/" + tenant + "/v2.0")
    .setAudience(config.apiClientId).setSubject(oid ?? learnerOid).setIssuedAt().setExpirationTime("1h")
    .sign(mocks.keys.get(signAs)!.privateKey);
}
async function oauth(clientId = "africa-synthetic", clientSecret = secret) {
  const result = await handler("scimOAuthToken")(new HttpRequest({
    url: "https://scim-staging.example.invalid/api/scim/token", method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: { string: new URLSearchParams({ grant_type: "client_credentials", client_id: clientId,
      client_secret: clientSecret, scope: "scim.provision" }).toString() }
  }), ctx);
  expect(result.status).toBe(200);
  const issued = result.jsonBody as { access_token: string; expires_in: number; scope: string };
  expect(issued.expires_in).toBe(300);
  expect(issued.scope).toBe("scim.provision");
  return issued.access_token;
}
function scim(jwt: string, method: string, id?: string, payload?: unknown, filter?: string, kind = "Users") {
  return handler("scimResources")(request(jwt, method, { kind, ...(id ? { id } : {}) }, payload,
    filter ? "?" + new URLSearchParams({ filter }).toString() : ""), ctx);
}
function user(active = true, oid = learnerOid) {
  return { schemas: [USER_SCHEMA], externalId: oid, userName: email, active, emails: [{ value: email, type: "work" }] };
}
function patch(path: string, value: unknown) {
  return { schemas: [PATCH_SCHEMA], Operations: [{ op: "Replace", path, value }] };
}
async function create(jwt: string, active = true, oid = learnerOid) {
  const result = await scim(jwt, "POST", undefined, user(active, oid));
  expect(result.status).toBe(201);
  const id = (result.jsonBody as { id: string }).id;
  expect(result.headers).toMatchObject({ Location: base + "/Users/" + id });
  expect(result.jsonBody).toMatchObject({ externalId: oid, active });
  return id;
}
async function allowed(jwt: string) {
  for (const name of readRoutes) {
    const result = await call(name, jwt);
    expect(result.status, name).toBe(200);
    expect(result.headers, name).toMatchObject({ "Cache-Control": expect.stringContaining("no-store") });
  }
}
async function denied(jwt: string, status: number, expectedPartition?: string, includeWrites = true) {
  const store = mocks.store!;
  const get = vi.spyOn(store, "get"), list = vi.spyOn(store, "list");
  const put = vi.spyOn(store, "put"), remove = vi.spyOn(store, "delete");
  const routes: ReadonlyArray<readonly [string, string]> = [
    ...readRoutes.map(name => [name, "GET"] as const),
    ["lmsCoursesList", "GET"], ["lmsCourseLessons", "GET"], ["lmsMyCourseLessons", "GET"], ["lmsMyProgress", "GET"],
    ...(includeWrites ? writeRoutes : [])
  ];
  try {
    for (const [name, method] of routes) {
      get.mockClear(); list.mockClear(); put.mockClear(); remove.mockClear();
      const result = await call(name, jwt, method, method === "GET" || method === "DELETE" ? undefined : {});
      expect(result.status, name).toBe(status);
      expect(result.headers, name).toMatchObject({ "Cache-Control": "private, no-store" });
      expect(get, name).not.toHaveBeenCalled();
      expect(put, name).not.toHaveBeenCalled();
      expect(remove, name).not.toHaveBeenCalled();
      if (expectedPartition) expect(list.mock.calls, name).toEqual([["scimUsers", expectedPartition + ":"]]);
      else expect(list, name).not.toHaveBeenCalled();
    }
  } finally { get.mockRestore(); list.mockRestore(); put.mockRestore(); remove.mockRestore(); }
}
beforeAll(async () => {
  expect(config.entraTenantId).toBe(digital);
  for (const tenant of [africa, digital, foreign]) mocks.keys.set(tenant, await generateKeyPair("RS256"));
});
beforeEach(async () => {
  // No real URLs, credentials, Azure requests or application configuration.
  vi.stubGlobal("fetch", vi.fn(async () => { throw Error("Outbound HTTP forbidden in synthetic tests"); }));
  vi.stubEnv("ENTRA_TENANT_ID", digital);
  vi.stubEnv("LMS_HOME_ORGANIZATION_ID", org);
  vi.stubEnv("LMS_COSMOS_ENDPOINT", "https://cosmos.example.invalid");
  vi.stubEnv("LMS_COSMOS_DATABASE", "synthetic-staging");
  vi.stubEnv("LMS_COSMOS_CONTAINER", "lms");
  vi.stubEnv("SCIM_ENABLED", "true");
  vi.stubEnv("SCIM_PUBLIC_BASE_URL", base);
  vi.stubEnv("SCIM_TOKEN_SIGNING_KEY", randomBytes(32).toString("base64url"));
  vi.stubEnv("SCIM_CLIENTS_JSON", JSON.stringify(registrations));
  vi.stubEnv("SCIM_ENFORCE_AFRICA_LEARNERS", "true");
  vi.stubEnv("SCIM_ENFORCE_PROVISIONED_USERS", "false");
  mocks.store = new MemoryStore();
  await mocks.store.put("lmsCourses", org + ":published", { id: "published", organizationId: org, title: "Published", status: "published", ownerSubject: otherOid });
  await mocks.store.put("lmsCourses", org + ":draft", { id: "draft", organizationId: org, title: "Staff-only draft", status: "draft", ownerSubject: otherOid });
});
afterEach(() => {
  vi.restoreAllMocks(); vi.unstubAllEnvs(); vi.unstubAllGlobals();
  mocks.store = undefined;
});

describe("Africa learner SCIM synthetic acceptance", () => {
  it("denies an unassigned learner, then admits a provisioned learner and preserves private data through revocation and reactivation with the same existing token", async () => {
    const jwt = await portalToken();
    const provisioning = await oauth();
    await denied(jwt, 403, partition);
    const id = await create(provisioning);
    await allowed(jwt);
    expect((await call("learnerPreferencesSave", jwt, "PUT", preferences)).status).toBe(200);
    expect((await call("skunkieLearnerAssessmentSave", jwt, "PUT", assessment)).status).toBe(200);
    expect((await call("lmsEnrol", jwt, "POST")).status).toBe(200);
    expect((await scim(provisioning, "PATCH", id, patch("userName", "renamed@example.invalid"))).status).toBe(200);
    expect((await scim(provisioning, "GET", id)).jsonBody).toMatchObject({ id, externalId: learnerOid, userName: "renamed@example.invalid", active: true });
    await allowed(jwt); // immutable oid, never mutable userName
    expect((await scim(provisioning, "PATCH", id, patch("active", false))).status).toBe(200);
    await denied(jwt, 403, partition); // no token refresh or expiry
    expect((await scim(provisioning, "PATCH", id, patch("active", true))).status).toBe(200);
    await allowed(jwt);
    expect((await call("learnerPreferencesGet", jwt)).jsonBody).toEqual(preferences);
    expect((await call("skunkieLearnerAssessmentGet", jwt)).jsonBody).toMatchObject({ learnerSubject: africa + ":" + learnerOid, assessment });
    expect((await call("lmsMyEnrolments", jwt)).jsonBody).toMatchObject([{ learnerSubject: africa + ":" + learnerOid, courseId: "published" }]);
    for (let i = 0; i < 2; i++) expect((await scim(provisioning, "DELETE", id)).status).toBe(204);
    expect((await scim(provisioning, "GET", id)).jsonBody).toMatchObject({ id, active: false });
    await denied(jwt, 403, partition);
    expect((await scim(provisioning, "PUT", id, { ...user(), userName: "restored@example.invalid" })).status).toBe(200);
    await allowed(jwt);
  });

  it("rejects initially inactive users and an active record in the wrong tenant, including matching email and oid", async () => {
    const jwt = await portalToken();
    const a = await oauth(), b = await oauth("foreign-synthetic", secret2);
    const foreignId = await create(b);
    expect((await scim(a, "GET", undefined, undefined, 'externalId eq "' + learnerOid + '"')).jsonBody).toMatchObject({ totalResults: 0, Resources: [] });
    expect((await scim(a, "GET", foreignId)).status).toBe(404);
    expect((await scim(a, "PATCH", foreignId, patch("active", false))).status).toBe(404);
    expect((await scim(b, "GET", foreignId)).jsonBody).toMatchObject({ active: true });
    await denied(jwt, 403, partition);
    const id = await create(a, false);
    await denied(jwt, 403, partition);
    expect((await scim(a, "PATCH", id, patch("active", true))).status).toBe(200);
    await allowed(jwt);
    await denied(await portalToken(foreign, learnerOid, claimedRoles), 403);
    await denied(await portalToken(africa, otherOid), 403, partition);
  });

  it("rejects missing signed oid even if sub matches, and rejects a token signed by another tenant", async () => {
    await create(await oauth());
    await denied(await portalToken(africa, null), 403);
    await denied(await portalToken(africa, learnerOid, [], foreign), 401);
  });

  it("fails closed for disabled SCIM or incorrect/missing directory client binding", async () => {
    const jwt = await portalToken();
    vi.stubEnv("SCIM_ENABLED", "false");
    await denied(jwt, 503);
    vi.stubEnv("SCIM_ENABLED", "true");
    vi.stubEnv("SCIM_CLIENTS_JSON", JSON.stringify([registrations[1]]));
    await denied(jwt, 503);
    vi.stubEnv("SCIM_CLIENTS_JSON", JSON.stringify([{ ...registrations[0], entraTenantId: foreign }]));
    await denied(jwt, 503);
  });

  it("preserves flag-off admission and requires Africa provisioning when the global gate is enabled", async () => {
    const jwt = await portalToken();
    vi.stubEnv("SCIM_ENFORCE_AFRICA_LEARNERS", "false");
    vi.stubEnv("SCIM_ENABLED", "false");
    const list = vi.spyOn(mocks.store!, "list");
    await allowed(jwt);
    expect(list.mock.calls.some(([collection]) => collection === "scimUsers")).toBe(false);
    list.mockRestore();
    vi.stubEnv("SCIM_ENABLED", "true");
    vi.stubEnv("SCIM_ENFORCE_PROVISIONED_USERS", "true");
    await denied(jwt, 403, partition);
    await create(await oauth());
    await allowed(jwt);
  });

  it("cannot grant Africa privileged roles through SCIM, while trusted Digital staff and instructor roles remain intact", async () => {
    const jwt = await portalToken(africa, learnerOid, claimedRoles);
    const provisioner = await oauth();
    const id = await create(provisioner);
    expect((await scim(provisioner, "PATCH", id, patch("roles", claimedRoles))).status).toBe(400);
    expect((await scim(provisioner, "POST", undefined, { displayName: "Portal.Admin", members: [{ value: id }] }, undefined, "Groups")).status).toBe(201);
    const student = await requireUser(request(jwt));
    expect(student).toMatchObject({ tenantId: africa, directoryObjectId: learnerOid, subject: africa + ":" + learnerOid, roles: [] });
    expect(portalRoleFromPrincipal(student)).toBe("Student");
    await expect(requireAdmin(request(jwt))).rejects.toMatchObject({ status: 403 });
    await expect(requireInstructor(request(jwt))).rejects.toMatchObject({ status: 403 });
    expect((await call("lmsCoursesList", jwt)).jsonBody).toMatchObject([{ id: "published" }]);
    expect((await call("lmsCoursesCreate", jwt, "POST", { title: "Forbidden", description: "" })).status).toBe(403);
    const staffJwt = await portalToken(digital, otherOid, ["Portal.Staff"]);
    const staff = await requireAdmin(request(staffJwt));
    expect(staff).toMatchObject({ subject: otherOid, tenantId: digital, roles: ["Portal.Staff"] });
    expect(portalRoleFromPrincipal(staff)).toBe("Staff");
    expect((await call("lmsCoursesList", staffJwt)).jsonBody).toEqual(expect.arrayContaining([expect.objectContaining({ id: "draft" })]));
    expect((await call("lmsCoursesCreate", staffJwt, "POST", { title: "Synthetic staff draft", description: "" })).status).toBe(200);
    const instructorJwt = await portalToken(digital, otherOid, ["Portal.Instructor"]);
    expect(portalRoleFromPrincipal(await requireInstructor(request(instructorJwt)))).toBe("Instructor");
    await expect(requireAdmin(request(instructorJwt))).rejects.toMatchObject({ status: 403 });
    // The Africa-only gate does not change Digital, but global enforcement does.
    vi.stubEnv("SCIM_ENFORCE_PROVISIONED_USERS", "true");
    expect((await call("lmsCoursesList", staffJwt)).status).toBe(403);
  });
});
