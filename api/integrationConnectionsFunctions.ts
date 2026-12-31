import { DefaultAzureCredential } from "@azure/identity";
import { app } from "@azure/functions";
import { createTenantConnectionReader } from "../integration-contracts/tenant-connection-reader.mjs";
import { requireUser } from "./auth.js";
import { HttpError, privateFailure, privateJson } from "./http.js";
import { CosmosLmsStore } from "./lmsCosmosStore.js";

const credential = new DefaultAzureCredential();

function configuredStore() {
  // Activation is a separate operational decision. Do not fall back to an
  // in-memory store or provision authority records from an incoming request.
  const endpoint = process.env.LMS_COSMOS_ENDPOINT;
  const database = process.env.LMS_COSMOS_DATABASE;
  const container = process.env.LMS_COSMOS_CONTAINER;
  if (process.env.INTEGRATIONS_READ_ENABLED !== "true" || !endpoint || !database || !container) {
    throw new HttpError(503, "Integration connections are not available.");
  }
  try {
    return new CosmosLmsStore(endpoint, database, container, async () =>
      (await credential.getToken("https://cosmos.azure.com/.default")).token);
  } catch {
    throw new HttpError(503, "Integration connections are not available.");
  }
}

app.http("integrationConnectionsList", {
  methods: ["GET"], authLevel: "anonymous",
  route: "organizations/{organizationId}/integrations/connections",
  handler: async request => {
    try {
      // Azure's anonymous trigger delegates authentication to the same verified
      // Microsoft access-token boundary used by the other protected API routes.
      const principal = await requireUser(request);
      const identity = Object.freeze({ tenantId: principal.tenantId, subject: principal.subject });
      const reader = createTenantConnectionReader({
        authenticate: async () => identity,
        store: configuredStore()
      });
      // The URL selects a candidate organisation, never its authority. The
      // reader checks fresh organisation-local membership and entitlement twice.
      const result = await reader.list(request, request.params.organizationId ?? "");
      if (!result.ok) throw new HttpError(403, "Integration connection access denied.");
      return privateJson(request, { connections: result.connections });
    } catch (error) {
      return privateFailure(request, error);
    }
  }
});
