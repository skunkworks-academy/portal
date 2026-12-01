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
