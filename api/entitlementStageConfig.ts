const guid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const productionApi = "e22672ae-61a6-434e-b135-3360557819ec";
const stagingOrigins = new Set([
  "https://portal-identity-staging.skunkworksacademy.com",
  "https://jobs-identity-staging.skunkworksacademy.com"
]);

export function validateEntitlementStageConfig(env: NodeJS.ProcessEnv) {
  const ids = ["API_CLIENT_ID", "ENTRA_TENANT_ID", "GRAPH_TENANT_ID", "ENTITLEMENT_STAGE_GRAPH_CLIENT_ID"];
  const validIds = ids.every(key => guid.test(env[key] ?? ""));
  const audience = env.API_CLIENT_ID?.toLowerCase();
  const graphId = env.ENTITLEMENT_STAGE_GRAPH_CLIENT_ID?.toLowerCase();
  const origins = (env.ALLOWED_ORIGINS ?? "").split(",").map(value => value.trim());
  if (env.ENTITLEMENT_STAGE_ONLY !== "true" || !validIds ||
      audience === productionApi || graphId === productionApi || graphId === audience ||
      !env.ENTITLEMENT_STAGE_GRAPH_CLIENT_SECRET || env.API_CLIENT_SECRET ||
      env.SHAREPOINT_HOSTNAME !== "skunkworksacademy.sharepoint.com" ||
      env.SHAREPOINT_SITE_PATH !== "/sites/InstructorPortal" ||
      !origins.every(origin => stagingOrigins.has(origin))) {
    throw new Error("Read-only entitlement staging requires explicit isolated authentication and data configuration.");
  }
}

/** Refuse Graph mutations, credentials in URLs, and off-origin redirects. */
export function assertReadOnlyGraph(url: string, init: RequestInit) {
  const target = new URL(url);
  if ((init.method ?? "GET").toUpperCase() !== "GET" || init.body != null ||
      target.origin !== "https://graph.microsoft.com" || !target.pathname.startsWith("/v1.0/") ||
      target.username || target.password) {
    throw new Error("Read-only entitlement staging refused a Graph request.");
  }
}
