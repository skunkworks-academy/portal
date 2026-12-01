# Jobs Dataverse environment and identity readiness

## Target locked; no writes performed

The Academy Jobs Dataverse backend must target **https://sw.crm14.dynamics.com**.
The Power Platform screenshot of **SKUNKWORKS (default)** displays a different organisation:
**https://org5419d8b2.crm4.dynamics.com**. This is **not** the approved Academy Jobs target.

There are three distinct identifiers: the Dataverse environment **URL**, the environment's
Microsoft Entra **Directory (tenant) ID**, and the dedicated Jobs application
**client ID**. A prior hardcoded GUID is not evidence of the environment's true tenant.
Do not use an Azure subscription ID, partner ID, app ID, or public listing ID as a tenant ID.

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
