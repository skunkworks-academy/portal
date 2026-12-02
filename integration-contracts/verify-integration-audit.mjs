import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createIntegrationAuditWriter } from './integration-audit.mjs';

function registerTests(test, assert, createIntegrationAuditWriter) {
  const scope = () => ({tenantId:'org-a',role:'Portal.Admin',subscriptionActive:true});
  const event = () => ({eventId:'11111111-1111-4111-8111-111111111111',actorRef:'a'.repeat(64),connectionId:'22222222-2222-4222-8222-222222222222',kind:'connection.draft_created',version:0,occurredAt:1796190000000});
  function fixture() {
    const records = new Map();
    const calls = [];
    const store = {
      async put(collection,key,record,options) {
        calls.push(['put',collection,key,options.ifAbsent]);
        if (records.has(key)) throw {status:409};
        records.set(key, {...record});
      },
      async get(collection,key) { calls.push(['get',collection,key]); return records.get(key) ?? null; }
    };
    return {records,calls,store,writer:createIntegrationAuditWriter(store)};
  }
  test('append uses exact tenant partition and insert-only storage', async () => {
    const f=fixture(), e=event();
    assert.equal(await f.writer.append(scope(),e),'appended');
    assert.deepEqual(f.calls,[['put','integration-audit-v1','org-a:'+e.eventId,true]]);
    assert.deepEqual(f.records.get('org-a:'+e.eventId),{tenantId:'org-a',...e});
    assert.deepEqual(Object.keys(f.writer),['append']);
  });
  test('operator, inactive scope and invalid partition denied before I/O', async () => {
    const f=fixture();
    for (const s of [{...scope(),role:'Integration.Operator'},{...scope(),subscriptionActive:false},{...scope(),tenantId:'org:b'},{...scope(),tenantId:'org-a\n'},{...scope(),tenantId:'org-a\u2028'},null]) {
      await assert.rejects(f.writer.append(s,event()),/Invalid integration audit event/);
    }
    assert.equal(f.calls.length,0);
  });
  test('invalid shapes, free-text payloads and invalid versions fail before I/O', async () => {
    const f=fixture();
    for (const e of [{...event(),token:'synthetic-secret'},{...event(),tenantId:'org-b'},{...event(),actorRef:'name@example.test'},{...event(),actorRef:'a'.repeat(63)+'\n'},{...event(),version:1},{...event(),kind:'connection.disabled'},{...event(),occurredAt:NaN},{...event(),eventId:'bad'},{...event(),connectionId:'bad'},Object.create(event()),Object.defineProperty(event(),'actorRef',{get(){return 'a'.repeat(64)}})]) {
      await assert.rejects(f.writer.append(scope(),e),/Invalid integration audit event/);
    }
    assert.equal(f.calls.length,0);
  });
  test('identical replay succeeds without overwrite; changed replay fails', async () => {
    const f=fixture(), e=event();
    await f.writer.append(scope(),e);
    assert.equal(await f.writer.append(scope(),e),'already_appended');
    await assert.rejects(f.writer.append(scope(),{...e,actorRef:'b'.repeat(64)}),/Integration audit unavailable/);
    assert.deepEqual(f.records.get('org-a:'+e.eventId),{tenantId:'org-a',...e});
  });
  test('same event identifier is isolated across tenants; corrupt read is rejected', async () => {
    const f=fixture(), e=event();
    await f.writer.append(scope(),e);
    await f.writer.append({...scope(),tenantId:'org-b'},e);
    assert.equal(f.records.size,2);
    f.records.set('org-a:'+e.eventId,{tenantId:'org-b',...e});
    await assert.rejects(f.writer.append(scope(),e),/Integration audit unavailable/);
  });
  test('snapshot cannot be retargeted during asynchronous persistence', async () => {
    const f=fixture(), e=event(), s=scope();
    let release;
    const gate=new Promise(resolve=>{release=resolve;});
    const original=f.store.put;
    f.store.put=async (...args)=>{await gate;return original(...args);};
    const pending=f.writer.append(s,e);
    e.actorRef='b'.repeat(64); e.version=5; s.tenantId='org-b';
    release();
    assert.equal(await pending,'appended');
    assert.deepEqual(f.records.get('org-a:'+event().eventId),{tenantId:'org-a',...event()});
  });
  test('lost acknowledgement can be retried with the identical event', async () => {
    const f=fixture(), original=f.store.put;
    let first=true;
    f.store.put=async (...args)=>{await original(...args);if(first){first=false;throw Error('synthetic private diagnostic');}};
    await assert.rejects(f.writer.append(scope(),event()),/^Error: Integration audit unavailable\.$/);
    assert.equal(await f.writer.append(scope(),event()),'already_appended');
  });
  test('storage failure and conflict without matching record are sanitised', async () => {
    const f=fixture();
    f.store.put=async ()=>{throw Error('synthetic private diagnostic');};
    await assert.rejects(f.writer.append(scope(),event()),/^Error: Integration audit unavailable\.$/);
    f.store.put=async ()=>{throw {status:409};};
    await assert.rejects(f.writer.append(scope(),event()),/^Error: Integration audit unavailable\.$/);
    f.store.get=async ()=>{throw Error('synthetic private diagnostic');};
    await assert.rejects(f.writer.append(scope(),event()),/^Error: Integration audit unavailable\.$/);
  });
  test('disabled event records only a positive version', async () => {
    const f=fixture();
    assert.equal(await f.writer.append(scope(),{...event(),kind:'connection.disabled',version:2}),'appended');
  });
}
registerTests(test, assert, createIntegrationAuditWriter);
