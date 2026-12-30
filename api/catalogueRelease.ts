import { app } from '@azure/functions'
import { ManagedIdentityCredential } from '@azure/identity'
import { requireUser, hasPortalRole } from './auth.js'
import { HttpError } from './http.js'
import { batch, version } from './catalogueBatch.mjs'

const origin='https://publish.skunkworksacademy.com'
app.http('academyCatalogueRelease',{
 route:'release',authLevel:'anonymous',methods:['GET','POST','OPTIONS'],
 async handler(req,ctx){
  const headers={'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':'Authorization,If-Match','Access-Control-Allow-Methods':'GET,POST,OPTIONS','Cache-Control':'no-store'}
  const id=ctx.invocationId
  const reply=(status:number)=>({status,headers,jsonBody:{id}})
  if(req.headers.get('origin')!==origin)return reply(403)
  if(req.method==='OPTIONS')return {status:204,headers}
  try{
   const actor=await requireUser(req)
   if(!actor.directoryObjectId||!hasPortalRole(actor,['Academy.Publisher']))return reply(403)
   const write=req.method==='POST'
   if(write&&req.headers.get('if-match')!==version)return reply(412)
   const env=process.env
   const clientId=env.ACADEMY_RELEASE_IDENTITY
   if(!clientId||!env.ACADEMY_RELEASE_TITLE||!env.ACADEMY_RELEASE_DAYS||
    (write&&env.ACADEMY_RELEASE_APPROVED_SHA!==version))return reply(503)
   ctx.log({id,actor:actor.directoryObjectId,version,write,event:'start'})
   const identity=new ManagedIdentityCredential({clientId})
   const token=await identity.getToken('https://sw.crm14.dynamics.com/.default')
   if(!token)return reply(503)
   const results=await batch(token.token,write,env.ACADEMY_RELEASE_TITLE,env.ACADEMY_RELEASE_DAYS)
   ctx.log({id,version,results:results.map(r=>[r.code,r.status])})
   return {status:200,headers,jsonBody:{id,version,results}}
  }catch(e){
   ctx.error({id,event:'release incomplete'})
   return reply(e instanceof HttpError?e.status:503)
  }
 }
})
