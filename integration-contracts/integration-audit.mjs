// Append-only audit persistence contract. Synthetic testing only; no runtime wiring.
// The membership reference is pseudonymous, not anonymous. Production retention,
// write permissions and transaction/outbox coupling require separate acceptance.
export function createIntegrationAuditWriter(store) {
  const collection = 'integration-audit-v1';
  const organization = value => typeof value === 'string' && value.length >= 1 && value.length <= 100 && !/[^A-Za-z0-9_-]/.test(value);
  const uuid = value => typeof value === 'string' && value.length === 36 && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value);
  const actor = value => typeof value === 'string' && value.length === 64 && !/[^0-9a-f]/.test(value);
  const fields = ['eventId', 'actorRef', 'connectionId', 'kind', 'version', 'occurredAt'];
  const exact = (value, keys) => value !== null && typeof value === 'object' &&
    Object.getPrototypeOf(value) === Object.prototype &&
    Reflect.ownKeys(value).length === keys.length &&
    keys.every(key => Object.hasOwn(Object.getOwnPropertyDescriptor(value, key) ?? {}, 'value'));
  const unavailable = () => new Error('Integration audit unavailable.');
  const invalid = () => new Error('Invalid integration audit event.');
  return Object.freeze({
    async append(scope, input) {
      // Internal boundary only: scope and actorRef must be derived by the
      // future server composition from the SAME verified membership.
      // No route, browser input, external provider or credential is accepted.
      const tenantId = scope?.tenantId;
      if (!organization(tenantId) || scope.role !== 'Portal.Admin' || scope.subscriptionActive !== true) throw invalid();
      if (!exact(input, fields)) throw invalid();
      const {eventId, actorRef, connectionId, kind, version, occurredAt} = input;
      if (!uuid(eventId) || !uuid(connectionId) || !actor(actorRef) ||
          !Number.isSafeInteger(version) || version < 0 ||
          !Number.isSafeInteger(occurredAt) || occurredAt <= 0 ||
          !((kind === 'connection.draft_created' && version === 0) ||
            (kind === 'connection.disabled' && version > 0))) throw invalid();
      const record = Object.freeze({tenantId, eventId, actorRef, connectionId, kind, version, occurredAt});
      const key = `${tenantId}:${eventId}`;
      try {
        await store.put(collection, key, record, {ifAbsent: true});
        return 'appended';
      } catch (error) {
        if (error?.status !== 409) throw unavailable();
      }
      // Retry after a lost acknowledgement is safe only for an identical
      // event. Never overwrite or accept a different payload or partition.
      try {
        const existing = await store.get(collection, key);
        const keys = ['tenantId', ...fields];
        if (!exact(existing, keys) || keys.some(k => existing[k] !== record[k])) throw unavailable();
        return 'already_appended';
      } catch {
        throw unavailable();
      }
    }
  });
}
