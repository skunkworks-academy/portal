import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTenantConnectionReader } from './tenant-connection-reader.mjs';
import { membershipKey } from './tenant-authority.mjs';

const tid = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const subject = `${tid}:user`;
const organizationId = 'org-a';
const denied = { ok: false, reason: 'denied' };
const principal = { tenantId: tid, subject, roles: ['Portal.Admin'], email: 'ignored@example.invalid' };
const member = { organizationId, identityTenantId: tid, subject, status: 'Active', role: 'Integration.Operator' };
const entitlement = { organizationId, entitlement: 'academy.integrations', status: 'Active', validUntil: 2000 };
const connection = { tenantId: organizationId, id: 'connection-a', provider: 'moodle', label: 'Synthetic connection', enabled: false, version: 0,
  credentialReference: 'private://synthetic-reference', verifiedCapabilities: [], privateMetadata: 'must not escape' };
const summary = { id: connection.id, provider: connection.provider, label: connection.label, enabled: false, version: 0 };

function fixture(overrides = {}) {
  const calls = [];
  let membership = member;
  let access = entitlement;
  let time = 1000;
  let currentPrincipal = { ...principal };
  const store = {
    async get(collection, key) {
      calls.push([collection, key]);
      if (collection === 'integration-memberships-v1' && key === membershipKey(organizationId, tid, subject)) return membership;
      if (collection === 'integration-entitlements-v1' && key === `${organizationId}:academy.integrations`) return access;
      return null;
    },
    async list(collection, prefix) { calls.push([collection, prefix]); return [connection]; },
    async put() { assert.fail('read composition must never write'); },
    async putIfMatch() { assert.fail('read composition must never write'); },
    ...overrides.store
  };
  const reader = createTenantConnectionReader({
    authenticate: overrides.authenticate ?? (async request => { calls.push(['authenticate', request]); return currentPrincipal; }),
    store, now: () => time
  });
  return { reader, calls, store, setMembership: value => { membership = value; }, setEntitlement: value => { access = value; },
    setTime: value => { time = value; }, setPrincipal: value => { currentPrincipal = value; } };
}

test('only list is exposed; tenant authority brackets a projected connection read', async () => {
  for (const role of ['Integration.Operator', 'Integration.Admin']) {
    const f = fixture();
    f.setMembership({ ...member, role });
    const request = { scope: { tenantId: 'forged', role: 'Portal.Admin', subscriptionActive: true } };
    assert.deepEqual(await f.reader.list(request, organizationId), { ok: true, connections: [summary] });
    assert.deepEqual(Object.keys(f.reader), ['list']);
    assert.ok(Object.isFrozen(f.reader));
    assert.deepEqual(f.calls, [['authenticate', request],
      ['integration-memberships-v1', membershipKey(organizationId, tid, subject)],
      ['integration-entitlements-v1', `${organizationId}:academy.integrations`],
      ['provider-connections-v1', `${organizationId}:`],
      ['integration-memberships-v1', membershipKey(organizationId, tid, subject)],
      ['integration-entitlements-v1', `${organizationId}:academy.integrations`]]);
  }
});

test('invalid tenant identifiers never authenticate or reach storage', async () => {
  const f = fixture();
  for (const value of ['', 'org:a', '../org-a', 'org-a\n', 'org-a\r', 'org-a\u2028', 'org-a\u2029', 'a'.repeat(101), null, {}]) {
    assert.deepEqual(await f.reader.list({}, value), denied);
  }
  assert.deepEqual(f.calls, []);
});

test('missing or invalid verified identity denies before storage', async () => {
  for (const value of [null, {}, { ...principal, tenantId: 'forged' }, { ...principal, subject: '' }]) {
    const f = fixture({ authenticate: async () => value });
    assert.deepEqual(await f.reader.list({ subject, tenantId: tid, roles: ['Portal.Admin'] }, organizationId), denied);
    assert.deepEqual(f.calls, []);
  }
  const f = fixture({ authenticate: async () => { throw Error('private bearer detail'); } });
  assert.deepEqual(await f.reader.list({}, organizationId), denied);
  assert.deepEqual(f.calls, []);
});

test('foreign organization, revoked membership and global roles cannot read connections', async () => {
  const f = fixture();
  assert.deepEqual(await f.reader.list({}, 'org-b'), denied);
  for (const patch of [{ status: 'Revoked' }, { role: 'Portal.Admin' }, { identityTenantId: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb' }, { subject: 'other' }]) {
    f.setMembership({ ...member, ...patch });
    assert.deepEqual(await f.reader.list({}, organizationId), denied);
  }
  assert.equal(f.calls.some(([collection]) => collection === 'provider-connections-v1'), false);
});

test('revocation, role removal or entitlement suspension during a pending read suppresses its result', async () => {
  for (const revoke of [f => f.setMembership({ ...member, status: 'Revoked' }), f => f.setMembership({ ...member, role: 'Learner' }),
    f => f.setEntitlement({ ...entitlement, status: 'Suspended' })]) {
    let reached;
    let release;
    const entered = new Promise(resolve => { reached = resolve; });
    const gate = new Promise(resolve => { release = resolve; });
    const f = fixture({ store: { async list() { reached(); await gate; return [connection]; } } });
    const pending = f.reader.list({}, organizationId);
    await entered;
    revoke(f);
    release();
    assert.deepEqual(await pending, denied);
  }
});

test('expiry is evaluated again after the connection read and invalid clocks deny', async () => {
  for (const at of [2000, NaN, Infinity, -1]) {
    const f = fixture({ store: { async list() { f.setTime(at); return [connection]; } } });
    assert.deepEqual(await f.reader.list({}, organizationId), denied);
  }
});

test('principal changes during a pending read cannot switch reauthorisation identity', async () => {
  const mutable = { ...principal };
  const f = fixture({ authenticate: async () => mutable, store: { async list() {
    mutable.tenantId = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
    mutable.subject = 'other';
    return [connection];
  } } });
  assert.deepEqual(await f.reader.list({}, organizationId), { ok: true, connections: [summary] });
  assert.equal(f.calls.filter(([collection, key]) => collection === 'integration-memberships-v1' && key === membershipKey(organizationId, tid, subject)).length, 2);
});

test('overlapping requests keep verified identities isolated', async () => {
  let release;
  let reached;
  const gate = new Promise(resolve => { release = resolve; });
  const entered = new Promise(resolve => { reached = resolve; });
  const f = fixture({ store: { async list() { reached(); await gate; return [connection]; } } });
  const first = f.reader.list({}, organizationId);
  await entered;
  f.setPrincipal({ ...principal, subject: 'unauthorised-user' });
  assert.deepEqual(await f.reader.list({}, organizationId), denied);
  release();
  assert.deepEqual(await first, { ok: true, connections: [summary] });
});

test('concurrent authorized organizations use independent partitions and response projections', async () => {
  const other = { tenantId: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', subject: 'other-user' };
  const otherMember = { ...member, organizationId: 'org-b', identityTenantId: other.tenantId, subject: other.subject };
  const otherEntitlement = { ...entitlement, organizationId: 'org-b' };
  const otherConnection = { ...connection, tenantId: 'org-b', id: 'connection-b', label: 'Other synthetic connection' };
  const records = new Map([
    ['integration-memberships-v1:' + membershipKey(organizationId, tid, subject), member],
    ['integration-memberships-v1:' + membershipKey('org-b', other.tenantId, other.subject), otherMember],
    ['integration-entitlements-v1:org-a:academy.integrations', entitlement],
    ['integration-entitlements-v1:org-b:academy.integrations', otherEntitlement]
  ]);
  let reached;
  let release;
  const entered = new Promise(resolve => { reached = resolve; });
  const gate = new Promise(resolve => { release = resolve; });
  const prefixes = [];
  const requests = new Map([[Object.freeze({ session: 'a' }), principal], [Object.freeze({ session: 'b' }), other]]);
  const [requestA, requestB] = requests.keys();
  const reader = createTenantConnectionReader({ authenticate: async request => requests.get(request), now: () => 1000, store: {
    async get(collection, key) { return records.get(collection + ':' + key) ?? null; },
    async list(collection, prefix) {
      assert.equal(collection, 'provider-connections-v1');
      prefixes.push(prefix);
      if (prefix === 'org-a:') { reached(); await gate; return [connection]; }
      if (prefix === 'org-b:') return [otherConnection];
      assert.fail('unexpected tenant partition');
    }
  } });
  const first = reader.list(requestA, organizationId);
  await entered;
  assert.deepEqual(await reader.list(requestB, 'org-b'), { ok: true, connections: [{ ...summary, id: 'connection-b', label: 'Other synthetic connection' }] });
  release();
  assert.deepEqual(await first, { ok: true, connections: [summary] });
  assert.deepEqual(prefixes, ['org-a:', 'org-b:']);
});

test('stored record mutation during final authority checks cannot change the projected response', async () => {
  const mutable = { ...connection };
  let reads = 0;
  const f = fixture({ store: {
    async list() { return [mutable]; },
    async get(collection) {
      reads++;
      if (reads > 2) { mutable.label = 'Changed after projection'; mutable.credentialReference = 'private://new'; }
      return collection === 'integration-memberships-v1' ? member : entitlement;
    }
  } });
  assert.deepEqual(await f.reader.list({}, organizationId), { ok: true, connections: [summary] });
});

test('authority is not cached between requests', async () => {
  const f = fixture();
  assert.equal((await f.reader.list({}, organizationId)).ok, true);
  f.setMembership({ ...member, status: 'Revoked' });
  assert.deepEqual(await f.reader.list({}, organizationId), denied);
  assert.equal(f.calls.filter(([collection]) => collection === 'provider-connections-v1').length, 1);
});

test('storage failures and mismatched connection records produce generic denial', async () => {
  for (const store of [
    { async get() { throw Error('private authority detail'); } },
    { async list() { throw Error('private storage detail'); } },
    { async list() { return [{ ...connection, tenantId: 'org-b' }]; } }
  ]) {
    const f = fixture({ store });
    assert.deepEqual(await f.reader.list({}, organizationId), denied);
  }
  let reads = 0;
  const f = fixture({ store: { async get(collection) {
    reads++;
    if (reads > 2) throw Error('private reauthorisation failure');
    return collection === 'integration-memberships-v1' ? member : entitlement;
  } } });
  assert.deepEqual(await f.reader.list({}, organizationId), denied);
});
