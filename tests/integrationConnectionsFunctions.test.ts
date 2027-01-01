import { createHash } from "node:crypto";
import { HttpRequest, type HttpResponseInit } from "@azure/functions";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Principal } from "../api/auth.js";
import { HttpError } from "../api/http.js";

type Route = {
  methods: string[];
  authLevel: string;
  route: string;
  handler: (request: HttpRequest) => Promise<HttpResponseInit>;
};
const mocks = vi.hoisted(() => ({
  routes: new Map<string, Route>(),
  authenticate: vi.fn<(request: HttpRequest) => Promise<Principal>>(),
  construct: vi.fn<(endpoint: string, database: string, container: string, token: () => Promise<string>) => void>(),
  get: vi.fn<(collection: string, key: string) => Promise<unknown>>(),
  list: vi.fn<(collection: string, prefix: string) => Promise<unknown[]>>(),
  write: vi.fn<() => Promise<void>>(),
  token: vi.fn<(scope: string) => Promise<{ token: string }>>()
}));

vi.mock("@azure/functions", async original => ({
  ...await original<typeof import("@azure/functions")>(),
  app: { http: (name: string, route: Route) => mocks.routes.set(name, route) }
}));
vi.mock("../api/auth.js", () => ({ requireUser: mocks.authenticate }));
vi.mock("@azure/identity", () => ({
  DefaultAzureCredential: class { getToken = mocks.token; }
}));
vi.mock("../api/lmsCosmosStore.js", () => ({
  CosmosLmsStore: class {
    constructor(endpoint: string, database: string, container: string, token: () => Promise<string>) {
      mocks.construct(endpoint, database, container, token);
    }
    get = mocks.get;
    list = mocks.list;
    put = mocks.write;
    putIfMatch = mocks.write;
    delete = mocks.write;
    deleteIfMatch = mocks.write;
  }
}));
import "../api/integrationConnectionsFunctions.js";

const organization = "synthetic-org-a";
const directory = "11111111-1111-4111-8111-111111111111";
const subject = "33333333-3333-4333-8333-333333333333";
const membershipCollection = "integration-memberships-v1";
const entitlementCollection = "integration-entitlements-v1";
const connectionCollection = "provider-connections-v1";
const endpoint = "https://synthetic-integrations.documents.azure.com";
const projection = { id: "connection-a", provider: "moodle", label: "Synthetic connection", enabled: false, version: 0 };
const storedConnection = {
  ...projection, tenantId: organization, credentialRef: "synthetic-secret-reference",
  verifiedCapabilities: ["catalog"], actorRef: "synthetic-private-actor", providerPayload: { secret: "not-for-browser" }
};
let records: Map<string, unknown>;
let network: ReturnType<typeof vi.fn>;

function memberKey(tenantId = directory, identitySubject = subject, org = organization) {
  const digest = createHash("sha256").update(JSON.stringify([tenantId, identitySubject])).digest("hex");
  return `${org}:${digest}`;
}
function member(tenantId = directory, identitySubject = subject, org = organization) {
  return { organizationId: org, identityTenantId: tenantId, subject: identitySubject, status: "Active", role: "Integration.Operator" };
}
function entitlement(org = organization) {
  return { organizationId: org, entitlement: "academy.integrations", status: "Active", validUntil: Date.now() + 3_600_000 };
}
function principal(): Principal {
  return { tenantId: directory, subject, roles: [], name: "Synthetic learner", email: "synthetic@example.invalid" };
}
function request(org = organization, suffix = "") {
  return new HttpRequest({
    method: "GET", url: `https://portal.example.invalid/api/organizations/${encodeURIComponent(org)}/integrations/connections${suffix}`,
    params: { organizationId: org }, headers: { authorization: "Bearer synthetic-token", origin: "https://portal.skunkworksacademy.com" }
  });
}
function route() { return mocks.routes.get("integrationConnectionsList")!; }
function privateResponse(response: HttpResponseInit, status: number) {
  expect(response.status).toBe(status);
  const headers = new Headers(response.headers);
  expect(headers.get("Cache-Control")).toBe("private, no-store");
  expect(headers.get("Pragma")).toBe("no-cache");
  expect(headers.get("X-Content-Type-Options")).toBe("nosniff");
}
function denied(response: HttpResponseInit) {
  privateResponse(response, 403);
  expect(response.body).toBe("Integration connection access denied.");
  expect(response.jsonBody).toBeUndefined();
}

beforeEach(() => {
  vi.stubEnv("INTEGRATIONS_READ_ENABLED", "true");
  vi.stubEnv("LMS_COSMOS_ENDPOINT", endpoint);
  vi.stubEnv("LMS_COSMOS_DATABASE", "synthetic-database");
  vi.stubEnv("LMS_COSMOS_CONTAINER", "synthetic-container");
  records = new Map<string, unknown>([
    [`${membershipCollection}:${memberKey()}`, member()],
    [`${entitlementCollection}:${organization}:academy.integrations`, entitlement()]
  ]);
  mocks.authenticate.mockReset().mockResolvedValue(principal());
  mocks.construct.mockReset();
  mocks.get.mockReset().mockImplementation(async (collection, key) => structuredClone(records.get(`${collection}:${key}`) ?? null));
  mocks.list.mockReset().mockImplementation(async (collection, prefix) => {
    if (collection !== connectionCollection || prefix !== `${organization}:`) throw Error("Unexpected connection partition.");
    return [structuredClone(storedConnection)];
  });
  mocks.write.mockReset().mockRejectedValue(new Error("Unexpected integration mutation."));
  mocks.token.mockReset().mockResolvedValue({ token: "synthetic-managed-identity-token" });
  network = vi.fn().mockRejectedValue(new Error("Unexpected network request."));
  vi.stubGlobal("fetch", network);
});

afterEach(() => {
  try {
    expect(mocks.write).not.toHaveBeenCalled();
    expect(network).not.toHaveBeenCalled();
  } finally {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  }
});

describe("tenant connection API registration and setup", () => {
  it("registers only GET on the organisation-scoped connection route", () => {
    expect([...mocks.routes.keys()]).toEqual(["integrationConnectionsList"]);
    expect(route()).toMatchObject({ methods: ["GET"], authLevel: "anonymous", route: "organizations/{organizationId}/integrations/connections" });
  });

  it.each([401, 403])("preserves typed authentication status %s before checking activation or storage", async status => {
    vi.stubEnv("INTEGRATIONS_READ_ENABLED", undefined);
    vi.stubEnv("LMS_COSMOS_ENDPOINT", undefined);
    mocks.authenticate.mockRejectedValue(new HttpError(status, "Synthetic authentication denial."));
    const req = request();
    const response = await route().handler(req);
    privateResponse(response, status);
    expect(response.body).toBe("Synthetic authentication denial.");
    expect(mocks.authenticate).toHaveBeenCalledExactlyOnceWith(req);
    expect(mocks.construct).not.toHaveBeenCalled();
    expect(mocks.get).not.toHaveBeenCalled();
    expect(mocks.list).not.toHaveBeenCalled();
  });

  it("sanitises unexpected authentication failures without touching storage", async () => {
    mocks.authenticate.mockRejectedValue(new Error("private identity provider diagnostic"));
    const response = await route().handler(request());
    privateResponse(response, 500);
    expect(response.body).toBe("Unexpected server error");
    expect(mocks.construct).not.toHaveBeenCalled();
    expect(mocks.get).not.toHaveBeenCalled();
  });

  it.each([undefined, "", "TRUE", "1", "false"])("keeps reads disabled for activation value %s", async activation => {
    vi.stubEnv("INTEGRATIONS_READ_ENABLED", activation);
    const response = await route().handler(request());
    privateResponse(response, 503);
    expect(response.body).toBe("Integration connections are not available.");
    expect(mocks.authenticate).toHaveBeenCalledTimes(1);
    expect(mocks.construct).not.toHaveBeenCalled();
    expect(mocks.get).not.toHaveBeenCalled();
  });

  it.each(["LMS_COSMOS_ENDPOINT", "LMS_COSMOS_DATABASE", "LMS_COSMOS_CONTAINER"])("requires configured %s without an in-memory fallback", async setting => {
    vi.stubEnv(setting, undefined);
    const response = await route().handler(request());
    privateResponse(response, 503);
    expect(response.body).toBe("Integration connections are not available.");
    expect(mocks.construct).not.toHaveBeenCalled();
    expect(mocks.get).not.toHaveBeenCalled();
  });

  it("sanitises storage construction errors", async () => {
    mocks.construct.mockImplementationOnce(() => { throw Error("private storage endpoint detail"); });
    const response = await route().handler(request());
    privateResponse(response, 503);
    expect(response.body).toBe("Integration connections are not available.");
    expect(mocks.get).not.toHaveBeenCalled();
  });

  it("binds the configured Cosmos store to its server-side token provider", async () => {
    privateResponse(await route().handler(request()), 200);
    expect(mocks.construct).toHaveBeenCalledExactlyOnceWith(endpoint, "synthetic-database", "synthetic-container", expect.any(Function));
    expect(mocks.token).not.toHaveBeenCalled();
    const getToken = mocks.construct.mock.calls[0][3];
    expect(await getToken()).toBe("synthetic-managed-identity-token");
    expect(mocks.token).toHaveBeenCalledExactlyOnceWith("https://cosmos.azure.com/.default");
  });
});

describe("tenant connection API authority and response boundary", () => {
  it.each(["Integration.Operator", "Integration.Admin"])("returns only public connection fields for an entitled %s", async role => {
    records.set(`${membershipCollection}:${memberKey()}`, { ...member(), role });
    const req = request();
    const response = await route().handler(req);
    privateResponse(response, 200);
    expect(response.jsonBody).toEqual({ connections: [projection] });
    expect(mocks.authenticate).toHaveBeenCalledExactlyOnceWith(req);
    expect(mocks.get.mock.calls).toEqual([
      [membershipCollection, memberKey()], [entitlementCollection, `${organization}:academy.integrations`],
      [membershipCollection, memberKey()], [entitlementCollection, `${organization}:academy.integrations`]
    ]);
    expect(mocks.list).toHaveBeenCalledExactlyOnceWith(connectionCollection, `${organization}:`);
  });

  it("preserves the exact verified external subject namespace in membership lookup", async () => {
    const externalDirectory = "22222222-2222-4222-8222-222222222222";
    const externalSubject = `${externalDirectory}:${subject}`;
    records.delete(`${membershipCollection}:${memberKey()}`);
    records.set(`${membershipCollection}:${memberKey(externalDirectory, externalSubject)}`, member(externalDirectory, externalSubject));
    mocks.authenticate.mockResolvedValue({ ...principal(), tenantId: externalDirectory, subject: externalSubject, roles: ["Portal.Admin"] });
    const response = await route().handler(request());
    privateResponse(response, 200);
    expect(response.jsonBody).toEqual({ connections: [projection] });
    expect(mocks.get.mock.calls.filter(([collection]) => collection === membershipCollection)).toEqual([
      [membershipCollection, memberKey(externalDirectory, externalSubject)],
      [membershipCollection, memberKey(externalDirectory, externalSubject)]
    ]);
    expect(mocks.get).not.toHaveBeenCalledWith(membershipCollection, memberKey(externalDirectory, subject));
  });

  it.each(["", "org:injected", "org\n", "org with spaces", "org/path", "x".repeat(101)])("denies malformed organisation %j without storage reads", async org => {
    denied(await route().handler(request(org)));
    expect(mocks.get).not.toHaveBeenCalled();
    expect(mocks.list).not.toHaveBeenCalled();
  });

  it("cannot use one organisation's membership in another partition", async () => {
    denied(await route().handler(request("synthetic-org-b")));
    expect(mocks.get).toHaveBeenCalledExactlyOnceWith(membershipCollection, memberKey(directory, subject, "synthetic-org-b"));
    expect(mocks.list).not.toHaveBeenCalled();
  });

  it("ignores global admin roles and browser scope assertions when membership is absent", async () => {
    records.delete(`${membershipCollection}:${memberKey()}`);
    mocks.authenticate.mockResolvedValue({ ...principal(), roles: ["Portal.Admin", "Integration.Admin"], email: "admin@example.invalid" });
    const req = request(organization, "?role=Integration.Admin&subscriptionActive=true&tenantId=synthetic-org-a");
    denied(await route().handler(req));
    expect(mocks.authenticate).toHaveBeenCalledExactlyOnceWith(req);
    expect(mocks.list).not.toHaveBeenCalled();
  });

  it("uses the route organisation even when query parameters assert another organisation", async () => {
    const response = await route().handler(request(organization, "?organizationId=synthetic-org-b&subject=other&role=Portal.Admin"));
    privateResponse(response, 200);
    expect(response.jsonBody).toEqual({ connections: [projection] });
    expect(mocks.list).toHaveBeenCalledExactlyOnceWith(connectionCollection, `${organization}:`);
  });

  it.each([null, { status: "Suspended" }, { validUntil: 0 }, { entitlement: "academy.unrelated" }])("denies missing or inactive integration entitlement %j", async patch => {
    records.set(`${entitlementCollection}:${organization}:academy.integrations`, patch === null ? null : { ...entitlement(), ...patch });
    denied(await route().handler(request()));
    expect(mocks.list).not.toHaveBeenCalled();
  });

  it.each(["membership revoked", "entitlement suspended", "entitlement expired"])("suppresses a pending connection result when %s", async change => {
    mocks.list.mockImplementationOnce(async () => {
      if (change === "membership revoked") records.set(`${membershipCollection}:${memberKey()}`, { ...member(), status: "Revoked" });
      if (change === "entitlement suspended") records.set(`${entitlementCollection}:${organization}:academy.integrations`, { ...entitlement(), status: "Suspended" });
      if (change === "entitlement expired") records.set(`${entitlementCollection}:${organization}:academy.integrations`, { ...entitlement(), validUntil: Date.now() - 1 });
      return [structuredClone(storedConnection)];
    });
    denied(await route().handler(request()));
    expect(mocks.list).toHaveBeenCalledTimes(1);
    expect(mocks.get.mock.calls.filter(([collection]) => collection === membershipCollection)).toHaveLength(2);
  });

  it.each(["membership", "connections", "final authority"])("fails closed without exposing transient %s errors", async failure => {
    if (failure === "membership") mocks.get.mockRejectedValueOnce(new Error("private identity/token diagnostic"));
    if (failure === "connections") mocks.list.mockRejectedValueOnce(new Error("private connection storage diagnostic"));
    if (failure === "final authority") {
      mocks.list.mockImplementationOnce(async () => {
        mocks.get.mockRejectedValueOnce(new Error("private authority refresh diagnostic"));
        return [structuredClone(storedConnection)];
      });
    }
    denied(await route().handler(request()));
  });

  it("rechecks server authority on subsequent requests instead of caching access", async () => {
    privateResponse(await route().handler(request()), 200);
    records.delete(`${membershipCollection}:${memberKey()}`);
    denied(await route().handler(request()));
    expect(mocks.authenticate).toHaveBeenCalledTimes(2);
    expect(mocks.list).toHaveBeenCalledTimes(1);
  });

  it("rejects a connection belonging to a different organisation instead of returning it", async () => {
    mocks.list.mockResolvedValueOnce([{ ...storedConnection, tenantId: "synthetic-org-b" }]);
    denied(await route().handler(request()));
  });
});
