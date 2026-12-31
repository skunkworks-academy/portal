/** Explicitly approved first-party Entra directories. Never infer membership
 * from an email suffix or accept a browser-supplied tenant as authentication.
 */
export const SKUNKWORKS_DIGITAL_TENANT_ID = "338a8916-80d9-467c-a94a-7f61d04ef7d5";
export const SKUNKWORKS_AFRICA_TENANT_ID = "972e8de4-e365-43a3-99ec-c86a0cc249e8";
const guid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
export function academyLearnerMembership(tenantId: string | undefined, homeTenantId: string): "home" | "africa" | null {
  const tenant = tenantId?.toLowerCase(), home = homeTenantId.toLowerCase();
  if (!tenant || !home) return null;
  if (tenant === home) return "home";
  return home === SKUNKWORKS_DIGITAL_TENANT_ID && tenant === SKUNKWORKS_AFRICA_TENANT_ID ? "africa" : null;
}
export function isAcademyLearnerTenant(tenantId: string | undefined, homeTenantId: string) {
  return academyLearnerMembership(tenantId, homeTenantId) !== null;
}
/** External organizational subjects are two validated GUIDs. */
export function isTenantQualifiedSubject(tenantId: string | undefined, subject: string) {
  if (!tenantId || !guid.test(tenantId)) return false;
  const parts = subject.split(":");
  return parts.length === 2 && guid.test(parts[0]) && guid.test(parts[1]) && parts[0].toLowerCase() === tenantId.toLowerCase();
}
export function validLearnerStorageSubject(tenantId: string | undefined, subject: string) {
  return /^[a-zA-Z0-9_-]{1,100}$/.test(subject) || isTenantQualifiedSubject(tenantId, subject);
}
