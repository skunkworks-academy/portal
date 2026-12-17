import { createHash, randomUUID } from 'node:crypto';
import { createConnectionService } from './connection-config.mjs';
import { createConnectionStore } from './connection-store.mjs';
import { isCanonicalTenantId } from './provider-registry.mjs';
import { createTenantAuthorityReaders, membershipKey } from './tenant-authority.mjs';
import { createTenantScopeResolver } from './tenant-scope.mjs';

// Isolated server contract; no live route or Cosmos transport is registered.
export function createAuditedConnectionMutator({authenticate, store, executeBatch, now = Date.now}) {
  // Server-owned dependencies only. executeBatch must execute one ATOMIC Cosmos
  // transaction against the existing container and specified logical partition.
  // It returns ordered operation results (statusCode); no sequential fallback.
  const denied = () => ({ok: false, reason: 'denied'});
  const invalid = () => ({ok: false, reason: 'invalid_input'});
  const unavailable = () => new Error('Integration mutation unavailable.');
  const uuid = value => typeof value === 'string' && value.length === 36 && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value);
  const snapshotInput = (input, fields) => {
    if (!input || Object.getPrototypeOf(input) !== Object.prototype || Reflect.ownKeys(input).length !== fields.length) return null;
    const copy = {};
    for (const key of fields) {
      const d = Object.getOwnPropertyDescriptor(input, key);
      if (!d || !Object.hasOwn(d, 'value') || !['string','number'].includes(typeof d.value)) return null;
      copy[key] = d.value;
    }
    return Object.freeze(copy);
  };
  const document = (collection, key, tenantId, value) => ({
    id: `${collection}:${key}`, organizationId: tenantId, collection, value
  });
  const authority = createTenantAuthorityReaders(store);
  async function mutate(request, organizationId, input, kind) {
    if (!isCanonicalTenantId(organizationId) || typeof executeBatch !== 'function') return denied();
    let attempted = false, eventId, revoked = false;
    try {
      const creating = kind === 'connection.draft_created';
      const payload = snapshotInput(input, creating ? ['provider','label'] : ['id','expectedVersion']);
      // The existing audit format accepts UUID connections only; legacy
      // non-UUID records require an explicit migration before audited writes.
      if (!payload || (!creating && !uuid(payload.id))) return invalid();
      const principal = await authenticate(request);
      const identity = Object.freeze({tenantId: principal?.tenantId, subject: principal?.subject});
      const resolve = createTenantScopeResolver({...authority, authenticate: async () => identity, now});
      const before = await resolve(request, organizationId);
      if (!before.ok || before.scope.role !== 'Portal.Admin') return denied();
      // Include the organisation in the pseudonymous membership reference.
      const actorRef = createHash('sha256').update(membershipKey(organizationId, identity.tenantId, identity.subject)).digest('hex');
      eventId = randomUUID();
      const commit = async (collection, key, record, etag) => {
        if (collection !== 'provider-connections-v1' || record?.tenantId !== organizationId ||
            !uuid(record.id) || key !== `${organizationId}:${record.id}` ||
            (!creating && record.id !== payload.id) ||
            !Number.isSafeInteger(record.version) || (creating ? record.version !== 0 : record.version !== payload.expectedVersion + 1) ||
            record.enabled !== false || !Array.isArray(record.verifiedCapabilities) || record.verifiedCapabilities.length !== 0 ||
            (creating ? etag !== undefined : typeof etag !== 'string' || !/^[\"A-Za-z0-9_=-]+$/.test(etag))) throw unavailable();
        const saved = structuredClone(record);
        const connectionDoc = document(collection, key, organizationId, saved);
        const finalAuthority = await resolve(request, organizationId);
        if (!finalAuthority.ok || finalAuthority.scope.role !== 'Portal.Admin') {
          revoked = true;
          throw unavailable();
        }
        const occurredAt = now();
        if (!Number.isSafeInteger(occurredAt) || occurredAt <= 0) throw unavailable();
        const auditDoc = document('integration-audit-v1', `${organizationId}:${eventId}`, organizationId, {
          tenantId: organizationId, eventId, actorRef, connectionId: saved.id, kind, version: saved.version, occurredAt
        });
        const operations = [
          creating ? {operationType: 'Create', resourceBody: connectionDoc} :
            {operationType: 'Replace', id: connectionDoc.id, ifMatch: etag, resourceBody: connectionDoc},
          {operationType: 'Create', resourceBody: auditDoc}
        ];
        if (attempted) throw unavailable();
        attempted = true;
        let codes;
        try {
          const results = await executeBatch(organizationId, operations);
          if (!Array.isArray(results) || results.length !== 2) throw unavailable();
          codes = [results[0]?.statusCode, results[1]?.statusCode];
        } catch {
          // An exception (even status 409) is not a verified rollback result.
          // Prevent the existing store's conflict mapping from swallowing it.
          throw unavailable();
        }
        if (codes[0] === (creating ? 201 : 200) && codes[1] === 201) return;
        // Recognise only an explicit complete rollback result. A timeout,
        // malformed acknowledgement or ambiguous error requires reconciliation.
        if (([404,409,412].includes(codes[0]) && codes[1] === 424) ||
            (codes[0] === 424 && codes[1] === 409)) {
          const conflict = unavailable();
          conflict.status = 409;
          throw conflict;
        }
        throw unavailable();
      };
      // Reuse the established validation, ETag/version checks, disabled state
      // and allowlisted response. The ordinary store write methods are never
      // exposed to the connection service on this path.
      const atomicBackend = {
        get: (collection, key) => store.get(collection, key),
        getWithEtag: (collection, key) => store.getWithEtag(collection, key),
        put: (collection, key, record, options) => {
          if (!creating || options?.ifAbsent !== true) throw unavailable();
          return commit(collection, key, record);
        },
        putIfMatch: (collection, key, record, etag) => {
          if (creating) throw unavailable();
          return commit(collection, key, record, etag);
        }
      };
      const service = createConnectionService(createConnectionStore(atomicBackend));
      const result = creating ? await service.create(before.scope, payload) : await service.disable(before.scope, payload);
      return result.ok ? {...result, auditEventId: eventId} : result;
    } catch {
      if (attempted) return {ok: false, reason: 'reconciliation_required', auditEventId: eventId};
      return revoked ? denied() : {ok: false, reason: 'unavailable'};
    }
  }
  return Object.freeze({
    createDraft: (request, organizationId, input) => mutate(request, organizationId, input, 'connection.draft_created'),
    disable: (request, organizationId, input) => mutate(request, organizationId, input, 'connection.disabled')
  });
}
