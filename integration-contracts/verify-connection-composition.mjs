import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createConnectionService } from './connection-config.mjs';
import { createConnectionStore } from './connection-store.mjs';
import { evaluateOperation, providers } from './provider-registry.mjs';

const admin = tenantId => ({ tenantId, role: 'Portal.Admin', subscriptionActive: true });
const input = { provider: 'moodle', label: 'Draft' };
const conflict = () => Object.assign(new Error('conflict'), { status: 409 });
function fixture() {
  const rows = new Map(), calls = [];
  const backend = {
    async list(c, prefix) {
      calls.push(['list', c, prefix]);
      return [...rows].filter(([k]) => k.startsWith(prefix)).map(([, r]) => structuredClone(r.value));
    },
    async get(c, k) {
      calls.push(['get', c, k]);
      return rows.has(k) ? structuredClone(rows.get(k).value) : null;
    },
    async put(c, k, value, opts) {
      calls.push(['put', c, k]);
      assert.equal(opts.ifAbsent, true);
      if (rows.has(k)) throw conflict();
      rows.set(k, { value: structuredClone(value), etag: '"v0"' });
    },
    async getWithEtag(c, k) {
      calls.push(['getWithEtag', c, k]);
      return rows.has(k) ? structuredClone(rows.get(k)) : null;
    },
    async putIfMatch(c, k, value, etag) {
      calls.push(['putIfMatch', c, k]);
      if (rows.get(k)?.etag !== etag) throw conflict();
      rows.set(k, { value: structuredClone(value), etag: `"v${value.version}"` });
    }
  };
  return { rows, calls, backend, service: createConnectionService(createConnectionStore(backend)) };
}

test('all provider drafts persist through the adapter and cannot dispatch', async () => {
  const { service, rows } = fixture();
  for (const provider of providers) {
    const result = await service.create(admin('org-a'), { provider, label: 'Draft' });
    assert.equal(result.ok, true);
    const record = rows.get(`org-a:${result.connection.id}`).value;
    assert.deepEqual(record.verifiedCapabilities, []);
    assert.equal(evaluateOperation({ ...admin('org-a'), connection: record, capability: 'schedule' }), 'denied');
  }
  assert.equal((await service.list(admin('org-a'))).connections.length, providers.length);
  assert.deepEqual((await service.list(admin('org-b'))).connections, []);
});

test('invalid partition identifiers and invalid targets are rejected without storage access', async () => {
  const { service, calls } = fixture();
  for (const bad of ['org:a', 'org.a', 'org/a', 'x'.repeat(101)]) {
    assert.equal((await service.list(admin(bad))).reason, 'denied');
    assert.equal((await service.create(admin(bad), input)).reason, 'denied');
    assert.equal((await service.disable(admin(bad), { id: 'conn-1', expectedVersion: 0 })).reason, 'denied');
    assert.equal((await service.disable(admin('org-a'), { id: bad, expectedVersion: 0 })).reason, 'invalid_input');
  }
  assert.equal(calls.length, 0);
});

test('tenant and role boundaries, redaction and atomic disabling survive composition', async () => {
  const { service, rows, calls } = fixture();
  const record = { tenantId: 'org-a', id: 'conn-1', provider: 'moodle', label: 'Existing', enabled: true, verifiedCapabilities: ['schedule'], credentialRef: 'synthetic-reference', version: 4 };
  rows.set('org-a:conn-1', { value: record, etag: '"v4"' });
  const request = { id: 'conn-1', expectedVersion: 4 };
  assert.equal((await service.disable(admin('org-b'), request)).reason, 'not_found_or_conflict');
  const operator = { ...admin('org-a'), role: 'Integration.Operator' };
  assert.equal((await service.disable(operator, request)).reason, 'denied');
  assert.equal((await service.disable({ ...admin('org-a'), subscriptionActive: false }, request)).reason, 'denied');
  assert.deepEqual(Object.keys((await service.list(operator)).connections[0]).sort(), ['enabled', 'id', 'label', 'provider', 'version']);
  const results = await Promise.all([service.disable(admin('org-a'), request), service.disable(admin('org-a'), request)]);
  assert.equal(results.filter(r => r.ok).length, 1);
  assert.equal(results.filter(r => r.reason === 'not_found_or_conflict').length, 1);
  const saved = rows.get('org-a:conn-1').value;
  assert.deepEqual(saved, { ...record, enabled: false, verifiedCapabilities: [], version: 5 });
  assert.equal(evaluateOperation({ ...admin('org-a'), connection: saved, capability: 'schedule' }), 'denied');
  assert.ok(calls.some(c => c[0] === 'putIfMatch'));
});

test('disable does not retarget to another tenant or connection after awaiting storage', async () => {
  const { service, rows, backend } = fixture();
  const a = await service.create(admin('org-a'), input);
  const b = await service.create(admin('org-b'), input);
  const scope = admin('org-a');
  const request = { id: a.connection.id, expectedVersion: 0 };
  const get = backend.get;
  backend.get = async (...args) => {
    const result = await get(...args);
    scope.tenantId = 'org-b';
    request.id = b.connection.id;
    request.expectedVersion = 99;
    return result;
  };
  assert.equal((await service.disable(scope, request)).ok, true);
  assert.equal(rows.get(`org-a:${a.connection.id}`).value.version, 1);
  assert.equal(rows.get(`org-b:${b.connection.id}`).value.version, 0);
});

test('list validates the initially authorised tenant even if scope later mutates', async () => {
  const { service, backend } = fixture();
  await service.create(admin('org-a'), input);
  const scope = admin('org-a');
  const list = backend.list;
  backend.list = async (...args) => { const result = await list(...args); scope.tenantId = 'org-b'; return result; };
  const result = await service.list(scope);
  assert.equal(result.ok, true);
  assert.equal(result.connections.length, 1);
});

test('outage rejects with sanitised storage error and never pretends a write succeeded', async () => {
  const { service, backend, rows } = fixture();
  backend.put = async () => { throw new Error('private backend diagnostic'); };
  await assert.rejects(service.create(admin('org-a'), input), { message: 'Integration storage unavailable.' });
  assert.equal(rows.size, 0);
});
