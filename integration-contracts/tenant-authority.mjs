import { createHash } from 'node:crypto';

// Read-only adapter for the existing tenant-partitioned LMS store. These are
// dedicated, server-managed collections; no membership or entitlement writer,
// provisioning, authentication, or Marketplace fulfilment is exposed here.
const memberships = 'integration-memberships-v1';
const entitlements = 'integration-entitlements-v1';
const organization = value => typeof value === 'string' && value.length >= 1 && value.length <= 100 && !/[^A-Za-z0-9_-]/.test(value);
const directory = value => typeof value === 'string' && value.length === 36 && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value);
const subject = value => typeof value === 'string' && value.length >= 1 && value.length <= 256 && !/[\s\x00-\x1f\x7f]/.test(value);
const unavailable = () => new Error('Integration authority unavailable.');

export function membershipKey(organizationId, identityTenantId, subjectId) {
  if (!organization(organizationId) || !directory(identityTenantId) || !subject(subjectId)) throw unavailable();
  // Hash an unambiguous tuple, not a delimiter-concatenated subject. The first
  // field remains the Cosmos partition; the digest is not anonymisation.
  const digest = createHash('sha256').update(JSON.stringify([identityTenantId, subjectId])).digest('hex');
  return `${organizationId}:${digest}`;
}

export function createTenantAuthorityReaders(store) {
  async function get(collection, key) {
    try { return await store.get(collection, key); } catch { throw unavailable(); }
  }
  return Object.freeze({
    async readMembership(organizationId, identityTenantId, subjectId) {
      const key = membershipKey(organizationId, identityTenantId, subjectId);
      const record = await get(memberships, key);
      if (record === null) return null;
      if (record?.organizationId !== organizationId || record.identityTenantId !== identityTenantId || record.subject !== subjectId) throw unavailable();
      if (record.status !== 'Active' || !['Integration.Admin', 'Integration.Operator'].includes(record.role)) return null;
      return Object.freeze({ organizationId, identityTenantId, subject: subjectId, status: 'Active', role: record.role });
    },
    async readEntitlement(organizationId) {
      if (!organization(organizationId)) throw unavailable();
      const record = await get(entitlements, `${organizationId}:academy.integrations`);
      if (record === null) return null;
      if (record?.organizationId !== organizationId || record.entitlement !== 'academy.integrations') throw unavailable();
      if (record.status !== 'Active' || !Number.isSafeInteger(record.validUntil) || record.validUntil <= 0) return null;
      // Expiry is evaluated by the scope resolver after this read, not cached.
      return Object.freeze({ organizationId, entitlement: 'academy.integrations', status: 'Active', validUntil: record.validUntil });
    }
  });
}
