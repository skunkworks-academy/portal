import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTenantAuthorityReaders, membershipKey } from './tenant-authority.mjs';
import { createTenantScopeResolver } from './tenant-scope.mjs';

const tid = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const sub = `${tid}:user`;
const org = 'org-a';
const member = { organizationId: org, identityTenantId: tid, subject: sub, status: 'Active', role: 'Integration.Operator' };
const entitlement = { organizationId: org, entitlement: 'academy.integrations', status: 'Active', validUntil: 2000 };
const denied = { ok: false, reason: 'denied' };
const mk = membershipKey(org, tid, sub);
const ek = `${org}:academy.integrations`;
const readers = (m = member, e = entitlement) => createTenantAuthorityReaders({ get: async (collection, key) => {
  if (collection === 'integration-memberships-v1' && key === mk) return m;
  if (collection === 'integration-entitlements-v1' && key === ek) return e;
  return null;
} });
const resolve = (r, now = () => 1000) => createTenantScopeResolver({ ...r, authenticate: async () => ({ tenantId: tid, subject: sub, roles: ['Portal.Admin'] }), now });

test('membership keys are deterministic, partitioned and do not contain the subject', () => {
  assert.match(mk, /^org-a:[a-f0-9]{64}$/);
  assert.equal(membershipKey(org, tid, sub), mk);
  assert.notEqual(membershipKey(org, tid, 'other'), mk);
  assert.notEqual(membershipKey(org, 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', sub), mk);
  assert.notEqual(membershipKey('org-b', tid, sub), mk);
});
test('invalid key inputs never reach storage', async () => {
  let calls = 0;
  const r = createTenantAuthorityReaders({ get: async () => { calls++; } });
  for (const bad of ['', 'org:a', '../org', 'org-a\n', 'a'.repeat(101)]) {
    await assert.rejects(r.readMembership(bad, tid, sub), /Integration authority unavailable/);
    await assert.rejects(r.readEntitlement(bad), /Integration authority unavailable/);
  }
  await assert.rejects(r.readMembership(org, 'invalid', sub));
  await assert.rejects(r.readMembership(org, tid, 'a b'));
  assert.equal(calls, 0);
});
test('reads are tenant-scoped, return only projected immutable fields, and never write', async () => {
  const calls = [];
  const r = createTenantAuthorityReaders({ get: async (...args) => {
    calls.push(args); return args[0] === 'integration-memberships-v1' ? { ...member, unrelated: 'private' } : { ...entitlement, unrelated: 'private' };
  } });
  const m = await r.readMembership(org, tid, sub);
  const e = await r.readEntitlement(org);
  assert.deepEqual(calls, [['integration-memberships-v1', mk], ['integration-entitlements-v1', ek]]);
  assert.deepEqual(m, member); assert.deepEqual(e, entitlement);
  assert.ok(Object.isFrozen(m) && Object.isFrozen(e));
});
test('cross-tenant or misbound storage results are rejected', async () => {
  for (const patch of [{ organizationId: 'org-b' }, { identityTenantId: 'other' }, { subject: 'other' }]) {
    await assert.rejects(readers({ ...member, ...patch }).readMembership(org, tid, sub), /Integration authority unavailable/);
  }
  for (const patch of [{ organizationId: 'org-b' }, { entitlement: 'other' }]) {
    await assert.rejects(readers(member, { ...entitlement, ...patch }).readEntitlement(org), /Integration authority unavailable/);
  }
});
test('missing, revoked and invalid authority records deny', async () => {
  for (const m of [null, { ...member, status: 'Revoked' }, { ...member, role: 'Portal.Admin' }]) {
    assert.deepEqual(await resolve(readers(m))({}, org), denied);
  }
  for (const e of [null, { ...entitlement, status: 'Suspended' }, { ...entitlement, validUntil: '2000' }, { ...entitlement, validUntil: 0 }]) {
    assert.deepEqual(await resolve(readers(member, e))({}, org), denied);
  }
});
test('storage failures are sanitised and deny in composition', async () => {
  const r = createTenantAuthorityReaders({ get: async () => { throw Error('private storage detail'); } });
  await assert.rejects(r.readMembership(org, tid, sub), { message: 'Integration authority unavailable.' });
  await assert.rejects(r.readEntitlement(org), { message: 'Integration authority unavailable.' });
  assert.deepEqual(await resolve(r)({}, org), denied);
});
test('resolver composition honours tenant role, expiry, and fresh reads', async () => {
  let current = member;
  let time = 1000;
  const r = createTenantAuthorityReaders({ get: async (collection, key) => key === mk && collection === 'integration-memberships-v1' ? current : key === ek && collection === 'integration-entitlements-v1' ? entitlement : null });
  const auth = resolve(r, () => time);
  assert.deepEqual(await auth({}, org), { ok: true, scope: { tenantId: org, role: 'Integration.Operator', subscriptionActive: true } });
  assert.deepEqual(await auth({}, 'org-b'), denied);
  time = 2000;
  assert.deepEqual(await auth({}, org), denied);
  time = 1000;
  current = { ...member, status: 'Revoked' };
  assert.deepEqual(await auth({}, org), denied);
});
