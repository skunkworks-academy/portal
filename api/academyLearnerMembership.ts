import type { Principal } from "./auth.js";
import { HttpError } from "./http.js";
import { requireActiveScimUser } from "./scimAccess.js";
import { requirePartnerScimBinding } from "./scimAuth.js";
import type { ScimStore } from "./scimDomain.js";

const guid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const consumer = "9188040d-6c67-4c5b-b112-36a304b66dad";
type Membership = { kind: "home" } | { kind: "partner"; tenantId: string; objectId: string };

/** An authenticated public account is not, by itself, an Academy LMS member. */
export function academyLearnerMembership(principal: Principal, homeTenant: string,
  denial = "Academy learner membership is not provisioned."): Membership {
  const home = homeTenant.toLowerCase();
  const tenantId = principal.tenantId?.toLowerCase();
  if (home && tenantId === home) return { kind: "home" };
  const approved = (process.env.ACADEMY_PARTNER_LEARNER_TENANT_ID ?? "").trim().toLowerCase();
  const objectId = principal.directoryObjectId?.toLowerCase();
  if (!home || !approved || !guid.test(approved) || approved === consumer
    || tenantId !== approved || !objectId || !guid.test(objectId)
    || principal.subject.toLowerCase() !== approved + ":" + objectId) {
    throw new HttpError(403, denial);
  }
  return { kind: "partner", tenantId: approved, objectId };
}

/** Keep shared Academy course scope, but never resolve partner provisioning
 * from the home partition or from a browser-supplied email/organization. */
export async function requireAcademyLearnerProvisioning(
  store: ScimStore, homeOrganization: string, principal: Principal, membership: Membership
) {
  if (membership.kind === "home") {
    await requireActiveScimUser(store, homeOrganization, principal.subject);
    return;
  }
  let partition: string;
  try { partition = requirePartnerScimBinding(membership.tenantId); }
  catch { throw new HttpError(503, "Partner learner provisioning is not configured."); }
  // Mandatory for partner learners even before global home SCIM enforcement.
  await requireActiveScimUser(store, partition, membership.objectId, true);
}
