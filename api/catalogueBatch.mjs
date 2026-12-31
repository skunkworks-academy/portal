import {createHash} from 'node:crypto'
const org='https://sw.crm14.dynamics.com'
const table=org+'/api/data/v9.2/sw_academycourses'
export const courses=[
 ['AZ-040T00','Automate Administration with PowerShell'],
 ['MD-102T00','Manage and secure Microsoft 365 endpoints by using Intune'],
 ['MB-310T00-A','Manage Financial Operations with Dynamics 365 Finance'],
 ['MB-800T00-A','Manage business solutions with Microsoft Dynamics 365 Business Central']
].map(([code,expectedTitle])=>({code,expectedTitle,vendor:'microsoft'}))
export const version=createHash('sha256').update(JSON.stringify(courses)).digest('hex')
const expected={sw_code:'String',sw_vendorkey:'String',sw_ispublished:'Boolean',sw_name:'String',sw_sourcekey:'String'}
export function validateSchema(meta){
 if(meta.EntitySetName!=='sw_academycourses'||!meta.Keys?.some(k=>k.EntityKeyIndexStatus==='Active'&&k.KeyAttributes?.length===1&&k.KeyAttributes[0]==='sw_sourcekey')||
 !Object.entries(expected).every(([key,type])=>meta.Attributes?.some(a=>a.LogicalName===key&&a.AttributeType===type&&a.IsValidForRead===true)))throw Error('schema')
}
export async function batch(token){
 const headers={Authorization:'Bearer '+token,Accept:'application/json'}
 async function request(url){
  const r=await fetch(url,{method:'GET',headers,redirect:'error',signal:AbortSignal.timeout(8000)})
  if(!r.ok)throw Error('Dataverse '+r.status)
  return r.json()
 }
 validateSchema(await request(org+"/api/data/v9.2/EntityDefinitions(LogicalName='sw_academycourse')?$select=EntitySetName&$expand=Keys($select=KeyAttributes,EntityKeyIndexStatus),Attributes($select=LogicalName,AttributeType,IsValidForRead)"))
 return Promise.all(courses.map(async c=>{
  const filter="sw_vendorkey eq 'microsoft' and sw_code eq '"+c.code+"'"
  const result=await request(table+'?'+new URLSearchParams({'$filter':filter,'$select':Object.keys(expected).join(','),'$top':'2'}))
  if(!Array.isArray(result.value))throw Error('invalid Dataverse response')
  const rows=result.value
  const row=rows.length===1&&!result['@odata.nextLink']?rows[0]:null
  const status=!rows.length&&!result['@odata.nextLink']?'absent':row&&row.sw_code===c.code&&row.sw_vendorkey===c.vendor&&row.sw_name===c.expectedTitle&&row.sw_ispublished===true&&typeof row.sw_sourcekey==='string'&&row.sw_sourcekey.trim()?'verified':'conflict'
  return {...c,title:row?.sw_name??null,days:null,published:typeof row?.sw_ispublished==='boolean'?row.sw_ispublished:null,status}
 }))
}
