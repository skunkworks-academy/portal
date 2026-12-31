import { test } from 'node:test';
import assert from 'node:assert/strict';
import { advanceSchedule, schedulingKey } from './scheduling-contract.mjs';

const request = Object.freeze({ id: 'r1', tenantId: 'a', connectionId: 'c1', status: 'draft', version: 0 });
const context = { tenantId: 'a', role: 'Portal.Admin', subscriptionActive: true, connection: { id: 'c1', tenantId: 'a', enabled: true, provider: 'moodle', verifiedCapabilities: ['schedule'] }, approvalVerified: true };
const step = (r, type, ctx = context, extra = {}) => advanceSchedule(r, ctx, { type, expectedVersion: r.version, ...extra });
const transition = (r, type, expected, ctx = context, extra = {}) => {
  const outcome = step(r, type, ctx, extra);
  assert.equal(outcome.accepted, true);
  assert.equal(outcome.request.status, expected);
  assert.equal(outcome.request.version, r.version + 1);
  return outcome.request;
};
const pending = () => transition(request, 'request_approval', 'approval_required');
const queued = () => transition(pending(), 'approve', 'queued');
const submitted = () => transition(queued(), 'begin_dispatch', 'submitted');

test('approval, dispatch and verified acknowledgement are distinct', () => {
  const sent = submitted();
  assert.equal(sent.idempotencyKey, schedulingKey('a', 'c1', 'r1'));
  assert.equal(step(sent, 'provider_confirmed', context, { externalRef: 'booking-1' }).accepted, false);
  const confirmed = transition(sent, 'provider_confirmed', 'confirmed', { ...context, providerObservationVerified: true }, { externalRef: 'booking-1' });
  assert.equal(confirmed.externalRef, 'booking-1');
  assert.equal(request.status, 'draft');
});
test('cross-tenant, wrong connection, stale version and malformed identity rejected', () => {
  for (const ctx of [{ ...context, tenantId: 'b' }, { ...context, connection: { ...context.connection, id: 'c2' } }])
    assert.equal(step(request, 'request_approval', ctx).accepted, false);
  assert.equal(step(request, 'request_approval', context, { expectedVersion: 99 }).accepted, false);
  assert.equal(step({ ...request, id: '' }, 'request_approval').accepted, false);
});
test('subscription, role, disabled connection and approval checks fail closed', () => {
  for (const ctx of [{ ...context, subscriptionActive: false }, { ...context, role: 'Portal.Student' }, { ...context, connection: { ...context.connection, enabled: false } }])
    assert.equal(step(request, 'request_approval', ctx).accepted, false);
  assert.equal(step(pending(), 'approve', { ...context, approvalVerified: false }).accepted, false);
  assert.equal(step(queued(), 'begin_dispatch', { ...context, approvalVerified: false }).accepted, false);
});
test('unverified capability routes to manual work, including revoked capability before dispatch', () => {
  const unverified = { ...context, connection: { ...context.connection, verifiedCapabilities: [] } };
  const manual = transition(pending(), 'approve', 'manual_required', unverified);
  transition(queued(), 'begin_dispatch', 'manual_required', unverified);
  assert.equal(step(manual, 'manual_fulfilled', unverified, { evidenceRef: 'record-1' }).accepted, false);
  transition(manual, 'manual_fulfilled', 'confirmed', { ...unverified, manualEvidenceVerified: true }, { evidenceRef: 'record-1' });
});
test('ambiguous provider result cannot be blindly retried or cancelled', () => {
  const uncertain = transition(submitted(), 'ambiguous_outcome', 'reconciliation_required');
  for (const action of ['begin_dispatch', 'approve', 'cancel_before_dispatch', 'provider_rejected']) assert.equal(step(uncertain, action).accepted, false);
  assert.equal(step(uncertain, 'provider_confirmed', { ...context, providerObservationVerified: true }).accepted, false);
  transition(uncertain, 'provider_confirmed', 'confirmed', { ...context, providerObservationVerified: true }, { externalRef: 'booking-2' });
  transition(uncertain, 'provider_rejected', 'failed', { ...context, providerObservationVerified: true });
});
test('cancellation after dispatch requires verified evidence', () => {
  transition(queued(), 'cancel_before_dispatch', 'cancelled');
  const sent = submitted();
  assert.equal(step(sent, 'cancel_before_dispatch').accepted, false);
  assert.equal(step(sent, 'cancellation_confirmed', { ...context, cancellationEvidenceVerified: true }).accepted, false);
  transition(sent, 'cancellation_confirmed', 'cancelled', { ...context, cancellationEvidenceVerified: true }, { evidenceRef: 'cancel-1' });
});
test('idempotency keys deterministic, scoped and unambiguous', () => {
  assert.match(schedulingKey('a', 'c1', 'r1'), /^[0-9a-f]{64}$/);
  assert.equal(schedulingKey('a', 'c1', 'r1'), schedulingKey('a', 'c1', 'r1'));
  for (const args of [['b','c1','r1'], ['a','c2','r1'], ['a','c1','r2']]) assert.notEqual(schedulingKey(...args), schedulingKey('a','c1','r1'));
  assert.notEqual(schedulingKey('a','b:c','r'), schedulingKey('a','b','c:r'));
  assert.throws(() => schedulingKey('','c1','r1'), TypeError);
});

test('scheduling and eligibility share canonical tenant boundaries', () => {
  for (const tenantId of [1, '', 'a.b', 'a:b', 'a\n', 'x'.repeat(101)]) {
    const r = { ...request, tenantId };
    const ctx = { ...context, tenantId, connection: { ...context.connection, tenantId } };
    assert.deepEqual(step(r, 'request_approval', ctx), { accepted: false, request: r, reason: 'invalid_scope_or_version' });
    assert.throws(() => schedulingKey(tenantId, 'c1', 'r1'), TypeError);
  }
  for (const tenantId of ['a', 'A_0-z', 'x'.repeat(100)]) {
    const r = { ...request, tenantId };
    const ctx = { ...context, tenantId, connection: { ...context.connection, tenantId } };
    const sent = transition(transition(transition(r, 'request_approval', 'approval_required', ctx), 'approve', 'queued', ctx), 'begin_dispatch', 'submitted', ctx);
    assert.equal(sent.idempotencyKey, schedulingKey(tenantId, 'c1', 'r1'));
  }
});
