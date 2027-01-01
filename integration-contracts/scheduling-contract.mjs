import { createHash } from 'node:crypto';
import { evaluateOperation, isCanonicalTenantId } from './provider-registry.mjs';

const identifier = value => typeof value === 'string' && /^[A-Za-z0-9._:-]{1,128}$/.test(value);
const states = new Set(['draft', 'approval_required', 'queued', 'submitted', 'reconciliation_required', 'confirmed', 'manual_required', 'failed', 'cancelled']);
const result = (request, reason) => ({ accepted: false, request, reason });

// Server-generated identifiers only. This is a provider-facing idempotency token,
// not a credential; durable uniqueness and provider support must be enforced separately.
export function schedulingKey(tenantId, connectionId, requestId) {
  if (!isCanonicalTenantId(tenantId) || ![connectionId, requestId].every(identifier)) throw new TypeError('Invalid scheduling identity');
  return createHash('sha256').update(JSON.stringify([tenantId, connectionId, requestId])).digest('hex');
}

// Pure transition decision. Context, approval and provider observations must be
// loaded/verified by the authenticated server, never accepted as browser claims.
// Caller must atomically compare-and-swap the version and persist an audit event.
// No provider call, approval, or enrolment is performed by this module.
export function advanceSchedule(request, context, event) {
  if (!request || !context || !event ||
      !isCanonicalTenantId(request.tenantId) || ![request.connectionId, request.id].every(identifier) ||
      !states.has(request.status) || !Number.isSafeInteger(request.version) ||
      request.version < 0 || request.version >= Number.MAX_SAFE_INTEGER ||
      request.tenantId !== context.tenantId || request.connectionId !== context.connection?.id ||
      request.version !== event.expectedVersion) return result(request, 'invalid_scope_or_version');
  const eligibility = evaluateOperation({ ...context, capability: 'schedule' });
  if (eligibility === 'denied') return result(request, 'denied');
  const next = (status, extra = {}) => ({ accepted: true, request: { ...request, ...extra, status, version: request.version + 1 } });
  const acknowledge = () => identifier(event.externalRef)
    ? next('confirmed', { externalRef: event.externalRef }) : result(request, 'missing_provider_reference');
  switch (event.type) {
    case 'request_approval':
      if (request.status === 'draft') return next('approval_required');
      break;
    case 'approve':
      if (request.status === 'approval_required' && context.approvalVerified === true)
        return next(eligibility === 'eligible_for_dispatch' ? 'queued' : 'manual_required');
      break;
    case 'begin_dispatch':
      if (request.status === 'queued' && context.approvalVerified === true) {
        if (eligibility !== 'eligible_for_dispatch') return next('manual_required');
        return next('submitted', { idempotencyKey: schedulingKey(request.tenantId, request.connectionId, request.id) });
      }
      break;
    case 'provider_confirmed':
      if (['submitted', 'reconciliation_required'].includes(request.status) && context.providerObservationVerified === true)
        return acknowledge();
      break;
    case 'ambiguous_outcome':
      if (request.status === 'submitted') return next('reconciliation_required');
      break;
    case 'provider_rejected':
      if (['submitted', 'reconciliation_required'].includes(request.status) && context.providerObservationVerified === true)
        return next('failed');
      break;
    case 'manual_fulfilled':
      if (request.status === 'manual_required' && context.manualEvidenceVerified === true && identifier(event.evidenceRef))
        return next('confirmed', { manualEvidenceRef: event.evidenceRef });
      break;
    case 'cancel_before_dispatch':
      if (['draft', 'approval_required', 'queued'].includes(request.status)) return next('cancelled');
      break;
    case 'cancellation_confirmed':
      if (['submitted', 'reconciliation_required', 'confirmed', 'manual_required'].includes(request.status) &&
          context.cancellationEvidenceVerified === true && identifier(event.evidenceRef))
        return next('cancelled', { cancellationEvidenceRef: event.evidenceRef });
      break;
    default:
      break;
  }
  return result(request, 'invalid_transition_or_evidence');
}
