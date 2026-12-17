import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createConnectionStore } from './connection-store.mjs';
const initial = { tenantId:'org-a', id:'conn-1', version:0, enabled:false, verifiedCapabilities:[] };
const next = { ...initial, version:1 };
const collection = 'provider-connections-v1';
const key = 'org-a:conn-1';
function fixture() {
  const calls = [], rows = new Map();
  const conflict = () => Object.assign(new Error('conflict'), {status:409});
  const backend = {
    async list(c,p) { calls.push(['list',c,p]); return [...rows].filter(([k])=>k.startsWith(p)).map(([,r])=>structuredClone(r.value)); },
    async get(c,k) { calls.push(['get',c,k]); return rows.has(k) ? structuredClone(rows.get(k).value) : null; },
    async put(c,k,value,opts) { calls.push(['put',c,k,opts]); if(rows.has(k)) throw conflict(); rows.set(k,{value:structuredClone(value),etag:'"v0"'}); },
    async getWithEtag(c,k) { calls.push(['getWithEtag',c,k]); return rows.has(k) ? structuredClone(rows.get(k)) : null; },
    async putIfMatch(c,k,value,etag) { calls.push(['putIfMatch',c,k,etag]); if(rows.get(k)?.etag!==etag) throw conflict(); rows.set(k,{value:structuredClone(value),etag:`"v${value.version}"`}); }
  };
  return { calls, rows, backend, store:createConnectionStore(backend) };
}
test('tenant-scoped keys, create-only writes and independent partitions',async()=>{
  const {store,calls}=fixture();
  assert.equal(await store.createIfAbsent('org-a',initial),true);
  assert.deepEqual(calls[0],['put',collection,key,{ifAbsent:true}]);
  assert.equal(await store.createIfAbsent('org-a',initial),false);
  assert.deepEqual(await store.list('org-b'),[]);
  assert.equal(await store.get('org-b','conn-1'),null);
  assert.equal(await store.createIfAbsent('org-b',{...initial,tenantId:'org-b'}),true);
  assert.deepEqual(await store.list('org-a'),[initial]);
  assert.deepEqual(await store.get('org-a','conn-1'),initial);
  assert.ok(calls.some(c=>JSON.stringify(c)===JSON.stringify(['list',collection,'org-a:'])));
});
test('delimiter injection and mismatched record ownership are rejected before storage',async()=>{
  const {store,calls}=fixture();
  for(const bad of ['org-a:other','org-a/other','',null]) await assert.rejects(store.list(bad),/Invalid integration storage identifier/);
  await assert.rejects(store.get('org-a','conn:other'),/Invalid integration storage identifier/);
  await assert.rejects(store.createIfAbsent('org-b',initial),/Integration storage unavailable/);
  await assert.rejects(store.replaceIfVersion('org-a','conn-2',0,next),/Integration storage unavailable/);
  assert.equal(calls.length,0);
});
test('create cannot insert an enabled, attested or noninitial record',async()=>{
  const {store,calls}=fixture();
  for(const patch of [{enabled:true},{verifiedCapabilities:['schedule']},{version:1}]) await assert.rejects(store.createIfAbsent('org-a',{...initial,...patch}),/Integration storage unavailable/);
  assert.equal(calls.length,0);
});
test('conditional update uses the retrieved ETag and rejects stale versions',async()=>{
  const {store,calls}=fixture();
  assert.equal(await store.replaceIfVersion('org-a','conn-1',0,next),false);
  await store.createIfAbsent('org-a',initial);
  assert.equal(await store.replaceIfVersion('org-a','conn-1',0,next),true);
  assert.ok(calls.some(c=>JSON.stringify(c)===JSON.stringify(['putIfMatch',collection,key,'"v0"'])));
  assert.equal(await store.replaceIfVersion('org-a','conn-1',0,next),false);
  assert.deepEqual(await store.get('org-a','conn-1'),next);
});
test('two concurrent replacements cannot both succeed',async()=>{
  const {store}=fixture(); await store.createIfAbsent('org-a',initial);
  const results=await Promise.all([store.replaceIfVersion('org-a','conn-1',0,next),store.replaceIfVersion('org-a','conn-1',0,next)]);
  assert.equal(results.filter(Boolean).length,1);
});
test('corrupted scope, duplicates and malformed ETags fail closed',async()=>{
  const foreign={...initial,tenantId:'org-b'};
  const store=createConnectionStore({list:async()=>[foreign],get:async()=>foreign,getWithEtag:async()=>({value:initial,etag:'*'}),putIfMatch:async()=>assert.fail('must not write')});
  await assert.rejects(store.list('org-a'),/Integration storage unavailable/);
  await assert.rejects(store.get('org-a','conn-1'),/Integration storage unavailable/);
  await assert.rejects(store.replaceIfVersion('org-a','conn-1',0,next),/Integration storage unavailable/);
  await assert.rejects(createConnectionStore({list:async()=>[initial,initial]}).list('org-a'),/Integration storage unavailable/);
});
test('outage is not a conflict, and backend diagnostics are not exposed',async()=>{
  const fail=async()=>{throw Object.assign(new Error('private diagnostic'),{status:503});};
  const store=createConnectionStore({get:fail,list:fail,put:fail,getWithEtag:fail});
  for(const operation of [()=>store.get('org-a','conn-1'),()=>store.list('org-a'),()=>store.createIfAbsent('org-a',initial),()=>store.replaceIfVersion('org-a','conn-1',0,next)]) await assert.rejects(operation(),{message:'Integration storage unavailable.'});
});
test('replacement cannot activate, attest or mutate connection metadata',async()=>{
  const {store,calls}=fixture();
  const draft={...initial,provider:'moodle',label:'Draft'};
  await store.createIfAbsent('org-a',draft);
  const replacement={...draft,version:1};
  for(const patch of [{enabled:true},{verifiedCapabilities:['schedule']},{provider:'canvas'},{label:'Other'},{credentialRef:'synthetic-reference'},{endpoint:'https://example.invalid'}]) {
    await assert.rejects(store.replaceIfVersion('org-a','conn-1',0,{...replacement,...patch}),/Integration storage unavailable/);
  }
  assert.equal(calls.filter(c=>c[0]==='putIfMatch').length,0);
  assert.deepEqual(await store.get('org-a','conn-1'),draft);
});
test('disable clears prior attestations but preserves existing metadata',async()=>{
  const {store,rows}=fixture();
  const active={...initial,provider:'moodle',label:'Existing',enabled:true,verifiedCapabilities:['schedule'],credentialRef:'synthetic-reference',version:3};
  rows.set(key,{value:active,etag:'"v3"'});
  const disabled={...active,enabled:false,verifiedCapabilities:[],version:4};
  assert.equal(await store.replaceIfVersion('org-a','conn-1',3,disabled),true);
  assert.deepEqual(await store.get('org-a','conn-1'),disabled);
});
test('create persists the validated snapshot despite caller mutation during asynchronous write',async()=>{
  const record={tenantId:'org-a',id:'conn-1',version:0,enabled:false,verifiedCapabilities:[],label:'Draft'};
  const expected=structuredClone(record);
  let release, entered, persisted;
  const gate=new Promise(resolve=>{release=resolve;});
  const started=new Promise(resolve=>{entered=resolve;});
  const store=createConnectionStore({put:async(c,k,value,opts)=>{entered();await gate;persisted={c,k,value:structuredClone(value),opts};}});
  const pending=store.createIfAbsent('org-a',record);
  await started;
  record.tenantId='org-b';record.id='other';record.enabled=true;record.version=9;record.verifiedCapabilities.push('schedule');record.label='Changed';
  release();
  assert.equal(await pending,true);
  assert.deepEqual(persisted,{c:'provider-connections-v1',k:'org-a:conn-1',value:expected,opts:{ifAbsent:true}});
});
test('uncloneable create input fails closed without leaking clone diagnostics',async()=>{
  let writes=0;
  const store=createConnectionStore({put:async()=>{writes++;}});
  await assert.rejects(store.createIfAbsent('org-a',{tenantId:'org-a',id:'conn-1',version:0,enabled:false,verifiedCapabilities:[],invalid:()=>{}}),{message:'Integration storage unavailable.'});
  assert.equal(writes,0);
});
