import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTenantScopeResolver } from './tenant-scope.mjs';

const tid = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const subject = `${tid}:user`;
const principal = { tenantId: tid, subject, roles: ['Portal.Admin'] };
const membership = { organizationId: 'org-a', identityTenantId: tid, subject, status: 'Active', role: 'Integration.Admin' };
const entitlement = { organizationId: 'org-a', entitlement: 'academy.integrations', status: 'Active', validUntil: 2000 };
const denial = { ok: false, reason: 'denied' };
const make = overrides => createTenantScopeResolver({ authenticate: async () => principal,
  readMembership: async () => membership, readEntitlement: async () => entitlement, now: () => 1000, ...overrides });

test('verified identity, organisation membership and entitlement produce a frozen scoped role', async () => {
  const result = await make()({}, 'org-a');
  assert.deepEqual(result, { ok: true, scope: { tenantId: 'org-a', role: 'Portal.Admin', subscriptionActive: true } });
  assert.ok(Object.isFrozen(result.scope));
});
test('operator remains an operator despite token admin claim', async () => {
  const result = await make({ readMembership: async () => ({ ...membership, role: 'Integration.Operator' }) })({}, 'org-a');
  assert.equal(result.scope.role, 'Integration.Operator');
});
test('authentication failure and malformed identity deny before membership lookup', async () => {
  for (const authenticate of [async () => { throw Error('private'); }, async () => null, async () => ({ ...principal, tenantId: 'bad' }), async () => ({ ...principal, subject: '' })]) {
    let calls = 0;
    assert.deepEqual(await make({ authenticate, readMembership: async () => { calls++; } })({}, 'org-a'), denial);
    assert.equal(calls, 0);
  }
});
test('invalid organisation and cross-organisation membership deny', async () => {
  for (const org of ['../org-a', '', 'org-b']) assert.deepEqual(await make()({}, org), denial);
});
test('wrong directory, subject, inactive membership and global role deny', async () => {
  for (const patch of [{ identityTenantId: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb' }, { subject: 'other' }, { status: 'Revoked' }, { role: 'Portal.Admin' }, { role: 'Learner' }]) {
    assert.deepEqual(await make({ readMembership: async () => ({ ...membership, ...patch }) })({}, 'org-a'), denial);
  }
});
test('missing, expired, suspended, wrong-tenant and unrelated entitlements deny', async () => {
  for (const value of [null, ...[{ validUntil: 1000 }, { validUntil: '2000' }, { status: 'Suspended' }, { organizationId: 'org-b' }, { entitlement: 'academy.course.123' }].map(patch => ({ ...entitlement, ...patch }))]) {
    assert.deepEqual(await make({ readEntitlement: async () => value })({}, 'org-a'), denial);
  }
});
test('lookup outages are sanitised and identity is snapshotted before asynchronous reads', async () => {
  for (const dependency of ['readMembership', 'readEntitlement']) assert.deepEqual(await make({ [dependency]: async () => { throw Error('private storage detail'); } })({}, 'org-a'), denial);
  const mutable = { ...principal };
  const result = await make({ authenticate: async () => mutable, readMembership: async (...args) => {
    assert.deepEqual(args, ['org-a', tid, subject]); mutable.subject = 'other'; return membership;
  } })({}, 'org-a');
  assert.equal(result.ok, true);
});
test('expiry is evaluated after entitlement lookup and invalid clocks fail closed', async () => {
  let time = 1000;
  assert.deepEqual(await make({ now: () => time, readEntitlement: async () => { time = 2000; return entitlement; } })({}, 'org-a'), denial);
  assert.deepEqual(await make({ now: () => NaN })({}, 'org-a'), denial);
});
