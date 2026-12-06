# Partner integration architecture
Status: proposed; no live connector or marketplace entitlement is implied.

Manage is the staff/customer scheduling control plane. Partner owns connection configuration, contractual entitlements and provider mappings. Learn, Teach, Publish, Practice, Certify, Work and Connect consume only authorised capability-specific data. Skunkworks operates as a tenant under the same controls as subscribing customers.

## Self-service lifecycle
Marketplace buyer landing and subscription resolution/activation occur separately from learner sign-in. Verified subscription events control tenant entitlement and seat limits; suspensions revoke paid operations. Tenant admin assigns integration operators, chooses connector, configures provider account, scopes and endpoint, references a Key Vault secret, tests the connection, maps courses and enables explicitly verified capabilities. Disable and revoke connections without deleting historical audit records. Managed service is optional and separately entitled.

## Connector catalogue
Cisco Networking Academy, Skillable, CompTIA, IBM, Microsoft training, Linux Foundation, Moodle, Canvas, LinkedIn, LinkedIn Learning, Microsoft Learn and configurable REST/webhooks. Every operation starts unsupported until documented, contractually permitted and tested. LTI 1.3 is for supported learning-tool launch/services, OneRoster for roster exchange, SCORM for content/runtime interoperability and xAPI for learning statements; none guarantees external class creation. LinkedIn professional identity and recruitment APIs are distinct from LinkedIn Learning enterprise APIs. Microsoft Learn discovery is distinct from training scheduling and learner transcript access.

## Security and persistence
Azure Functions authenticated API, Entra verified tenant membership and role checks, tenant-scoped Cosmos partition keys and server-assigned tenant IDs, Key Vault managed identity with per-tenant secret references, Service Bus asynchronous jobs and dead-letter queue, Application Insights redacted telemetry. No secrets in browser, source, URLs or logs. Custom HTTP adapters require HTTPS, egress allowlists and protection against SSRF, DNS rebinding, redirects, private addresses and metadata endpoints; do not run arbitrary customer code. Validate webhook signatures, replay windows and event idempotency. Keep customer data isolated and minimise learner PII. Support audit retention, deletion, export and credential rotation.

## Scheduling
Internal request contains course mapping, instructor, timezone, dates, delegates, seats, delivery and cost approval. Validate entitlement and capability before queueing. Idempotency key scoped by tenant, connection and request; reconcile external IDs before retrying ambiguous outcomes. States: draft, approval_required, queued, submitted, confirmed, manual_required, failed, cancelled. Only verified external acknowledgement permits confirmed. Manual fulfilment has accountable owner and evidence. Enrolment, lab provisioning, assessment and completion synchronisation are independent capabilities. Cancellation and reschedule require provider confirmation.

## Release gates
Test cross-tenant isolation, unauthorised roles, suspended subscriptions, secret redaction, SSRF, duplicate requests, timeout/reconciliation, webhook replay, unsupported operations, cancellation, accessibility and mobile UX. Sandbox provider tests and contractual permission required before enabling live capabilities. Marketplace SaaS Fulfillment and webhook lifecycle require verified Partner Center offer and staging acceptance. Never enable production connectors based solely on documentation. Use existing shared brand and navigation. No capstone projects in Academy courses.

## Scheduling transition prototype

`integration-contracts/scheduling-contract.mjs` is a pure state-transition contract with no provider I/O. It introduces `reconciliation_required` for ambiguous dispatch outcomes. `submitted` means the dispatch intent is durably recorded, not that a provider accepted a booking. Dispatch must use a durable outbox and an atomic compare-and-swap against the request version; the worker must reconcile a crash or timeout before any repeat attempt. Idempotency keys are deterministic for server-assigned tenant, connection and request IDs; provider support and durable uniqueness remain unimplemented. Only server-verified observations and scoped evidence may confirm or cancel external work. Disabled/suspended tenants fail closed; a separately authorised reconciliation-only worker and retention policy are required to close outstanding external work after suspension. Never expose the trusted transition context to browser callers. No routes, persistence, external adapters, credentials or live bookings are enabled by this prototype.

## Connection configuration service

`integration-contracts/connection-config.mjs` defines a server-only application service for listing, creating disabled draft records and disabling connections. The caller must derive the tenant ID, effective role and active subscription from verified identity and entitlement records. Administrators may create and disable; integration operators may list. The service accepts only provider and display label on creation; arbitrary endpoints, credentials, capability attestations and enablement are not accepted. Labels are non-secret display metadata. Responses use an explicit allowlist and never include credential references. The store must enforce tenant partitions, atomic create-if-absent and conditional version replacement; the test store is in-memory only. Disabling clears prior capability verification, but does not revoke provider-side credentials or cancel externally submitted work. Persistent storage, append-only auditing, verified request context, safe credential provisioning/revocation, connection testing, reactivation, API routes, UI, and staging acceptance remain required before production use. No provider requests or paid resources are created by this service.

## Read-only request composition

`integration-contracts/tenant-connection-reader.mjs` composes the existing authority readers, scope resolver and connection storage/service for **listing only**. Its server-supplied `authenticate` dependency must verify the request using the existing identity boundary. The adapter snapshots the resulting directory and subject, ignores caller scope and token roles, and checks fresh membership and entitlement before and after the connection read. A revocation, suspension, expiry or lookup failure observed at the second check suppresses the result. Returned connection fields remain limited to the existing public projection.

The authority reads are sequential, not an atomic snapshot, and depend on the store's consistency guarantees. Revocation racing with the final check is not atomically prevented; immediate revocation is not guaranteed. Authentication runs once per request; token/session revocation remains the responsibility of the existing verified identity boundary. Create/disable operations remain excluded until actor/scope binding, durable audit persistence and atomic transaction/outbox semantics are reviewed; the separate audit-writer work is not activated here.

## Packaged read-only API

`api/integrationConnectionsFunctions.ts` registers **GET `/api/organizations/{organizationId}/integrations/connections`** through the existing Azure Functions entrypoint. The trigger delegates authentication to `requireUser`, which verifies the Microsoft signature, tenant issuer, API audience and delegated scope before any storage is constructed. It preserves the exact returned tenant and subject, including the namespaced subject of external-directory users. Token roles, email, URL/query/body scope claims and the home LMS organisation setting cannot grant integration authority. The route organisation is only a lookup candidate; an active organisation-local integration membership and unexpired `academy.integrations` entitlement are required.

The route is disabled unless the server setting `INTEGRATIONS_READ_ENABLED` is exactly `true`. It uses the existing `LMS_COSMOS_ENDPOINT`, `LMS_COSMOS_DATABASE` and `LMS_COSMOS_CONTAINER` configuration with the existing Azure credential pattern and Cosmos token scope. There is no in-memory fallback, request-time provisioning or write path. No deployment or production setting change is included in this implementation.

| Result | HTTP response |
| --- | --- |
| Missing or invalid Microsoft authentication | Existing authentication error, normally 401 or 403; no storage access |
| Authenticated but disabled or missing storage configuration | Generic 503; no storage reads |
| Invalid organisation, missing/expired/revoked authority, storage read failure or invalid stored result | Generic 403; no connection details |
| Authorised read and successful final authority check | 200 with `{ "connections": [...] }`, containing only `id`, `provider`, `label`, `enabled` and `version` |

Every response uses the existing private/no-store, no-cache and nosniff policy. The shared OPTIONS handler supplies preflight; only GET is registered for the integration route. No provider request or connection mutation is exposed.

The API TypeScript build now packages the six required runtime `.mjs` files. A narrow `.d.mts` declaration exposes the reader's types without enabling JavaScript compilation in the frontend. `npm run build:api` verifies that the emitted entrypoint loads the route, checks the runtime file allowlist and executes the emitted reader from an isolated temporary directory with synthetic authority and connection records. Verification scripts and unrelated integration prototypes are excluded from the deployed module graph.

Before activation, a separately authorised release must verify the configured Cosmos container and managed-identity access, server-managed membership/entitlement records, authenticated staging reads, cross-organisation denial, observed revocation and private response headers. Handler tests mock authentication and persistence; the artifact smoke uses synthetic records. These checks establish implementation and packaging, not live Microsoft sign-in or production readiness. No production records are created by this work.
