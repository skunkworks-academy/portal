import { describe, expect, it } from "vitest";
import { academyLearnerMembership, isAcademyLearnerTenant, isTenantQualifiedSubject, validLearnerStorageSubject, SKUNKWORKS_AFRICA_TENANT_ID as africa, SKUNKWORKS_DIGITAL_TENANT_ID as digital } from "../src/academy-tenant-policy.js";
import { requireAcademyLearnerMembership } from "../api/academyLearnerMembership.js";
import { hasPortalRole } from "../api/auth.js";

const oid = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
describe("Digital hosting and Africa learner access", () => {
  it("admits the explicitly approved organization rather than an email-domain assertion", () => {
    expect(academyLearnerMembership(digital, digital)).toBe("home");
    expect(academyLearnerMembership(africa, digital)).toBe("africa");
    expect(isAcademyLearnerTenant(africa.toUpperCase(), digital)).toBe(true);
    expect(academyLearnerMembership("skunkworks.africa", digital)).toBeNull();
    expect(academyLearnerMembership("11111111-1111-1111-1111-111111111111", digital)).toBeNull();
    expect(academyLearnerMembership(africa, "11111111-1111-1111-1111-111111111111")).toBeNull();
  });
  it("requires two valid tenant-qualified GUIDs", () => {
    const subject = africa + ":" + oid;
    expect(requireAcademyLearnerMembership({tenantId:africa,subject},digital)).toBe("africa");
    expect(isTenantQualifiedSubject(africa,subject)).toBe(true);
    expect(validLearnerStorageSubject(africa,subject)).toBe(true);
    expect(validLearnerStorageSubject(africa,digital+":"+oid)).toBe(false);
    expect(validLearnerStorageSubject(africa,subject+":extra")).toBe(false);
    for (const bad of [oid,digital+":"+oid,africa+":fake",africa+":"+oid+":extra"]) {
      expect(()=>requireAcademyLearnerMembership({tenantId:africa,subject:bad},digital)).toThrow();
    }
  });
  it("does not grant Africa role claims staff or recruiter privileges", () => {
    const person = {tenantId:africa,subject:africa+":"+oid,roles:["Portal.Admin","Portal.Instructor","Jobs.Recruiter"]};
    expect(requireAcademyLearnerMembership(person,digital)).toBe("africa");
    expect(hasPortalRole(person,["Portal.Admin","Portal.Instructor","Jobs.Recruiter"])).toBe(false);
  });
});
