import { app } from "@azure/functions";
import { ManagedIdentityCredential } from "@azure/identity";
import { requireUser, hasPortalRole } from "./auth.js";
import { corsHeaders, failure, HttpError, json } from "./http.js";

const guid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const denied = () => new HttpError(403, "Approved partner membership required.");

// Only the internal approval service may write approval and membership fields.
export async function partnerScope(person: Awaited<ReturnType<typeof requireUser>>) {
  const oid = person.directoryObjectId;
  if (!hasPortalRole(person, ["Portal.Partner"]) || !oid || !guid.test(oid) || !person.tenantId || !guid.test(person.tenantId)) throw denied();
  const origin = process.env.PARTNER_DATAVERSE_URL;
  const client = process.env.PARTNER_READER_CLIENT_ID;
  if (!origin || !/^https:\/\/[a-z0-9-]+\.crm[0-9]*\.dynamics\.com$/.test(origin) || !client || !guid.test(client))
    throw new Error("Partner storage unavailable");
  const token = await new ManagedIdentityCredential({clientId: client}).getToken(origin + "/.default");
  const url = new URL("/api/data/v9.2/sw_partnermemberships",origin);
  url.searchParams.set("$filter", "statecode eq 0 and sw_active eq true and sw_tenantid eq '" + person.tenantId + "' and sw_objectid eq '" + oid + "'");
  url.searchParams.set("$select","sw_partnermembershipid");
  url.searchParams.set("$expand","sw_Organisation($select=sw_partnerid,sw_name,sw_approved,sw_approvalid,statecode)");
  url.searchParams.set("$top","2");
  const response = await fetch(url,{headers:{Authorization:"Bearer "+token.token,Accept:"application/json","Cache-Control":"no-store"},redirect:"error",signal:AbortSignal.timeout(8000)});
  if (!response.ok) throw new Error("Partner lookup unavailable");
  const record = (value: unknown): value is Record<string, unknown> =>
    !!value && typeof value === "object" && !Array.isArray(value);
  const data: unknown = await response.json();
  if (!record(data)) throw denied();
  if (!Array.isArray(data.value) || data.value.length !== 1 || data["@odata.nextLink"]) throw denied();
  const membership: unknown = data.value[0];
  if (!record(membership)) throw denied();
  const org = membership.sw_Organisation;
  if (!record(org) || typeof org.sw_partnerid !== "string" || org.statecode !== 0 || org.sw_approved !== true || !guid.test(org.sw_partnerid) ||
      typeof org.sw_approvalid !== "string" || !org.sw_approvalid.trim()) throw denied();
  return {organisationId:String(org.sw_partnerid), name:typeof org.sw_name === "string" ? org.sw_name : ""};
}

app.http("partnerAccess", {
  methods:["GET","OPTIONS"], route:"partner/access", authLevel:"anonymous",
  handler: async request => {
    const headers = {...corsHeaders(request),"Cache-Control":"private, no-store"};
    if (request.method === "OPTIONS") return {status:204,headers};
    try {
      const scope = await partnerScope(await requireUser(request));
      return {...json(request,{organisation:scope.name}),headers:{...headers,"Content-Type":"application/json"}};
    } catch (err) {
      const error = err instanceof HttpError ? err : new HttpError(503,"Partner access unavailable.");
      return {...failure(request,error),headers};
    }
  }
});
