import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createAuditedConnectionMutator } from './connection-audit-batch.mjs';
import { membershipKey } from './tenant-authority.mjs';
import { providers } from './provider-registry.mjs';

function registerTests(test, assert, createAuditedConnectionMutator, membershipKey, createHash, providers) {
  const org = 'org-a', tid = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', subject = 'synthetic-user';
  const connId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  const principal = {tenantId: tid, subject, roles: ['Portal.Admin'], email: 'synthetic@example.invalid'};
  const membership = {organizationId: org, identityTenantId: tid, subject, status: 'Active', role: 'Integration.Admin'};
  const entitlement = {organizationId: org, entitlement: 'academy.integrations', status: 'Active', validUntil: 2000};
  const record = {tenantId: org, id: connId, provider: 'moodle', label: 'Existing', enabled: true, verifiedCapabilities: ['schedule'], credentialRef: 'synthetic-reference', version: 4};
  const connKey = `provider-connections-v1:${org}:${connId}`;
  const denied = {ok: false, reason: 'denied'};
  const invalid = {ok: false, reason: 'invalid_input'};
  function fixture() {
    const rows = new Map([[connKey,{value: {...record}, etag: '"v4"'}]]);
    const calls = [], batches = [];
    let member = {...membership}, access = {...entitlement}, at = 1000;
    let auth = {...principal};
    const backend = {
      async get(collection, key) {
        calls.push(['get',collection,key]);
        if (collection === 'integration-memberships-v1' && key === membershipKey(org,tid,subject)) return member;
        if (collection === 'integration-entitlements-v1' && key === `${org}:academy.integrations`) return access;
        return rows.get(`${collection}:${key}`)?.value ?? null;
      },
      async getWithEtag(collection,key) {
        calls.push(['etag',collection,key]);
        return rows.get(`${collection}:${key}`) ?? null;
      },
      async put() {assert.fail('sequential put forbidden');},
      async putIfMatch() {assert.fail('sequential replace forbidden');}
    };
    async function applyBatch(partition, operations) {
      batches.push([partition,operations]);
      assert.equal(partition,org);
      assert.equal(operations.length,2);
      const copy = new Map(rows);
      const statuses = [];
      for (const op of operations) {
        const doc = op.resourceBody;
        assert.equal(doc.organizationId,partition);
        assert.equal(doc.value.tenantId,partition);
        assert.equal(doc.id.startsWith(`${doc.collection}:${partition}:`),true);
        if (op.operationType === 'Create') {
          if (copy.has(doc.id)) return operations.map(item=>({statusCode:item === op ? 409 : 424}));
          copy.set(doc.id,{value:doc.value,etag:'"v0"'});
          statuses.push({statusCode:201});
        } else if (op.operationType === 'Replace') {
          if (copy.get(op.id)?.etag !== op.ifMatch) return operations.map(item=>({statusCode:item === op ? 412 : 424}));
          copy.set(doc.id,{value:doc.value,etag:`"v${doc.value.version}"`});
          statuses.push({statusCode:200});
        } else assert.fail('unexpected operation');
      }
      for(const [id,row] of copy) rows.set(id,row);
      return statuses;
    }
    const f={rows,calls,batches,backend,applyBatch,execute:applyBatch,
      setMember:value=>{member=value;},setAccess:value=>{access=value;},setTime:value=>{at=value;},setPrincipal:value=>{auth=value;}};
    f.writer=createAuditedConnectionMutator({authenticate:async request=>{calls.push(['authenticate',request]);return auth;},store:backend,now:()=>at,executeBatch:(...args)=>f.execute(...args)});
    return f;
  }
  const create = (f, input={provider:'moodle',label:' Draft '})=>f.writer.createDraft({tenantId:'forged',role:'Portal.Admin'},org,input);
  const disable = (f, input={id:connId,expectedVersion:4})=>f.writer.disable({},org,input);
  test('draft and insert-only audit commit together for every registered provider', async()=>{
    for(const provider of providers) {
      const f=fixture(), result=await create(f,{provider,label:' Draft '});
      assert.equal(result.ok,true);
      const [partition,ops]=f.batches[0];
      assert.equal(partition,org);
      assert.deepEqual(ops.map(x=>x.operationType),['Create','Create']);
      assert.deepEqual(result.connection,{id:ops[0].resourceBody.value.id,provider,label:'Draft',enabled:false,version:0});
      assert.deepEqual(ops[0].resourceBody.value.verifiedCapabilities,[]);
      assert.deepEqual(ops[1].resourceBody.value,{tenantId:org,eventId:result.auditEventId,
        actorRef:createHash('sha256').update(membershipKey(org,tid,subject)).digest('hex'),
        connectionId:result.connection.id,kind:'connection.draft_created',version:0,occurredAt:1000});
      assert.equal(f.rows.size,3);
      assert.equal(f.calls.filter(c=>c[1]==='integration-memberships-v1').length,2);
    }
  });
  test('disable uses conditional replacement and audit insert in one transaction', async()=>{
    const f=fixture(), result=await disable(f);
    assert.equal(result.ok,true);
    const ops=f.batches[0][1];
    assert.equal(ops[0].operationType,'Replace');
    assert.equal(ops[0].id,connKey);
    assert.equal(ops[0].ifMatch,'"v4"');
    assert.equal(ops[1].operationType,'Create');
    assert.equal(ops[1].resourceBody.value.version,5);
    assert.equal(ops[1].resourceBody.value.kind,'connection.disabled');
    assert.deepEqual(f.rows.get(connKey).value,{...record,enabled:false,verifiedCapabilities:[],version:5});
    assert.deepEqual(Object.keys(result.connection).sort(),['enabled','id','label','provider','version']);
  });
  test('operator, foreign organisation, missing membership and expired entitlement deny writes', async()=>{
    for(const change of [f=>f.setMember({...membership,role:'Integration.Operator'}),f=>f.setMember(null),
      f=>f.setMember({...membership,organizationId:'org-b'}),f=>f.setAccess({...entitlement,validUntil:1000})]){
      const f=fixture();change(f);
      assert.deepEqual(await create(f),denied);
      assert.equal(f.batches.length,0);
    }
    const f=fixture();assert.deepEqual(await f.writer.createDraft({},'org-b',{provider:'moodle',label:'Draft'}),denied);
  });
  test('malformed tenant, input claims, accessor and legacy non-UUID target never write', async()=>{
    const f=fixture();
    assert.deepEqual(await f.writer.createDraft({},'org-a\n',{provider:'moodle',label:'Draft'}),denied);
    for(const input of [{provider:'moodle',label:'Draft',tenantId:'org-b'},{provider:'moodle',label:'Draft',enabled:true},
      Object.defineProperty({provider:'moodle'},'label',{get(){throw Error('getter called');}})]){
      assert.deepEqual(await create(f,input),invalid);
    }
    assert.deepEqual(await disable(f,{id:'legacy-connection',expectedVersion:4}),invalid);
    assert.equal(f.batches.length,0);
  });
  test('no atomic executor means no authentication or storage I/O',async()=>{
    const writer=createAuditedConnectionMutator({authenticate:async()=>assert.fail('authenticate'),store:{get:async()=>assert.fail('get')}});
    assert.deepEqual(await writer.createDraft({},org,{provider:'moodle',label:'Draft'}),denied);
  });
  test('role revocation during ETag read prevents mutation',async()=>{
    const f=fixture(), original=f.backend.getWithEtag;
    f.backend.getWithEtag=async(...args)=>{const value=await original(...args);f.setMember({...membership,role:'Integration.Operator'});return value;};
    assert.deepEqual(await disable(f),denied);
    assert.equal(f.batches.length,0);
    assert.equal(f.rows.get(connKey).value.version,4);
  });
  test('expiry during read prevents mutation',async()=>{
    const f=fixture(), original=f.backend.getWithEtag;
    f.backend.getWithEtag=async(...args)=>{const value=await original(...args);f.setTime(2000);return value;};
    assert.deepEqual(await disable(f),denied);
    assert.equal(f.batches.length,0);
  });
  test('input mutation during authentication cannot retarget operation',async()=>{
    const f=fixture(), input={id:connId,expectedVersion:4};
    const pending=disable(f,input);
    input.id='cccccccc-cccc-4ccc-8ccc-cccccccccccc';input.expectedVersion=99;
    const result=await pending;
    assert.equal(result.ok,true);
    assert.equal(f.batches[0][1][0].id,connKey);
  });
  test('two concurrent disables cannot both succeed',async()=>{
    const f=fixture();
    const results=await Promise.all([disable(f),disable(f)]);
    assert.equal(results.filter(x=>x.ok).length,1);
    assert.equal(results.filter(x=>x.reason==='not_found_or_conflict').length,1);
    assert.equal(f.rows.size,2);
    assert.equal(f.rows.get(connKey).value.version,5);
  });
  test('audit insert conflict rolls back the connection change',async()=>{
    const f=fixture();f.execute=async(partition,ops)=>{
      f.batches.push([partition,ops]);
      return [{statusCode:424},{statusCode:409}];
    };
    assert.deepEqual(await disable(f),{ok:false,reason:'not_found_or_conflict'});
    assert.equal(f.rows.get(connKey).value.version,4);
    assert.equal(f.rows.size,1);
  });
  test('stale expected version fails before a batch',async()=>{
    const f=fixture();assert.deepEqual(await disable(f,{id:connId,expectedVersion:3}),{ok:false,reason:'not_found_or_conflict'});
    assert.equal(f.batches.length,0);
  });
  test('foreign connection record is rejected without a batch',async()=>{
    const f=fixture();f.rows.set(connKey,{value:{...record,tenantId:'org-b'},etag:'"v4"'});
    assert.equal((await disable(f)).ok,false);assert.equal(f.batches.length,0);
  });
  test('lost acknowledgement is not retried or reported as success',async()=>{
    const f=fixture();f.execute=async(...args)=>{await f.applyBatch(...args);throw Error('synthetic private failure');};
    const result=await create(f);
    assert.equal(result.reason,'reconciliation_required');assert.equal(result.ok,false);
    assert.equal(f.batches.length,1);assert.equal(f.rows.size,3);
    assert.equal(f.rows.has(`integration-audit-v1:${org}:${result.auditEventId}`),true);
    assert.equal(JSON.stringify(result).includes('private failure'),false);
  });
  test('transport exceptions with conflict status still require reconciliation',async()=>{
    for(const status of [409,412]){
      const f=fixture();
      f.execute=async(...args)=>{await f.applyBatch(...args);throw Object.assign(Error('synthetic lost acknowledgement'),{status});};
      const result=await create(f);
      assert.equal(result.reason,'reconciliation_required');
      assert.equal(f.batches.length,1);
      assert.equal(f.rows.has(`integration-audit-v1:${org}:${result.auditEventId}`),true);
    }
  });
  test('partial, malformed and uncertain batch results never report success',async()=>{
    for(const response of [null,[],[{statusCode:201}],[{statusCode:201},{statusCode:424}],
      [{statusCode:'201'},{statusCode:201}],[{statusCode:429},{statusCode:424}]]){
      const f=fixture();f.execute=async()=>response;
      assert.equal((await create(f)).reason,'reconciliation_required');
    }
  });
  test('provider and invalid labels fail before the transaction',async()=>{
    const f=fixture();for(const input of [{provider:'unknown',label:'Draft'},{provider:'moodle',label:''},{provider:'moodle',label:'Bad\nLabel'}]) assert.deepEqual(await create(f,input),invalid);
    assert.equal(f.batches.length,0);
  });
}
registerTests(test, assert, createAuditedConnectionMutator, membershipKey, createHash, providers);
