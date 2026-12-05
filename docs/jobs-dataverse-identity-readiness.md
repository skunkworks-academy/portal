# Jobs Dataverse environment and identity readiness

## Target locked; no writes performed

The Academy Jobs Dataverse backend must target **https://sw.crm14.dynamics.com**.
The Power Platform screenshot of **SKUNKWORKS (default)** displays a different organisation:
**https://org5419d8b2.crm4.dynamics.com**. This is **not** the approved Academy Jobs target.

There are three distinct identifiers: the Dataverse environment **URL**, the environment's
Microsoft Entra **Directory (tenant) ID**, and the dedicated Jobs application
**client ID**. A prior hardcoded GUID is not evidence of the environment's true tenant.
Do not use an Azure subscription ID, partner ID, app ID, or public listing ID as a tenant ID.

## Observed identity evidence: 3 December 2026

Read-only HTTPS requests to the exact approved environment now return a usable authentication challenge. Both `WhoAmI` and the Web API root returned HTTP 401 without redirecting. This updates the earlier observation of an absent challenge; it does not establish an authenticated connection or permission to change the environment.

| Source | Verified observation |
| --- | --- |
| `https://sw.crm14.dynamics.com/api/data/v9.2/WhoAmI` | `authorization_uri` names `https://login.microsoftonline.com/972e8de4-e365-43a3-99ec-c86a0cc249e8/oauth2/authorize`; `resource_id` is exactly `https://sw.crm14.dynamics.com/`. |
| [Africa Entra issuer metadata](https://login.microsoftonline.com/skunkworks.africa/v2.0/.well-known/openid-configuration) | Issuer is `https://login.microsoftonline.com/972e8de4-e365-43a3-99ec-c86a0cc249e8/v2.0`. |
| [Digital Entra issuer metadata](https://login.microsoftonline.com/skunkworks.digital/v2.0/.well-known/openid-configuration) | Issuer is `https://login.microsoftonline.com/338a8916-80d9-467c-a94a-7f61d04ef7d5/v2.0`. |
| [Latest authenticated metadata preflight](https://github.com/skunkworks-academy/portal/actions/runs/46811773425) | On 2 December, the Digital Azure context and token scope passed their guards, but Dataverse returned 401. Identity was not accepted; solution, publisher and table metadata were not read. |
| [Latest scheduled public readiness audit](https://github.com/skunkworks-academy/portal/actions/runs/47045899742) | On 3 December, Jobs health remained 503 `setup_required`; the unauthenticated workspace returned 401 with `no-store`. Direct checks later that day returned the same states. |

The endpoint currently advertises the **Africa directory**, independently corroborated by Microsoft's issuer metadata. This conflicts with the earlier expectation that its environment was associated with Digital. The existing deployment identity remains deliberately constrained to Digital. The different authority is therefore a concrete diagnostic lead for its rejection, rather than evidence that the deployment identity needs additional Dataverse roles. It does not prove that this is the only remaining configuration problem.

An authorised administrator must reconcile the target environment's URL, environment/organisation IDs and directory in Power Platform before activation. If a different intended environment is identified, review that separately; do not repoint the pinned URL or substitute the default environment. Do not copy these observations into production settings as an unreviewed activation action.

### Activation matrix

| Item | Current evidence | Required before activation |
| --- | --- | --- |
| Approved environment URL | `https://sw.crm14.dynamics.com` | Confirm the matching environment and organisation IDs in the authorised Power Platform session. |
| `JOBS_DATAVERSE_TENANT_ID` | The endpoint challenge and Africa issuer independently identify `972e8de4-e365-43a3-99ec-c86a0cc249e8`. | Reconcile the earlier Digital-hosting expectation with the environment administrator and retain the verified identity record. |
| Publisher, solution and schema | Not verified by an authenticated metadata read. | Inspect the existing publisher and `SkunkworksAcademyJobs` solution with the guarded read-only Jobs provisioning planner; review its exact changes before any apply. |
| `JOBS_DATAVERSE_PREFIX` | No verified value. | Use only the inspected publisher's real prefix. |
| `JOBS_DATAVERSE_CLIENT_ID` | No verified dedicated runtime application user. | Confirm a dedicated single-tenant Jobs application in the verified environment directory and its Dataverse application user/custom role. Keep it distinct from the Digital deployment identity. |
| `JOBS_DATAVERSE_SECRET_URI` | No verified versionless Key Vault reference. | Store the dedicated application's credential through the approved secret-management process and verify Function identity access without displaying the value. |
| Runtime and acceptance | Jobs health is still `setup_required`; no authenticated recruitment acceptance completed. | Verify HTTP 200 `ready`, then two-candidate/recruiter isolation, consent, vacancy closure, conditional writes, sign-out and rollback using authorised synthetic records. |

No schema, application user, role, consent, secret, production variable or candidate record was changed during this verification. The public tenant challenge is identity evidence only. The five production settings are configured through the existing approved deployment process after the remaining identity and schema steps are complete.

## Read-only verification and governance

1. In **Power Platform Admin Centre → Manage → Environments**, select the environment
   whose URL is exactly `https://sw.crm14.dynamics.com`. Record its environment ID,
   URL and the associated **verified Microsoft Entra directory ID** from the appropriate
   administrator, not from the screenshot of the default environment.
2. Confirm the ownership and existing unmanaged Dataverse solution/publisher. Run the
   guarded **read-only** planner in `skunkworks-academy/jobs/dataverse/provision.py`
   with `--tenant-id VERIFIED_UUID` and an authorised Power Platform customiser.
   Keep its scrubbed output for review.
3. Separately approve metadata changes before running `--apply --confirm-target`.
   The approval must name the environment, publisher, solution and required tables.
4. Confirm a dedicated application user in the same target Dataverse environment with
   only Jobs table permissions, then store credentials in Azure Key Vault with
   appropriate managed identity access.
5. Configure Portal **production environment variables** `JOBS_DATAVERSE_URL`,
   `JOBS_DATAVERSE_TENANT_ID`, `JOBS_DATAVERSE_PREFIX`,
   `JOBS_DATAVERSE_CLIENT_ID`, and `JOBS_DATAVERSE_SECRET_URI`.
   **Never put the secret value or client credential in GitHub issues or logs.**
   The tenant ID must match the verified environment; absent or invalid values fail
   closed as `503 jobs_setup_required`.
6. Verify `GET /api/health/jobs` reports HTTP 200 and `status: ready`
   (not HTTP 503 `setup_required`). Then complete authenticated two-candidate
   and recruiter acceptance tests, record isolation, consent, vacancy closure and
   rollback readiness. Do not enter real candidate data before approval.

An existing Azure-hosted API in the Academy directory does not prove that the
Dataverse environment belongs to the same tenant. Explicit Jobs application
credentials are the supported cross-directory option.

**Deployment policy:** This PR configures **fail-closed identity validation only**.
It does not provision Dataverse tables, register Entra apps, change security roles,
read applicant records or enable recruitment collection. Production remains in
`setup_required` until an authorised administrator supplies verified configuration.

References:
- https://learn.microsoft.com/en-us/power-platform/admin/manage-application-users
- https://learn.microsoft.com/en-us/power-apps/developer/data-platform/use-single-tenant-server-server-authentication
- https://learn.microsoft.com/en-us/azure/app-service/app-service-key-vault-references
- https://github.com/skunkworks-academy/jobs/issues/16
