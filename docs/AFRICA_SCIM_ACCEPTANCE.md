# Africa learner SCIM synthetic acceptance

Related: [#198](https://github.com/skunkworks-academy/portal/pull/198),
[#164](https://github.com/skunkworks-academy/portal/issues/164),
[#226](https://github.com/skunkworks-academy/portal/pull/226) and
[SCIM launch gates](ENTRA_SCIM_GALLERY.md).

**Status:** In-process synthetic acceptance only. This suite makes no Azure or
Microsoft requests, writes no real user records, and changes no live enforcement
flags. It is not approval for staging activation, production activation or global
deprovisioning. Keep #164 open until its separate gates are satisfied.

## Repeatable CI acceptance

Run from the repository root (Node 22 in CI):

~~~sh
npm ci
npm test -- tests/africaScimAcceptance.test.ts api/scim.test.ts tests/scimLearnerRoutes.test.ts tests/scimAccess.test.ts tests/skunkieFunctions.test.ts tests/learnerCapabilityRoutes.test.ts tests/skunkieOrchestrationFunctions.test.ts
npm run build:api
~~~

The existing Learner SCIM deprovisioning gate runs the same selection on relevant
PRs. The normal full `npm test` also discovers the suite.

The new suite exercises registered Azure Function handlers with real HTTP
request objects, SCIM OAuth client credentials and signed RS256 synthetic Entra
access tokens. It substitutes only the external key-discovery source, Functions
host registration, Azure credential provider and Cosmos repository; it uses
the existing SCIM in-memory fixture and actual application auth, claims/roles,
SCIM domain, LMS and Skunkie logic. Public keys are dedicated per synthetic
tenant and private keys/signing secrets are ephemeral. Network use is forbidden.
The real approved Africa/Digital tenant IDs select the policy, but all object
IDs, credentials, courses and records are synthetic. No Microsoft JWT is forged
for a real identity or sent to a live host.

| Case | Expected assertion |
| --- | --- |
| Unassigned or never provisioned | No active Africa record; 403 on protected read/write routes before private reads/writes |
| Initially inactive or deactivated | 403, no-store, only a partition-scoped provisioning lookup |
| Active | 200 for representative LMS/course/enrolment, preferences, assessment, IDR and Skunkie context; saved learner records belong to the tenant-qualified subject |
| Wrong tenant | Foreign client can provision its own identical oid/email, but Africa list returns zero, foreign resource GET/PATCH return 404, and foreign learner is denied even with privileged role claims |
| Identity proof | Signed sub without oid fails 403; wrong signature fails 401; different oid with same email fails 403 |
| Lifecycle | Client credentials token has 300-second TTL; POST 201, PATCH rename preserves immutable externalId, PATCH active=false/true, repeated DELETE 204 soft-deactivates, PUT reactivates |
| Existing-token access revocation | Exact same still-valid delegated token works when active, fails immediately after PATCH/DELETE, works after reactivation; prior preferences, assessment and enrolment survive |
| Flag and binding failures | Both enforcement flags off retain baseline; global flag requires Africa provisioning; disabled SCIM, missing or mismatched registry return 503 without learner storage access |
| Trusted roles | Africa role claims discarded, SCIM role PATCH rejected, admin-named group cannot grant privilege, Africa cannot see draft course or create courses; Digital staff retain management and instructor retains instructor role with Africa-only flag; global gate still applies |
| Cache and data safety | Denials have private/no-store headers, no downstream storage read/write/delete; protected success is no-store |

“Existing-token revocation” means repeated API authorisation against the current
SCIM record, not invalidating an Entra-issued JWT, refresh token or all sessions.
“Unassigned” is modelled as absence of an active SCIM resource, not actual Entra
enterprise-app assignment. See the live prerequisites below.

## Verification record — 18 December 2026

Baseline main: `6c40d53674ccae1ad10e9dc3264d4200d10150d6` (PR #226).
[Production run 50269477497](https://github.com/skunkworks-academy/portal/actions/runs/50269477497)
reported successful validate and deploy jobs, including API health and deployed
settings checks. That historical run did not execute this acceptance suite.

Local reproduction used GitHub contents at the pinned main commit (not a complete
git checkout), the repository package-lock and npm ci, Node 24.24.0:

- The seven-file selection above passed **92/92** tests (including six new
  acceptance tests); no failures or skips.
- Standalone strict TypeScript checking of the new acceptance file passed.
- Full API build attempted: **blocked** by TS2339 in
  `api/integrationConnectionsFunctions.ts:44` (connections not present on
  one arm of the response union). Same failure reproduced with the original
  SCIM test restored; this is not a change to the SCIM gate. The build is not
  claimed green for this snapshot.
- Full frontend build and full test suite not run in this local partial checkout;
  use the PR CI for exact-head verification.
- Isolated Azure/Entra staging and production acceptance not run. No live settings
  or identity changes were made.

## Isolated staging gate (not executed)

Before any live synthetic identity experiment, obtain the environment owner's
approval and record the exact reviewed SHA. The existing manual
`.github/workflows/scim-staging.yml` is a disabled-SCIM deployment gate, not
the acceptance runner. It currently permits only
`feat/entra-scim-provisioning-gallery-readiness`; reconcile the branch/SHA
allowlist with current reviewed main before dispatch, and explicitly require
both enforcement flags false before staging deployment.

Missing or unverified prerequisites:

1. Isolated, pre-provisioned Function App and resource group named for staging,
   separate from production; GitHub `scim-staging` environment approval and
   staging-only workload identity. Required environment variables:
   `SCIM_STAGING_FUNCTION_APP`, `SCIM_STAGING_RESOURCE_GROUP`,
   `SCIM_STAGING_AZURE_CLIENT_ID`, `SCIM_STAGING_AZURE_TENANT_ID`,
   `SCIM_STAGING_AZURE_SUBSCRIPTION_ID`. No staging environment/secret values
   were accessible for inspection in this session.
2. A staging Cosmos database/container and verified partition key
   `/organizationId`, managed identity read/write RBAC, and Key Vault references
   for `SCIM_TOKEN_SIGNING_KEY` and `SCIM_CLIENTS_JSON`, verified resolvable
   without logging values. Confirm staging API hostname and scope/issuer/audience
   configuration; no connection to production Cosmos or Dataverse.
3. Verify the Africa/Digital directory IDs independently in Entra, delegated API
   consent and non-gallery provisioning compatibility. A dedicated Africa SCIM
   client must bind to `entra-<lowercase Africa tenant GUID>` and map
   objectId -> externalId; a separate foreign test tenant/client must use its own
   partition. Use expiring secrets only through Key Vault/secure admin channel.
4. Dedicated synthetic Africa learner(s), inactive and never-assigned identities,
   wrong-tenant identity and trusted Digital staff/instructor test accounts
   (no real learner accounts or personal data). Use a staging-specific app and
   approved testing group with no production privileges. Obtain legitimate, short
   lived delegated access tokens for those identities in staging; retain the same
   valid token across state transitions, never print or persist it.
5. Fixtures: isolated synthetic published/draft course, enrolment, learner
   preference, assessment and IDR records and Skunkie learning context. No
   customer records. Verify baseline log redaction, telemetry and rollback.

### Operator acceptance matrix after staging prerequisites pass

Record each step separately; assert expected HTTP statuses rather than using
login success as evidence of access. Where a route returns learner data, verify
only synthetic markers and no-store. Verify neither the SCIM credential nor
delegated tokens are emitted in output. In Entra use Test Connection, Provision
on demand and a provisioning cycle with only the dedicated test group.

| Order | Isolated staging operation | Expected |
| --- | --- | --- |
| 1 | With both flags off, verify baseline paths and home staff access | Existing behaviour preserved |
| 2 | After approval, enable SCIM and Africa-only enforcement on staging; leave global flag false | Correct bound SCIM token, discovery, rejected invalid client; no production changes |
| 3 | Before provision, call LMS/me/courses, learner/preferences, me/skunkie/assessment, me/idr/roadmap and me/skunkie/context with valid synthetic Africa token | 403 on all; no private data |
| 4 | Provision on demand; GET Users filtered by externalId; update mutable username/email | 201 or 200, exact oid match, same resource ID; all representative learner GETs 200 |
| 5 | Exercise learner-owned writes using synthetic preferences/assessment/enrolment; compare home and Africa learner keys | Only own tenant-qualified data; no privileged rights |
| 6 | Remove assignment / deprovision in Entra; verify active=false; replay exact same valid learner token on reads and writes | 403, no-store, no private storage mutation; measure propagation from SCIM change |
| 7 | Reassign/reactivate; replay same token before expiry if feasible; test PATCH false/true, PUT, idempotent DELETE and group add/remove | Active 200, inactive 403; old private data preserved, no role grants |
| 8 | Repeat equivalent externalId/email in different tenant; query/mutate Africa resource with foreign SCIM client; call learner APIs with foreign delegated token | Zero filtered results or 404, delegated 403; no role escalation |
| 9 | Verify Digital Staff/Admin and Instructor claims and staging management access; Africa privileged claims/group membership cannot grant access | Trusted home roles intact; Africa remains Student |
| 10 | Test global gate separately if explicitly approved, disabled/missing binding fail closed; then roll back staging flags and disable dedicated test clients/provisioning job | Global gate applies as documented; no production setting changed; clean staging evidence |

Never use production URLs, production credentials, or real learner records.
If Entra prevents an unassigned user obtaining a new token, test a previously
issued still-valid token following unassignment and record whether denial comes
from Entra or the application. Token expiry or a 401 is not a passing result for
the application revocation 403 case. Retain inactive SCIM records only within
the isolated synthetic partition per the approved cleanup policy.

Evidence format: UTC timestamp, reviewed commit, isolated resource aliases,
route and method, expected/actual status, result, duration, correlation ID,
Entra provisioning/Actions run link. Mask tenant/user details, and never include
JWTs, secrets, raw responses with PII or Key Vault contents. An environment owner
must sign off before any promotion; no automatic flag change. Standalone chat,
classic career, SharePoint, Jobs Dataverse and external routes are not covered
by Africa-only enforcement; do not represent this as universal account
deprovisioning. Real Cosmos persistence/concurrency, 25 req/s per tenant,
full-route revocation, security review and Microsoft Gallery validation remain
separate #164 gates.
