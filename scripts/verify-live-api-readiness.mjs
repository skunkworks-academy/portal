import test from "node:test";
import assert from "node:assert/strict";
import { PUBLIC_API,AZURE_API,MAX_ATTEMPTS,isHealthy,isCheckoutAvailable,verifyWithRetries,checkLiveApi } from "./check-live-api-readiness.mjs";
const health=Response.json({ok:true});
const plans=()=>Response.json([{id:"starter-monthly",entitlement:"academy.starter"}]);
const fail=(code=404)=>new Response("not yet registered",{status:code});
const fixtures=(sequence)=>{
  const seen=[];
  const fetcher=async(url,options)=>{
    assert.ok([PUBLIC_API+"/health",PUBLIC_API+"/checkout/plans",AZURE_API+"/checkout/plans"].includes(url));
    assert.equal(options.method,"GET");
    assert.equal(options.redirect,"error");
    assert.equal(options.cache,"no-store");
    seen.push(url);
    return sequence(url,seen.length);
  };
  return {fetcher,seen};
};
test("health requires successful body, not just HTTP 200",async()=>{
  assert.equal(await isHealthy(async()=>Response.json({ok:false})),false);
  assert.equal(await isHealthy(async()=>fail()),false);
  assert.equal(await isHealthy(async()=>Response.json({ok:true})),true);
});
test("checkout succeeds with either pinned host and known plan ID",async()=>{
  const {fetcher,seen}=fixtures(url=>url.startsWith(PUBLIC_API)?fail():plans);
  assert.equal(await isCheckoutAvailable(fetcher),true);
  assert.deepEqual(seen,[PUBLIC_API+"/checkout/plans",AZURE_API+"/checkout/plans"]);
  assert.equal(await isCheckoutAvailable(async()=>Response.json([])),false);
  assert.equal(await isCheckoutAvailable(async()=>Response.json({message:"starter-monthly"})),false);
  assert.equal(await isCheckoutAvailable(async()=>Response.json([{id:"starter-monthly",entitlement:"not-authorised"}])),false);
});
test("allows a bounded rolling-deployment recovery without weakening the final gate",async()=>{
  let count=0;
  const result=await verifyWithRetries(async()=>++count>=3,{attempts:5,sleep:async()=>{}});
  assert.deepEqual(result,{ok:true,attempts:3});
  assert.equal(count,3);
  assert.deepEqual(await verifyWithRetries(async()=>false,{attempts:4,sleep:async()=>{}}),{ok:false,attempts:4});
  await assert.rejects(()=>verifyWithRetries(async()=>true,{attempts:MAX_ATTEMPTS+1}));
});
test("run fails for persistent unregistered production routes",async()=>{
  const {fetcher}=fixtures(()=>fail());
  const result=await checkLiveApi(fetcher,{attempts:2,sleep:async()=>{}});
  assert.equal(result.ok,false);
  assert.equal(result.health.ok,false);
  assert.equal(result.plans.ok,false);
});
test("transient health 404 then success and one valid Azure plans origin",async()=>{
  let calls=0;
  const {fetcher}=fixtures(url=>{
    if(url.endsWith("/health"))return ++calls>=3?Response.json({ok:true}):fail(404);
    return url.startsWith(PUBLIC_API)?fail(503) :plans();
  });
  const result=await checkLiveApi(fetcher,{attempts:5,sleep:async()=>{}});
  assert.equal(result.ok,true);
  assert.deepEqual(result.health,{ok:true,attempts:3});
  assert.equal(result.plans.ok,true);
});
