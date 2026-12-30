import {createHash} from 'node:crypto'
const org='https://sw.crm14.dynamics.com'
const table=org+'/api/data/v9.2/sw_academycourses'
export const courses=[
 ['AZ-040T00','Automate Administration with PowerShell',5],
 ['MD-102T00','Manage and secure Microsoft 365 endpoints by using Intune',5],
 ['MB-310T00-A','Manage Financial Operations with Dynamics 365 Finance',4],
 ['MB-800T00-A','Manage business solutions with Microsoft Dynamics 365 Business Central',5]
].map(([code,title,days])=>({code,title,days,vendor:'microsoft'}))
export const version=createHash('sha256').update(JSON.stringify(courses)).digest('hex')
export function validateSchema(meta,title,days){
 const expected={sw_code:'String',sw_vendorkey:'String',sw_ispublished:'Boolean',[title]:'String',[days]:'Integer'}
 if(![title,days].every(x=>/^sw_[a-z][a-z0-9_]*$/.test(x||''))||Object.keys(expected).length!==5||
 meta.EntitySetName!=='sw_academycourses'||!meta.Keys?.some(k=>k.EntityKeyIndexStatus==='Active'&&[...k.KeyAttributes].sort().join(',')==='sw_code,sw_vendorkey')||
 !Object.entries(expected).every(([key,type])=>meta.Attributes.some(a=>a.LogicalName===key&&a.AttributeType===type&&a.IsValidForCreate===true)))throw Error('schema')
}
export async function batch(token,write,title,days){
 const headers={Authorization:'Bearer '+token,Accept:'application/json','Content-Type':'application/json'}
 async function request(url,options={}){
  const r=await fetch(url,{headers,redirect:'error',signal:AbortSignal.timeout(8000),...options})
  if(!r.ok)throw Error('Dataverse '+r.status)
  return r.status===204?null:r.json()
 }
 validateSchema(await request(org+"/api/data/v9.2/EntityDefinitions(LogicalName='sw_academycourse')?$select=EntitySetName&$expand=Keys($select=KeyAttributes,EntityKeyIndexStatus),Attributes($select=LogicalName,AttributeType,IsValidForCreate)"),title,days)
 async function inspect(c){
  const row={sw_code:c.code,sw_vendorkey:c.vendor,[title]:c.title,[days]:c.days,sw_ispublished:true}
  const filter="sw_vendorkey eq 'microsoft' and sw_code eq '"+c.code+"'"
  const rows=(await request(table+'?'+new URLSearchParams({'$filter':filter,'$select':Object.keys(row).join(','),'$top':'2'}))).value
  const status=!rows.length?'absent':rows.length===1&&Object.entries(row).every(([k,v])=>rows[0][k]===v)?'verified':'conflict'
  return {...c,status,row}
 }
 const preview=await Promise.all(courses.map(inspect))
 if(write&&!preview.some(c=>c.status==='conflict')){
  for(const c of preview.filter(c=>c.status==='absent')){
   await request(table+"(sw_vendorkey='microsoft',sw_code='"+c.code+"')",{method:'PATCH',headers:{...headers,'If-None-Match':'*'},body:JSON.stringify(c.row)})
  }
  return Promise.all(courses.map(inspect))
 }
 return preview
}
