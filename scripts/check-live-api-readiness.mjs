import { pathToFileURL } from "node:url";
export const PUBLIC_API = "https://api.skunkworksacademy.com/api";
export const AZURE_API = "https://skunkworks-academy-portal-api-za.azurewebsites.net/api";
export const MAX_ATTEMPTS = 24;
const delay = ms => new Promise(resolve => setTimeout(resolve,ms));

async function request(fetcher,url){
  try {
    return await fetcher(url,{
      method:"GET",redirect:"error",cache:"no-store",
      headers:{Accept:"application/json"},
      signal:AbortSignal.timeout(15000)
    });
  } catch { return null; }
}
export async function isHealthy(fetcher=fetch) {
  const reply=await request(fetcher,PUBLIC_API+"/health");
  if(!reply || reply.status!==200)return false;
  try {
    const body=await reply.text();
    if(body.length>16384)return false;
    const health=JSON.parse(body);
    return health && typeof health==="object" && health.ok===true;
  } catch { return false; }
}
export async function isCheckoutAvailable(fetcher=fetch) {
  for(const origin of [PUBLIC_API,AZURE_API]){
    const reply=await request(fetcher,origin+"/checkout/plans");
    if(!reply || reply.status!==200)continue;
    try{
      const body=await reply.text();
      if (body.length > 16384) continue;
      const data = JSON.parse(body);
      if (Array.isArray(data) && data.some(plan =>
        plan && typeof plan === "object" && plan.id === "starter-monthly" &&
        plan.entitlement === "academy.starter")) return true;
    }catch {/* missing/invalid body is not success */}
  }
  return false;
}
/** Temporary 404/503 during rolling deployment is recoverable; persistent
 * errors always fail. No response bodies, tokens or profile data are logged. */
export async function verifyWithRetries(check,{attempts=MAX_ATTEMPTS,sleep=delay,waitMs=5000}={}) {
  if(!Number.isSafeInteger(attempts)||attempts<1||attempts>MAX_ATTEMPTS)throw Error("Invalid retry bound");
  for(let i=1;i<=attempts;i++){
    if(await check())return {ok:true,attempts:i};
    if(i<attempts)await sleep(waitMs);
  }
  return {ok:false,attempts};
}
export async function checkLiveApi(fetcher=fetch,opts={}){
  const health=await verifyWithRetries(()=>isHealthy(fetcher),opts);
  const plans=await verifyWithRetries(()=>isCheckoutAvailable(fetcher),opts);
  return {health,plans,ok:health.ok&&plans.ok};
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  const result=await checkLiveApi();
  console.log(JSON.stringify(result));
  if(!result.ok){
    console.error("::error::Live Portal health or approved checkout plans remained unavailable after bounded retry.");
    process.exitCode=1;
  }
}
