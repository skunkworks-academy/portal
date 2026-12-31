import {test} from 'node:test';
import assert from 'node:assert/strict';
import {evaluateOperation} from './provider-registry.mjs';

const connection={tenantId:'a',enabled:true,provider:'moodle',verifiedCapabilities:['catalog']};
const base={tenantId:'a',role:'Portal.Admin',subscriptionActive:true,connection,capability:'catalog'};
test('verified catalogue is eligible for dispatch, not proof of fulfilment',()=>assert.equal(evaluateOperation(base),'eligible_for_dispatch'));
test('unverified scheduling requires manual review',()=>assert.equal(evaluateOperation({...base,capability:'schedule'}),'manual_required'));
test('cross tenant and disabled connections fail closed',()=>{
  assert.equal(evaluateOperation({...base,tenantId:'b'}),'denied');
  assert.equal(evaluateOperation({...base,connection:{...connection,enabled:false}}),'denied');
});
test('suspended subscriptions and learners are denied',()=>{
  assert.equal(evaluateOperation({...base,subscriptionActive:false}),'denied');
  assert.equal(evaluateOperation({...base,role:'Portal.Student'}),'denied');
});
test('unknown capabilities and providers are denied',()=>{
  assert.equal(evaluateOperation({...base,capability:'unsafe-admin'}),'denied');
  assert.equal(evaluateOperation({...base,connection:{...connection,provider:'unknown'}}),'denied');
});
test('malformed capability attestation cannot grant access',()=>{
  for(const value of ['catalogue',{catalog:true},null,['catalog','unknown']]) {
    assert.equal(evaluateOperation({...base,connection:{...connection,verifiedCapabilities:value}}),'denied');
  }
  assert.equal(evaluateOperation({...base,connection:{...connection,verifiedCapabilities:[]}}),'manual_required');
});
test('sparse and duplicate attestations cannot grant dispatch',()=>{
  for(const value of [['catalog',,], ['catalog','catalog'], Array(2)]) {
    assert.equal(evaluateOperation({...base,connection:{...connection,verifiedCapabilities:value}}),'denied');
  }
});
test('attestation methods and getters cannot manufacture eligibility',()=>{
  const forged=Object.assign(['schedule'],{includes:()=>true});
  const accessor=['catalog'];
  Object.defineProperty(accessor,'0',{get:()=>{throw Error('must not invoke');}});
  for(const value of [forged,accessor]) {
    assert.equal(evaluateOperation({...base,connection:{...connection,verifiedCapabilities:value}}),'denied');
  }
});
test('noncanonical tenant identifiers deny even if connection matches',()=>{
  for(const tenantId of [1,'a:b','../a','a\n','x'.repeat(101)]) {
    assert.equal(evaluateOperation({...base,tenantId,connection:{...connection,tenantId}}),'denied');
  }
});
test('valid multiple capabilities and absent attestations retain existing semantics',()=>{
  assert.equal(evaluateOperation({...base,connection:{...connection,verifiedCapabilities:['schedule','catalog']}}),'eligible_for_dispatch');
  assert.equal(evaluateOperation({...base,connection:{...connection,verifiedCapabilities:undefined}}),'manual_required');
});
