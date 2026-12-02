export const providers = Object.freeze(['cisco-netacad','skillable','comptia','ibm','microsoft-training','linux-foundation','moodle','canvas','linkedin','linkedin-learning','microsoft-learn','custom-rest']);
export const capabilities = Object.freeze(['catalog','schedule','enrol','labs','progress','assessment','cancel','profile','credentials']);
export const isCanonicalTenantId = value => typeof value === 'string' && value.length >= 1 && value.length <= 100 && !/[^A-Za-z0-9_-]/.test(value);
export function evaluateOperation({tenantId, role, subscriptionActive, connection, capability}) {
  if (!isCanonicalTenantId(tenantId) || !['Portal.Admin','Integration.Operator'].includes(role)) return 'denied';
  if (subscriptionActive !== true) return 'denied';
  if (!connection || connection.tenantId !== tenantId || connection.enabled !== true || !providers.includes(connection.provider)) return 'denied';
  if (!capabilities.includes(capability)) return 'denied';
  // Read only dense own data entries; never call methods on an attestation.
  const attestation = connection.verifiedCapabilities;
  if (attestation === undefined) return 'manual_required';
  if (!Array.isArray(attestation) || attestation.length > capabilities.length ||
      Reflect.ownKeys(attestation).length !== attestation.length + 1) return 'denied';
  const verified = new Set();
  for (let index = 0; index < attestation.length; index++) {
    const entry = Object.getOwnPropertyDescriptor(attestation, String(index));
    if (!entry || !Object.hasOwn(entry, 'value') || !capabilities.includes(entry.value) || verified.has(entry.value)) return 'denied';
    verified.add(entry.value);
  }
  if (!verified.has(capability)) return 'manual_required';
  return 'eligible_for_dispatch';
}
// Inputs must be derived from authenticated server-side records, never caller claims.
// Eligibility is not proof of external fulfilment.
