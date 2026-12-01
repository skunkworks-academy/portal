import type { Principal } from "./auth.js";
import { HttpError } from "./http.js";
import { academyLearnerMembership, isTenantQualifiedSubject } from "../src/academy-tenant-policy.js";

/** Verified learner membership only. Does not grant staff, instructor,
 * recruiter, paid-course access or a license.
 */
export function requireAcademyLearnerMembership(principal: Pick<Principal, "tenantId" | "subject">, home: string,
  denial = "Academy learner membership is not provisioned.") {
  const membership = academyLearnerMembership(principal.tenantId, home);
  if (!membership || !principal.subject || (membership === "africa" && !isTenantQualifiedSubject(principal.tenantId, principal.subject))) {
    throw new HttpError(403, denial);
  }
  return membership;
}
