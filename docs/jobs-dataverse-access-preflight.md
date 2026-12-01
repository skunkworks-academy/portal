# Authenticated Jobs Dataverse preflight

The production workflow for PR #199 verified the Digital and Africa domains, but the dedicated Dynamics endpoint did not return a usable unauthenticated tenant challenge. The Jobs configuration remained incomplete.

This preflight uses the existing production Azure OIDC deployment identity from the approved Digital subscription. It requests an access token specifically for the pinned Jobs environment and checks its audience/tenant before sending it. The environment itself must accept that token via WhoAmI. It then reads only the exact SkunkworksAcademyJobs solution, its publisher and three table definitions. It does not enumerate candidate records, provision schemas, create app users, grant roles, set repository variables or retrieve secret values.

The deployment identity is not the runtime Functions managed identity. A successful result is evidence of limited metadata access only; it does not establish ownership of a table by the solution, correct column types or relationships, runtime read/write privileges or production readiness. Use the existing guarded Jobs provisioning planner for full schema verification, and a dedicated least-privilege runtime identity for integration. If the deployment identity is refused, do not grant broad access just to make this audit pass. An authorized Power Platform administrator must verify the environment and perform the schema preflight, then configure the dedicated runtime identity.

Run the workflow on main or manually. PR validation is offline and does not request Azure credentials. All logs contain only bounded statuses, booleans and the verified publisher prefix.
