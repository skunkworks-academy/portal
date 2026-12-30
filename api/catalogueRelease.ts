import { app } from '@azure/functions'
import { ClientSecretCredential } from '@azure/identity'
import { requireUser, hasPortalRole } from './auth.js'
import { HttpError } from './http.js'
import { batch, version } from './catalogueBatch.mjs'

const allowedOrigins=new Set(['https://portal.skunkworksacademy.com','https://publish.skunkworksacademy.com'])
const dataverseTenant='972e8de4-e365-43a3-99ec-c86a0cc249e8'
const guid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
app.http('academyCatalogueRelease',{
 route:'release',authLevel:'anonymous',methods:['GET','POST','OPTIONS'],
 async handler(req,ctx){
  const origin=req.headers.get('origin')??''
  const headers={'Vary':'Origin','Access-Control-Allow-Headers':'Authorization','Access-Control-Allow-Methods':'GET,OPTIONS','Cache-Control':'no-store','Allow':'GET, OPTIONS'}
  const id=ctx.invocationId
  const reply=(status:number)=>({status,headers,jsonBody:{id}})
  if(!allowedOrigins.has(origin))return reply(403)
  Object.assign(headers,{'Access-Control-Allow-Origin':origin})
  if(req.method==='OPTIONS')return {status:204,headers}
  if(req.method!=='GET')return reply(405)
  try{
   const actor=await requireUser(req)
   if(!actor.directoryObjectId||!hasPortalRole(actor,['Academy.Publisher']))return reply(403)
   const env=process.env
   const clientId=env.ACADEMY_PREVIEW_DATAVERSE_CLIENT_ID
   const secret=env.ACADEMY_PREVIEW_DATAVERSE_CLIENT_SECRET
   if(env.ACADEMY_PREVIEW_DATAVERSE_TENANT_ID!==dataverseTenant||!clientId||!guid.test(clientId)||!secret||secret.startsWith('@Microsoft.KeyVault('))return reply(503)
   ctx.log({id,actor:actor.directoryObjectId,version,event:'read-only preview'})
   const identity=new ClientSecretCredential(dataverseTenant,clientId,secret)
   const token=await identity.getToken('https://sw.crm14.dynamics.com/.default')
   if(!token)return reply(503)
   const results=await batch(token.token)
   ctx.log({id,version,results:results.map(r=>[r.code,r.status])})
   return {status:200,headers,jsonBody:{id,version,publicationEnabled:false,results}}
  }catch(e){
   ctx.error({id,event:'release preview incomplete'})
   return reply(e instanceof HttpError?e.status:503)
  }
 }
})
