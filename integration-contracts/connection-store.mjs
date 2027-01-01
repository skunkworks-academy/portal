import { isDeepStrictEqual } from 'node:util';

// Adapter for the existing CosmosLmsStore interface; no network client or
// credential material is created here. Use only with a verified server scope.
const collection = 'provider-connections-v1';
const safeId = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(value);
const validVersion = value => Number.isSafeInteger(value) && value >= 0;
const unavailable = () => new Error('Integration storage unavailable.');
function prefix(tenantId) {
  // CosmosLmsStore derives the partition from the first colon-delimited field.
  if (!safeId(tenantId)) throw new Error('Invalid integration storage identifier.');
  return tenantId + ':';
}
function key(tenantId, connectionId) {
  if (!safeId(connectionId)) throw new Error('Invalid integration storage identifier.');
  return prefix(tenantId) + connectionId;
}
function checked(record, tenantId, connectionId) {
  if (!record || record.tenantId !== tenantId || !safeId(record.id) ||
      (connectionId !== undefined && record.id !== connectionId) || !validVersion(record.version)) throw unavailable();
  return record;
}
async function read(operation) {
  try { return await operation(); } catch { throw unavailable(); }
}
async function write(operation) {
  try { await operation(); return true; } catch (error) {
    if (error?.status === 409) return false;
    throw unavailable();
  }
}
export function createConnectionStore(store) {
  return {
    async list(tenantId) {
      const p = prefix(tenantId);
      const records = await read(() => store.list(collection, p));
      if (!Array.isArray(records)) throw unavailable();
      const ids = new Set();
      for (const record of records) {
        checked(record, tenantId);
        if (ids.has(record.id)) throw unavailable();
        ids.add(record.id);
      }
      return records;
    },
    async get(tenantId, connectionId) {
      const k = key(tenantId, connectionId);
      const record = await read(() => store.get(collection, k));
      return record === null ? null : checked(record, tenantId, connectionId);
    },
    async createIfAbsent(tenantId, record) {
      // Validate and persist the same detached snapshot, even if the caller
      // mutates its original object while the backend awaits authentication.
      let snapshot;
      try { snapshot = structuredClone(record); } catch { throw unavailable(); }
      const k = key(tenantId, snapshot?.id);
      checked(snapshot, tenantId, snapshot.id);
      if (snapshot.version !== 0 || snapshot.enabled !== false || !Array.isArray(snapshot.verifiedCapabilities) || snapshot.verifiedCapabilities.length !== 0) throw unavailable();
      return write(() => store.put(collection, k, snapshot, { ifAbsent: true }));
    },
    async replaceIfVersion(tenantId, connectionId, expectedVersion, record) {
      const k = key(tenantId, connectionId);
      checked(record, tenantId, connectionId);
      if (!validVersion(expectedVersion) || expectedVersion >= Number.MAX_SAFE_INTEGER || record.version !== expectedVersion + 1) throw unavailable();
      const existing = await read(() => store.getWithEtag(collection, k));
      if (existing === null) return false;
      checked(existing?.value, tenantId, connectionId);
      if (existing.value.version !== expectedVersion) return false;
      if (typeof existing.etag !== 'string' || !/^["A-Za-z0-9_=-]+$/.test(existing.etag)) throw unavailable();
      // This adapter currently supports disabling only. Activation and credential
      // changes require a separately verified server-side lifecycle.
      const disabled = { ...existing.value, enabled: false, verifiedCapabilities: [], version: expectedVersion + 1 };
      if (!isDeepStrictEqual(record, disabled)) throw unavailable();
      return write(() => store.putIfMatch(collection, k, disabled, existing.etag));
    }
  };
}
