import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { academyLearnerMembership, requireAcademyLearnerProvisioning } from "../api/academyLearnerMembership.js";
import type { Principal } from "../api/auth.js";
import type { ScimStore } from "../api/scimDomain.js";
import { requirePartnerScimBinding } from "../api/scimAuth.js";

const home = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const partner = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const other = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const oid = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const partition = "entra-" + partner;
const person: Principal = { tenantId: partner, subject: partner + ":" + oid, directoryObjectId: oid, name: "", email: "", roles: [] };
const scimClient = { clientId: "partner-test", organizationId: partition, entraTenantId: partner, enabled: true,
  secretHashes: [{ salt: "a".repeat(32), hash: "b".repeat(128), expiresAt: "2099-01-01T00:00:00Z" }] };
const list = vi.fn();
const store = { list } as unknown as ScimStore;
beforeEach(() => {
  list.mockReset().mockResolvedValue([{ organizationId: partition, externalId: oid, active: true }]);
  vi.stubEnv("ACADEMY_PARTNER_LEARNER_TENANT_ID", partner);
  vi.stubEnv("SCIM_ENABLED", "true");
  vi.stubEnv("SCIM_PUBLIC_BASE_URL", "https://example.invalid/api/scim/v2");
  vi.stubEnv("SCIM_TOKEN_SIGNING_KEY", Buffer.alloc(32, 1).toString("base64url"));
  vi.stubEnv("SCIM_CLIENTS_JSON", JSON.stringify([scimClient]));
  vi.stubEnv("SCIM_ENFORCE_PROVISIONED_USERS", "false");
});
afterEach(() => vi.unstubAllEnvs());
describe("approved directory learner admission", () => {
  it("preserves existing home behavior and denies missing, consumer or unrelated directory configuration", async () => {
    const user = { ...person, tenantId: home, subject: oid };
    await requireAcademyLearnerProvisioning(store, "academy", user, academyLearnerMembership(user, home));
    expect(list).not.toHaveBeenCalled();
    expect(() => academyLearnerMembership({ ...person, tenantId: other }, home)).toThrow();
    expect(() => academyLearnerMembership({ ...person, directoryObjectId: undefined }, home)).toThrow();
    expect(() => academyLearnerMembership({ ...person, subject: other + ":" + oid }, home)).toThrow();
    vi.stubEnv("ACADEMY_PARTNER_LEARNER_TENANT_ID", "");
    expect(() => academyLearnerMembership(person, home)).toThrow();
    const consumer = "9188040d-6c67-4c5b-b112-36a304b66dad";
    vi.stubEnv("ACADEMY_PARTNER_LEARNER_TENANT_ID", consumer);
    expect(() => academyLearnerMembership({ ...person, tenantId: consumer, subject: consumer + ":" + oid }, home)).toThrow();
  });
  it("requires active membership in the directory-specific provisioning partition even when global enforcement is off", async () => {
    const membership = academyLearnerMembership(person, home);
    await expect(requireAcademyLearnerProvisioning(store, "academy", person, membership)).resolves.toBeUndefined();
    expect(list).toHaveBeenCalledWith("scimUsers", partition + ":");
    list.mockResolvedValueOnce([{ organizationId: "academy", externalId: oid, active: true }]);
    await expect(requireAcademyLearnerProvisioning(store, "academy", person, membership)).rejects.toMatchObject({ status: 403 });
    list.mockResolvedValueOnce([{ organizationId: partition, externalId: oid, active: false }]);
    await expect(requireAcademyLearnerProvisioning(store, "academy", person, membership)).rejects.toMatchObject({ status: 403 });
    list.mockResolvedValueOnce([]);
    await expect(requireAcademyLearnerProvisioning(store, "academy", person, membership)).rejects.toMatchObject({ status: 403 });
  });
  it("rejects misbound and disabled provisioning clients before data access", async () => {
    const membership = academyLearnerMembership(person, home);
    vi.stubEnv("SCIM_CLIENTS_JSON", JSON.stringify([scimClient, { ...scimClient, clientId: "wrong", entraTenantId: other }]));
    expect(() => requirePartnerScimBinding(partner)).toThrow();
    await expect(requireAcademyLearnerProvisioning(store, "academy", person, membership)).rejects.toMatchObject({ status: 503 });
    expect(list).not.toHaveBeenCalled();
    vi.stubEnv("SCIM_CLIENTS_JSON", JSON.stringify([{ ...scimClient, enabled: false }]));
    await expect(requireAcademyLearnerProvisioning(store, "academy", person, membership)).rejects.toMatchObject({ status: 503 });
    vi.stubEnv("SCIM_ENABLED", "false");
    await expect(requireAcademyLearnerProvisioning(store, "academy", person, membership)).rejects.toMatchObject({ status: 503 });
    expect(list).not.toHaveBeenCalled();
  });
});
