import type { Principal } from "./auth.js";

const guid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Preserve legacy home subject keys; accept a qualified partner subject only
 * when it exactly represents the verified tenant and directory object ID.
 * Never use this for caller-controlled resource identifiers. */
export function validLearnerSubject(principal: Pick<Principal, "subject" | "tenantId" | "directoryObjectId">) {
  if (/^[a-zA-Z0-9_-]{1,100}$/.test(principal.subject)) return true;
  return !!principal.tenantId && guid.test(principal.tenantId)
    && !!principal.directoryObjectId && guid.test(principal.directoryObjectId)
    && principal.subject.toLowerCase() === principal.tenantId.toLowerCase() + ":" + principal.directoryObjectId.toLowerCase();
}
