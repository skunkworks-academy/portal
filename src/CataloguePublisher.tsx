import {useState} from "react"
import {catalogueRelease} from "./api"
export function CataloguePublisher({auth,onExit}:{auth:Parameters<typeof catalogueRelease>[0];onExit:()=>void}){
 const [batch,setBatch]=useState<Awaited<ReturnType<typeof catalogueRelease>>>()
 const [message,setMessage]=useState("Preview the approved Microsoft courses before publishing.")
 const [busy,setBusy]=useState(false)
 async function run(write:boolean){
  if(busy||write&&!batch?.version)return
  setBusy(true)
  setBatch(undefined)
  setMessage(write?"Publishing and verifying…":"Reading Dataverse…")
  try{
   const data=await catalogueRelease(auth,write?batch?.version:undefined)
   if(!data.id||!data.version||data.results.length!==4||new Set(data.results.map(r=>r.code)).size!==4)throw Error()
   setBatch(data)
   setMessage(data.results.every(r=>r.status==="verified")?"All four records verified in Dataverse.":"Review each status. Only absent records can be created.")
  }catch{
   setMessage("Could not verify the batch. Check publisher access and service configuration. Preview again before retrying.")
  }finally{setBusy(false)}
 }
 return <main className="portal-main" id="main"><h1>Microsoft catalogue release</h1>
 <button onClick={onExit} disabled={busy}>Sign out</button>
 <p role="status">{message}</p>
 <button className="primary-action" disabled={busy} onClick={()=>void run(false)}>Preview courses</button>
 {batch&&<section><ul>{batch.results.map(r=><li key={r.code}><strong>{r.code}</strong> {r.title} · {r.days} days · {r.status}</li>)}</ul>
 <p>Reference {batch.id}</p>
 <button className="primary-action" disabled={busy||!batch.results.some(r=>r.status==="absent")||batch.results.some(r=>!["absent","verified"].includes(r.status))} onClick={()=>void run(true)}>Publish missing courses</button></section>}
 </main>
}