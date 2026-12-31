import { DefaultAzureCredential } from "@azure/identity";
import { hasPortalRole, type Principal } from "./auth.js";
import { HttpError } from "./http.js";
import { LmsService, type LmsContext, type LmsRole } from "./lmsDomain.js";
import { CosmosLmsStore } from "./lmsCosmosStore.js";
import { ownLearnerContext } from "./learnerCapability.js";
import { requireAcademyLearnerMembership, requireAcademyLearnerProvisioning } from "./academyLearnerMembership.js";

const credential = new DefaultAzureCredential();

function scopedStore() {
  const endpoint = process.env.LMS_COSMOS_ENDPOINT;
  const database = process.env.LMS_COSMOS_DATABASE;
  const container = process.env.LMS_COSMOS_CONTAINER;
  if (!endpoint || !database || !container) throw new HttpError(503, "LMS storage is not configured.");
  return new CosmosLmsStore(endpoint, database, container, async () =>
    (await credential.getToken("https://cosmos.azure.com/.default")).token);
}

export function lmsContextForPrincipal(principal: Principal): LmsContext {
  const home = process.env.ENTRA_TENANT_ID ?? "338a8916-80d9-467c-a94a-7f61d04ef7d5";
  const membership = requireAcademyLearnerMembership(principal, home, "LMS organization membership not provisioned.");
  const organizationId = process.env.LMS_HOME_ORGANIZATION_ID;
  if (!organizationId) throw new HttpError(503, "LMS organization is not configured.");
  let role: LmsRole = "student";
  if (membership === "home" && hasPortalRole(principal, ["Portal.Staff", "Portal.Admin"])) role = "staff";
  else if (membership === "home" && hasPortalRole(principal, ["Portal.Instructor"])) role = "instructor";
  return { principal, organizationId, role };
}

export async function withLmsPrincipal<T>(
  principal: Principal,
  action: (lms: LmsService, context: LmsContext) => Promise<T>,
  purpose: "management" | "learner" = "management"
): Promise<T> {
  const context = lmsContextForPrincipal(principal);
  const scoped = purpose === "learner" ? ownLearnerContext(context) : context;
  const store = scopedStore();
  const home = process.env.ENTRA_TENANT_ID ?? "338a8916-80d9-467c-a94a-7f61d04ef7d5";
  await requireAcademyLearnerProvisioning(store, context.organizationId, principal, home);
  return action(new LmsService(store), scoped);
}
