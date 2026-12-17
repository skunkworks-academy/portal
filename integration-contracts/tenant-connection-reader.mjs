import { createConnectionService } from './connection-config.mjs';
import { createConnectionStore } from './connection-store.mjs';
import { isCanonicalTenantId } from './provider-registry.mjs';
import { createTenantAuthorityReaders } from './tenant-authority.mjs';
import { createTenantScopeResolver } from './tenant-scope.mjs';

const denied = () => ({ ok: false, reason: 'denied' });

// Server-only, read-only composition seam. authenticate must be supplied by the
// existing verified-identity boundary, never by browser claims. This module does
// not register a route, construct a production store or activate a provider.
export function createTenantConnectionReader({ authenticate, store, now = Date.now }) {
  const readers = createTenantAuthorityReaders(store);
  const service = createConnectionService(createConnectionStore(store));
  return Object.freeze({
    async list(request, organizationId) {
      if (!isCanonicalTenantId(organizationId)) return denied();
      try {
        const principal = await authenticate(request);
        // Bind both authority reads to the same verified identity. Do not retain
        // mutable principal state, global token roles, email or caller scope.
        const identity = Object.freeze({ tenantId: principal?.tenantId, subject: principal?.subject });
        const resolve = createTenantScopeResolver({ ...readers, authenticate: async () => identity, now });
        const before = await resolve(request, organizationId);
        if (!before.ok) return denied();
        const result = await service.list(before.scope);
        if (!result.ok) return denied();
        // Suppress the result when fresh authority reads observe revocation or
        // expiry after reading connections. These sequential reads depend on
        // store consistency; they do not guarantee instantaneous revocation.
        const after = await resolve(request, organizationId);
        if (!after.ok) return denied();
        return result;
      } catch {
        return denied();
      }
    }
  });
}
