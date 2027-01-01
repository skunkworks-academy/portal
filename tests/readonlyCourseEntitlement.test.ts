import { afterEach, describe, expect, it, vi } from "vitest";
import { verifyCourseEntitlement } from "../api/enrolmentService.js";
import type { Principal } from "../api/auth.js";

vi.mock("@azure/identity", () => ({
  ClientSecretCredential: class { async getToken() { return { token: "unit-test-only" }; } }
}));
vi.mock("../api/config.js", () => ({
  config: { graphTenantId: "unit-test", apiClientId: "unit-test", apiClientSecret: "unit-test",
    sharePointHostname: "example.invalid", sharePointSitePath: "/sites/unit-test" },
  requireSettings: vi.fn()
}));

// In-memory test doubles only. No credentials, live requests, or persisted data.
const principal: Principal = {
  subject: "unit-test-subject", directoryObjectId: "unit-test-oid",
  tenantId: "unit-test-tenant", name: "", email: "learner@example.invalid", roles: []
};
const courseId = "GHP-DOM-101";
const enrolment = {
  CourseId: courseId, LearnerObjectId: principal.subject, LearnerTenantId: principal.tenantId,
  LearnerEmail: principal.email, Status: "Active", EntitlementId: "grant-1", PaymentTransactionId: "payment-1"
};
const entitlement = {
  CustomerEmail: principal.email, Status: "Active", ValidUntil: "2099-01-01T00:00:00Z",
  Entitlement: "academy.course." + courseId, CourseId: courseId, PaymentTransactionId: "payment-1"
};
function graphReads(rows = [{ id: "enrolment-1", fields: enrolment }],
  grants = [{ id: "grant-1", fields: entitlement }]) {
  const fn = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    expect(init?.method || "GET").toBe("GET");
    expect(init?.body).toBeUndefined();
    const url = String(input);
    if (url.includes("/lists?")) return Response.json({ value: [
      { id: "enrolments", displayName: "CourseEnrollments" }, { id: "entitlements", displayName: "Entitlements" }
    ] });
    if (url.includes("/lists/enrolments/items?")) return Response.json({ value: rows });
    if (url.includes("/lists/entitlements/items?")) return Response.json({ value: grants });
    if (url.includes("/sites/example.invalid:")) return Response.json({ id: "test-site" });
    throw new Error("Unexpected Graph request");
  });
  vi.stubGlobal("fetch", fn);
  return fn;
}
afterEach(() => vi.unstubAllGlobals());

describe("read-only existing learner entitlement verification", () => {
  it("verifies a scoped active linked grant using only GET requests", async () => {
    const fetch = graphReads();
    await expect(verifyCourseEntitlement(courseId, principal)).resolves.toEqual({
      verified: true, courseId, readOnly: true
    });
    expect(fetch).toHaveBeenCalled();
    expect(fetch.mock.calls.some(([url]) => String(url).includes("/lists/entitlements/items?"))).toBe(true);
  });
  it.each([
    { LearnerTenantId: "other-tenant" }, { LearnerObjectId: "" },
    { LearnerEmail: "other@example.invalid" }, { Status: "PendingPayment" },
    { Status: "Suspended" }, { EntitlementId: "", PaymentTransactionId: "" }
  ])("fails closed for incompatible or unbound enrolments (%o)", async (change) => {
    const fetch = graphReads([{ id: "enrolment-1", fields: { ...enrolment, ...change } }]);
    await expect(verifyCourseEntitlement(courseId, principal)).rejects.toMatchObject({ status: 403 });
    expect(fetch.mock.calls.some(([url]) => String(url).includes("/lists/entitlements/items?"))).toBe(false);
  });
  it("rejects duplicate bound enrolments", async () => {
    graphReads([{ id: "enrolment-1", fields: enrolment }, { id: "enrolment-2", fields: enrolment }]);
    await expect(verifyCourseEntitlement(courseId, principal)).rejects.toMatchObject({ status: 403 });
  });
  it.each([
    { ValidUntil: "2000-01-01T00:00:00Z" }, { Status: "Cancelled" },
    { CourseId: "other-course" }, { CustomerEmail: "other@example.invalid" },
    { PaymentTransactionId: "another-payment" }
  ])("rejects invalid entitlement evidence (%o)", async (change) => {
    graphReads(undefined, [{ id: "grant-1", fields: { ...entitlement, ...change } }]);
    await expect(verifyCourseEntitlement(courseId, principal)).rejects.toMatchObject({ status: 403 });
  });
  it("denies ambiguous or missing linked grants", async () => {
    graphReads(undefined, []);
    await expect(verifyCourseEntitlement(courseId, principal)).rejects.toMatchObject({ status: 403 });
    graphReads(undefined, [{ id: "grant-1", fields: entitlement }, { id: "grant-1", fields: entitlement }]);
    await expect(verifyCourseEntitlement(courseId, principal)).rejects.toMatchObject({ status: 403 });
  });
  it("never reads SharePoint for an unverified directory identity or unpublished course", async () => {
    const fetch = graphReads();
    await expect(verifyCourseEntitlement(courseId, { ...principal, directoryObjectId: undefined })).rejects.toMatchObject({ status: 403 });
    await expect(verifyCourseEntitlement("NOT-PUBLISHED", principal)).rejects.toMatchObject({ status: 404 });
    expect(fetch).not.toHaveBeenCalled();
  });
  it("returns a safe 503 when Graph reads fail", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("provider-private-error"); }));
    await expect(verifyCourseEntitlement(courseId, principal)).rejects.toMatchObject({
      status: 503, message: "Entitlement verification unavailable."
    });
  });
});
