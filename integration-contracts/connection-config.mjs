import { randomUUID } from 'node:crypto';
import { providers } from './provider-registry.mjs';

// This service is not an HTTP endpoint. Its scope must be resolved from verified
// tenant membership, roles and subscription records, never from browser input.
// Store methods must enforce tenant partitions and atomic version comparisons.
const id = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(value);
const label = value => typeof value === 'string' && value.trim().length > 0 && value.trim().length <= 100 && !/[\x00-\x1f\x7f]/.test(value);
const object = value => value !== null && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype;
const exact = (value, keys) => object(value) && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
const version = value => Number.isSafeInteger(value) && value >= 0 && value < Number.MAX_SAFE_INTEGER;
const denied = () => ({ ok: false, reason: 'denied' });
const invalid = () => ({ ok: false, reason: 'invalid_input' });
const missing = () => ({ ok: false, reason: 'not_found_or_conflict' });

function permitted(scope, write) {
  return id(scope?.tenantId) && scope.subscriptionActive === true &&
    (scope.role === 'Portal.Admin' || (!write && scope.role === 'Integration.Operator'));
}
function validRecord(record, tenantId, connectionId) {
  return record?.tenantId === tenantId && id(record.id) &&
    (connectionId === undefined || record.id === connectionId) && providers.includes(record.provider) &&
    label(record.label) && typeof record.enabled === 'boolean' && Number.isSafeInteger(record.version) && record.version >= 0;
}
// Explicit allowlist: never expose credential references, attestations, tokens or provider payloads.
function summary(record) {
  return { id: record.id, provider: record.provider, label: record.label, enabled: record.enabled, version: record.version };
}

export function createConnectionService(store) {
  return {
    async list(scope) {
      if (!permitted(scope, false)) return denied();
      const { tenantId } = scope;
      const records = await store.list(tenantId);
      if (!Array.isArray(records) || records.some(record => !validRecord(record, tenantId))) return denied();
      return { ok: true, connections: records.map(summary) };
    },
    async create(scope, input) {
      if (!permitted(scope, true)) return denied();
      if (!exact(input, ['provider', 'label']) || !providers.includes(input.provider) || !label(input.label)) return invalid();
      // No customer-supplied tenant, ID, endpoint, secret, enabled flag or capability attestation.
      const record = { id: randomUUID(), tenantId: scope.tenantId, provider: input.provider, label: input.label.trim(), enabled: false, verifiedCapabilities: [], version: 0 };
      // createIfAbsent must atomically insert only in the supplied tenant partition.
      if (await store.createIfAbsent(scope.tenantId, record) !== true) return missing();
      return { ok: true, connection: summary(record) };
    },
    async disable(scope, input) {
      if (!permitted(scope, true)) return denied();
      if (!exact(input, ['id', 'expectedVersion']) || !id(input.id) || !version(input.expectedVersion)) return invalid();
      // Bind the authorized tenant, target and version before the first await.
      const { tenantId } = scope;
      const { id: connectionId, expectedVersion } = input;
      const record = await store.get(tenantId, connectionId);
      if (!validRecord(record, tenantId, connectionId) || record.version !== expectedVersion) return missing();
      // Disable and invalidate previous capability verification in one atomic write.
      const next = { ...record, enabled: false, verifiedCapabilities: [], version: record.version + 1 };
      if (await store.replaceIfVersion(tenantId, connectionId, expectedVersion, next) !== true) return missing();
      return { ok: true, connection: summary(next) };
    },
  };
}
