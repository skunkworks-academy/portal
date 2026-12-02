// Isolated contract: authenticate must verify the request using the server-side
// identity boundary; both readers must return authoritative tenant-scoped records.
// No HTTP route, production repository, or external provider is wired here.
const orgId = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(value);
const directoryId = value => typeof value === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value);
const subjectId = value => typeof value === 'string' && value.length > 0 && value.length <= 256 && !/[\s\x00-\x1f\x7f]/.test(value);
const denied = () => ({ ok: false, reason: 'denied' });

export function createTenantScopeResolver({ authenticate, readMembership, readEntitlement, now = Date.now }) {
  return async function resolve(request, organizationId) {
    if (!orgId(organizationId)) return denied();
    try {
      const principal = await authenticate(request);
      const identityTenantId = principal?.tenantId;
      const subject = principal?.subject;
      if (!directoryId(identityTenantId) || !subjectId(subject)) return denied();
      const membership = await readMembership(organizationId, identityTenantId, subject);
      if (membership?.organizationId !== organizationId || membership.identityTenantId !== identityTenantId ||
          membership.subject !== subject || membership.status !== 'Active') return denied();
      // Map organisation-local roles only; never trust token roles or email.
      // Portal.Admin here is the existing connection-service contract, not a
      // global Portal role and must not be reused for platform authorisation.
      const role = membership.role === 'Integration.Admin' ? 'Portal.Admin' :
        membership.role === 'Integration.Operator' ? 'Integration.Operator' : null;
      if (!role) return denied();
      const entitlement = await readEntitlement(organizationId);
      const at = now();
      if (entitlement?.organizationId !== organizationId || entitlement.status !== 'Active' ||
          entitlement.entitlement !== 'academy.integrations' || !Number.isSafeInteger(at) || at < 0 ||
          !Number.isSafeInteger(entitlement.validUntil) || entitlement.validUntil <= at) return denied();
      return { ok: true, scope: Object.freeze({ tenantId: organizationId, role, subscriptionActive: true }) };
    } catch {
      return denied();
    }
  };
}
