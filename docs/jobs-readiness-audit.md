# Academy Jobs read-only readiness audit

The public Jobs website is independent of the protected Dataverse candidate workspace. A previous API deployment succeeded but the last confirmed Jobs storage response was HTTP 503 setup_required; do not confuse an Azure deployment success with a working candidate database.

The daily GitHub Actions workflow runs node scripts/jobs-readiness-audit.mjs and is also manually dispatchable. It sends only two unauthenticated GET requests to fixed public Academy API endpoints:

- /api/health/jobs: expects HTTP 200 ready, HTTP 503 setup_required, or HTTP 503 unavailable; requires cache-control no-store
- /api/jobs-workspace: must return 401 or 403 unauthenticated and cache-control no-store

The output is a sanitized record of status, time, HTTP codes and privacy flags. It does not retain the response bodies, credentials, tokens or applicant data.

Interpretation:
- READY: server reports successful Dataverse table-read verification, but authenticated user isolation tests remain outstanding
- SETUP REQUIRED: known dependency; warning without claiming production readiness
- SERVICE UNAVAILABLE: configured backend cannot be read; audit fails
- PROBE FAILED: endpoint mismatch, network failure, authentication leakage or cache-policy regression; audit fails

The target Dynamics environment is https://sw.crm14.dynamics.com. Never substitute the default SKUNKWORKS organisation at https://org5419d8b2.crm4.dynamics.com.

The audit cannot determine the correct Microsoft Entra tenant ID, create an application user, validate candidate consent or provision the Dataverse tables. See Jobs Issue #16 and Portal draft PR #190.
