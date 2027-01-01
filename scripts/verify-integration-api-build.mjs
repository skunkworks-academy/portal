import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cp, mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// Exercise the emitted package, never the source modules. Azure deployment
// copies api-dist, so a successful source import cannot prove runtime readiness.
const build = fileURLToPath(new URL('../api-dist/', import.meta.url));
const runtimeFiles = [
  'connection-config.mjs',
  'connection-store.mjs',
  'provider-registry.mjs',
  'tenant-authority.mjs',
  'tenant-connection-reader.mjs',
  'tenant-scope.mjs'
];
const entrypoint = await readFile(join(build, 'api/entrypoint.js'), 'utf8');
assert.match(entrypoint, /import\s+["']\.\/integrationConnectionsFunctions\.js["']/,
  'The built API entrypoint must load the integration connection route.');
const route = await readFile(join(build, 'api/integrationConnectionsFunctions.js'), 'utf8');
assert.ok(route.includes('organizations/{organizationId}/integrations/connections'),
  'The built API must contain the expected connection-list route.');
assert.ok(route.includes('../integration-contracts/tenant-connection-reader.mjs'),
  'The built route must use the packaged tenant-authorised reader.');

const files = await readdir(join(build, 'integration-contracts'), { withFileTypes: true });
assert.deepEqual(files.map(file => file.name).sort(), runtimeFiles,
  'Package only the six runtime integration modules, without contract tests or unrelated prototypes.');
assert.ok(files.every(file => file.isFile()), 'Packaged integration modules must be regular files.');

const isolated = await mkdtemp(join(tmpdir(), 'portal-integration-build-'));
try {
  // Importing outside the repository prevents a missing emitted dependency
  // from being satisfied accidentally by a source-checkout-relative import.
  await cp(join(build, 'integration-contracts'), join(isolated, 'integration-contracts'), { recursive: true });
  const { createTenantConnectionReader } = await import(pathToFileURL(
    join(isolated, 'integration-contracts/tenant-connection-reader.mjs')
  ).href);

  const organizationId = 'synthetic-organisation';
  const tenantId = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  const subject = `${tenantId}:synthetic-subject`;
  const membershipKey = `${organizationId}:${createHash('sha256')
    .update(JSON.stringify([tenantId, subject])).digest('hex')}`;
  const membership = {
    organizationId, identityTenantId: tenantId, subject,
    status: 'Active', role: 'Integration.Operator'
  };
  const records = new Map([
    [`integration-memberships-v1/${membershipKey}`, membership],
    [`integration-entitlements-v1/${organizationId}:academy.integrations`, {
      organizationId, entitlement: 'academy.integrations', status: 'Active', validUntil: 2000
    }]
  ]);
  const reads = [];
  const reader = createTenantConnectionReader({
    authenticate: async () => ({ tenantId, subject }),
    now: () => 1000,
    store: {
      async get(collection, key) {
        reads.push([collection, key]);
        return records.get(`${collection}/${key}`) ?? null;
      },
      async list(collection, prefix) {
        reads.push([collection, prefix]);
        assert.equal(collection, 'provider-connections-v1');
        assert.equal(prefix, `${organizationId}:`);
        return [{
          tenantId: organizationId, id: 'synthetic-connection', provider: 'moodle',
          label: 'Synthetic connection', enabled: false, version: 0,
          credentialReference: 'synthetic-private-reference', verifiedCapabilities: ['catalog'],
          privateMetadata: 'synthetic-private-metadata'
        }];
      }
    }
  });

  assert.deepEqual(Object.keys(reader), ['list'], 'The packaged adapter must remain read-only.');
  assert.deepEqual(await reader.list({}, organizationId), {
    ok: true,
    connections: [{ id: 'synthetic-connection', provider: 'moodle', label: 'Synthetic connection', enabled: false, version: 0 }]
  }, 'The emitted dependency graph must execute authorised reads and redact private fields.');
  assert.deepEqual(reads, [
    ['integration-memberships-v1', membershipKey],
    ['integration-entitlements-v1', `${organizationId}:academy.integrations`],
    ['provider-connections-v1', `${organizationId}:`],
    ['integration-memberships-v1', membershipKey],
    ['integration-entitlements-v1', `${organizationId}:academy.integrations`]
  ], 'The packaged reader must check authority before and after the connection read.');

  reads.length = 0;
  assert.deepEqual(await reader.list({}, 'foreign-organisation'), { ok: false, reason: 'denied' },
    'A foreign organisation must not receive the synthetic connection.');
  assert.equal(reads.some(([collection]) => collection === 'provider-connections-v1'), false);

  records.set(`integration-memberships-v1/${membershipKey}`, { ...membership, status: 'Revoked' });
  reads.length = 0;
  assert.deepEqual(await reader.list({}, organizationId), { ok: false, reason: 'denied' },
    'A revoked membership must not receive the synthetic connection.');
  assert.equal(reads.some(([collection]) => collection === 'provider-connections-v1'), false);
  console.log('Integration API artifact verified: six isolated runtime modules; authorised, foreign-organisation and revoked-membership reads passed.');
} finally {
  await rm(isolated, { recursive: true, force: true });
}
