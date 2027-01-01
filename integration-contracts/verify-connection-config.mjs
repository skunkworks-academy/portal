import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createConnectionService} from './connection-config.mjs';
import {providers} from './provider-registry.mjs';
const admin={tenantId:'a',role:'Portal.Admin',subscriptionActive:true};
const other={...admin,tenantId:'b'};
function fixture(){
  const data=new Map();
  const key=(t,i)=>JSON.stringify([t,i]);
  const store={
    async list(t){return [...data.values()].filter(r=>r.tenantId===t).map(r=>structuredClone(r));},
    async get(t,i){const r=data.get(key(t,i));return r&&structuredClone(r);},
    async createIfAbsent(t,r){const k=key(t,r.id);if(t!==r.tenantId||data.has(k))return false;data.set(k,structuredClone(r));return true;},
    async replaceIfVersion(t,i,v,r){const k=key(t,i);if(t!==r.tenantId||i!==r.id||data.get(k)?.version!==v)return false;data.set(k,structuredClone(r));return true;}
  };
  return {store,service:createConnectionService(store)};
}
test('all registered providers start disabled, scoped and unverified',async()=>{
  const {service,store}=fixture();
  for(const provider of providers){const r=await service.create(admin,{provider,label:' Test '});assert.equal(r.ok,true);assert.equal(r.connection.enabled,false);assert.equal(r.connection.label,'Test');const saved=await store.get('a',r.connection.id);assert.deepEqual(saved.verifiedCapabilities,[]);assert.equal(saved.tenantId,'a');assert.equal(saved.version,0);}
  assert.equal((await service.list(admin)).connections.length,providers.length);
  assert.deepEqual((await service.list(other)).connections,[]);
});
test('untrusted fields and unknown providers rejected',async()=>{
  const {service}=fixture(); const base={provider:'moodle',label:'Test'};
  for(const extra of [{tenantId:'b'},{enabled:true},{verifiedCapabilities:['schedule']},{id:'x'},{secret:'x'},{credentialRef:'x'},{endpoint:'https://example.test'}]) assert.equal((await service.create(admin,{...base,...extra})).reason,'invalid_input');
  for(const bad of [null,[],{...base,provider:'unknown'},{...base,label:'\nTest'},{...base,label:' '},{...base,label:'x'.repeat(101)}]) assert.equal((await service.create(admin,bad)).reason,'invalid_input');
  assert.deepEqual((await service.list(admin)).connections,[]);
});
test('inactive, missing and learner scopes deny all operations',async()=>{
  const {service}=fixture();
  for(const scope of [null,{}, {...admin,subscriptionActive:false},{...admin,subscriptionActive:'true'},{...admin,role:'Portal.Student'},{...admin,tenantId:''}]){
    assert.equal((await service.list(scope)).reason,'denied');assert.equal((await service.create(scope,{provider:'moodle',label:'Test'})).reason,'denied');assert.equal((await service.disable(scope,{id:'x',expectedVersion:0})).reason,'denied');
  }
});
test('operator can list but cannot configure or disable',async()=>{
  const {service}=fixture(); const op={...admin,role:'Integration.Operator'};const {connection}=await service.create(admin,{provider:'moodle',label:'Test'});
  assert.equal((await service.list(op)).connections.length,1);
  assert.equal((await service.create(op,{provider:'moodle',label:'Test'})).reason,'denied');assert.equal((await service.disable(op,{id:connection.id,expectedVersion:0})).reason,'denied');
});
test('cross-tenant disable is not found and does not change the record',async()=>{
  const {service,store}=fixture();const {connection}=await service.create(admin,{provider:'moodle',label:'Test'});
  assert.equal((await service.disable(other,{id:connection.id,expectedVersion:0})).reason,'not_found_or_conflict');assert.equal((await store.get('a',connection.id)).version,0);
});
test('disable invalidates attestations, preserves server-only references and redacts output',async()=>{
  const {service,store}=fixture();const record={tenantId:'a',id:'c1',provider:'moodle',label:'Test',enabled:true,verifiedCapabilities:['schedule'],credentialRef:'synthetic-secret-reference',version:4};await store.createIfAbsent('a',record);
  const listed=(await service.list(admin)).connections[0];assert.deepEqual(Object.keys(listed).sort(),['enabled','id','label','provider','version']);
  const result=await service.disable(admin,{id:'c1',expectedVersion:4});assert.deepEqual(result.connection,{id:'c1',provider:'moodle',label:'Test',enabled:false,version:5});
  const saved=await store.get('a','c1');assert.deepEqual(saved.verifiedCapabilities,[]);assert.equal(saved.credentialRef,record.credentialRef);
});
test('concurrent stale updates cannot both succeed',async()=>{
  const {service}=fixture();const {connection}=await service.create(admin,{provider:'moodle',label:'Test'});const input={id:connection.id,expectedVersion:0};
  const results=await Promise.all([service.disable(admin,input),service.disable(admin,input)]);assert.equal(results.filter(x=>x.ok).length,1);assert.equal(results.filter(x=>x.reason==='not_found_or_conflict').length,1);
});
test('unexpected cross-tenant store results fail closed',async()=>{
  const foreign={tenantId:'b',id:'c1',provider:'moodle',label:'Test',enabled:true,version:0};const service=createConnectionService({list:async()=>[foreign],get:async()=>foreign,replaceIfVersion:async()=>{throw Error('must not write');}});
  assert.equal((await service.list(admin)).reason,'denied');assert.equal((await service.disable(admin,{id:'c1',expectedVersion:0})).reason,'not_found_or_conflict');
});
