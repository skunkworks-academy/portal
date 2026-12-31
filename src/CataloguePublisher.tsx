import {useState} from "react"
import {catalogueRelease} from "./api"
import {PortalApiError} from "./api-error"

export function CataloguePublisher({auth,onExit}:{auth:Parameters<typeof catalogueRelease>[0];onExit:()=>void}){
 const [batch,setBatch]=useState<Awaited<ReturnType<typeof catalogueRelease>>>()
 const [message,setMessage]=useState("Preview the four Microsoft catalogue records in Dataverse. Publication is disabled.")
 const [busy,setBusy]=useState(false)
 async function run(){
  if(busy)return
  setBusy(true)
  setBatch(undefined)
  setMessage("Reading Dataverse…")
  try{
   const data=await catalogueRelease(auth)
   setBatch(data)
   const absent=data.results.filter(r=>r.status==="absent").length
   const conflicts=data.results.filter(r=>r.status==="conflict").length
   setMessage(absent||conflicts
    ? `${absent} absent, ${conflicts} requiring review. No records were changed.`
    : "All four catalogue records verified in Dataverse. No records were changed.")
  }catch(error){
   setMessage(error instanceof PortalApiError
    ? error.status===401||error.status===403
      ? "Publisher access could not be verified. Sign in with an authorised account."
      : error.status===503
        ? "The release configuration or Dataverse access is unavailable. No live records verified."
        : "The preview service returned an error. No live records verified."
    : "The live read-only preview could not be verified. No live records verified.")
  }finally{setBusy(false)}
 }
 return <main className="portal-main" id="main"><h1>Microsoft catalogue preview</h1>
 <button onClick={onExit} disabled={busy}>Sign out</button>
 <p role="status" aria-live="polite">{message}</p>
 <button className="primary-action" disabled={busy} onClick={()=>void run()}>Preview courses</button>
 <p>Read-only. Publication is disabled; no catalogue records can be created or changed here.</p>
 {batch&&<section aria-label="Dataverse preview results"><ul>{batch.results.map(r=><li key={r.code}>
 <strong>{r.code}</strong> · {r.title??(r.status==="absent"?"No matching Dataverse record":"Record title not verified")} · Duration: not recorded · {r.status}
 {r.published!==null&&<> · {r.published?"Published flag set":"Unpublished"}</>}
 </li>)}</ul><p>Reference {batch.id}</p></section>}
 </main>
}
