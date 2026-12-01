# Skunkworks Africa learner access / Skunkworks Digital Dataverse

## Confirmed architecture requirement (1 December 2026)

The operator identifies Skunkworks.digital as the Dataverse hosting tenant and requires Skunkworks.africa users to use the Academy. The environment target remains `https://sw.crm14.dynamics.com`; the default environment is out of scope. Domain ownership is not proof of either directory UUID. Do not change the existing Portal home tenant or Graph storage identity to force a match. Verify both tenant IDs, the environment, and the Portal app registration independently in Entra and Power Platform.

## Identity and release boundary

- Existing Microsoft organizational/personal sign-in remains available. External roles never confer privileged Academy access.
- For protected LMS, Skunkie learning orchestration, preferences and assessment routes, set `ACADEMY_PARTNER_LEARNER_TENANT_ID` only to the verified Africa directory UUID if it differs from the Portal home tenant. The default is blank and grants nothing.
- Configure a distinct, enabled SCIM client for that directory, with organization ID exactly `entra-<lowercase-directory-uuid>`, immutable Entra object ID mapped to SCIM externalId, and assignment scoped to approved learners. Do not reuse the home SCIM partition. Never reassign this reserved partition. Verify SCIM provisioning/deprovisioning first; the new protected-route gate requires an active record even when home enforcement is disabled. Current SCIM client-credentials compatibility with the intended provisioning service requires live validation.
- External learners retain tenant-qualified subjects, use existing Academy published-course and enrollment rules, and cannot acquire staff, instructor or recruiter privileges via Africa-issued roles. Verify applicable course/provider licensing before onboarding.
- The Jobs API already accepts delegated multi-tenant identities and isolates candidate records using tenant and subject. This change does not change the public candidate eligibility policy or apply the new partner SCIM gate to public Jobs, the classic career tracker, or independent Skunkie chat. Those routes require separate policy decisions and acceptance testing; do not claim platform-wide SCIM enforcement.
- Dataverse service-to-service identity is independent of the learner token. Register/approve a least-privilege application user in the verified Digital directory and dedicated environment; use existing managed identity only if the host and Dataverse tenant are the same and the identity has the required permissions. Otherwise use the supported explicitly configured app credential held in Key Vault. No learner receives direct Dataverse access from this configuration.
- Configure the existing Jobs variables only after administrator verification. Dry-run schema provisioning first. No production writes or real candidate data until the readiness endpoint returns 200 and authenticated acceptance succeeds.

## Compliance acceptance gates (not a certification)

1. Verify actual tenant IDs and publisher; review tenant-specific app consent and conditional access policies; test MFA and account assignment.
2. Complete the SCIM pilot with synthetic accounts: active Africa user, inactive Africa user, unassigned Africa user, different-tenant user, and home staff. Verify no role elevation, cross-user record access or private course bypass. Verify revocation after an existing token has been issued. Keep audit evidence free of tokens and PII.
3. Verify Jobs app-user table privileges, candidate isolation, explicit sharing consent, no-store, and actual Dataverse readiness. Do not assume service-to-service authentication exempts users from Microsoft licensing requirements; confirm applicable indirect-access and course/provider terms.
4. Identify responsible party and operator roles; document lawful purpose, retention, access/deletion requests, incident reporting and operator agreement where applicable (POPIA sections 19–22). Assess actual processing/storage geography and section 72 if data is transferred outside South Africa. Neither this PR nor a CI pass proves legal compliance.
5. Roll back partner access by clearing the approved tenant configuration and disabling its SCIM client; do not delete records without approved retention/erasure policy.

Related: https://github.com/skunkworks-academy/jobs/issues/16

References:
- https://learn.microsoft.com/en-us/entra/identity-platform/claims-validation
- https://learn.microsoft.com/en-us/entra/architecture/authenticate-applications-and-users
- https://learn.microsoft.com/en-us/power-apps/developer/data-platform/use-single-tenant-server-server-authentication
- https://www.gov.za/documents/protection-personal-information-act
