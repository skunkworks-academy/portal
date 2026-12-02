export const providers = Object.freeze(['cisco-netacad','skillable','comptia','ibm','microsoft-training','linux-foundation','moodle','canvas','linkedin','linkedin-learning','microsoft-learn','custom-rest']);
export const capabilities = Object.freeze(['catalog','schedule','enrol','labs','progress','assessment','cancel','profile','credentials']);
export function evaluateOperation({tenantId, role, subscriptionActive, connection, capability}) {
  if (!tenantId || !['Portal.Admin','Integration.Operator'].includes(role)) return 'denied';
  if (subscriptionActive !== true) return 'denied';
  if (!connection || connection.tenantId !== tenantId || connection.enabled !== true || !providers.includes(connection.provider)) return 'denied';
  if (!capabilities.includes(capability)) return 'denied';
  // Provider attestations must be an exact, validated capability list.
  // A string, object or partial substring is not a verified integration.
  if (connection.verifiedCapabilities !== undefined &&
      (!Array.isArray(connection.verifiedCapabilities) ||
       connection.verifiedCapabilities.some(name => !capabilities.includes(name)))) return 'denied';
  if (!connection.verifiedCapabilities?.includes(capability)) return 'manual_required';
  return 'eligible_for_dispatch';
}
// Inputs must be derived from authenticated server-side records, never caller claims.
// Eligibility is not proof of external fulfilment.
