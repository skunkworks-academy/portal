import type { Principal } from "./auth.js";
import { requireActiveScimUser } from "./scimAccess.js";
import { requirePartnerScimBinding } from "./scimAuth.js";
import type { ScimStore } from "./scimDomain.js";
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

/** Retain the existing first-party admission policy until SCIM enforcement is approved.
 * Africa learners use a directory-bound partition and immutable oid when enforced. */
export async function requireAcademyLearnerProvisioning(
  store: ScimStore, homeOrganization: string, principal: Principal, home: string
) {
  const membership = requireAcademyLearnerMembership(principal, home);
  if (membership === "home") return requireActiveScimUser(store, homeOrganization, principal.subject);
  if (process.env.SCIM_ENFORCE_AFRICA_LEARNERS !== "true"
    && process.env.SCIM_ENFORCE_PROVISIONED_USERS !== "true") return;
  const tenant = principal.tenantId?.toLowerCase();
  const oid = principal.directoryObjectId?.toLowerCase();
  if (!tenant || !oid || !isTenantQualifiedSubject(tenant, principal.subject)
    || principal.subject.toLowerCase() !== tenant + ":" + oid) {
    throw new HttpError(403, "Active organization provisioning required.");
  }
  let partition: string;
  try { partition = requirePartnerScimBinding(tenant); }
  catch { throw new HttpError(503, "Partner learner provisioning is not configured."); }
  await requireActiveScimUser(store, partition, oid, true);
}
