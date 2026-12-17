import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
const path=fileURLToPath(new URL("../docs/open-issue-acceptance.json",import.meta.url));
export function validateManifest(data) {
  const problems=[];
  if (data?.schema!=="skunkworks-academy/open-issue-acceptance/v1") problems.push("Wrong manifest schema");
  const allowed=new Set(["skunkworks-academy/portal","skunkworks-academy/jobs"]);
  if (!Array.isArray(data?.repositories) ||
      allowed.size !== new Set(data.repositories).size ||
      data.repositories.some(repo=>!allowed.has(repo)) ||
      [...allowed].some(repo=>!data.repositories.includes(repo))) {
    problems.push("Repository coverage must include Portal and Jobs exactly once");
  }
  if (!Array.isArray(data?.issues)) return ["Missing issue array"];
  const seen=new Set();
  for(const item of data.issues){
    if(!allowed.has(item?.repository)||!Number.isInteger(item.number)||item.number<1) problems.push("Invalid issue reference");
    const ref=item.repository+"#"+item.number;
    if(seen.has(ref)) problems.push("Duplicate issue reference "+ref);
    seen.add(ref);
    if(typeof item.summary!=="string"||item.summary.length<12)problems.push("Missing summary for "+ref);
    if(!/^[a-z0-9-]{15,}$/.test(item.gate??""))problems.push("Missing acceptance gate for "+ref);
    if(item.closure!=="evidence-required")problems.push("Never declare closure without verified acceptance: "+ref);
  }
  return problems;
}
async function openIssues(fetcher,repo){
  const issues=[];
  for(let page=1;page<=10;page++){
    const response=await fetcher("https://api.github.com/repos/"+repo+"/issues?state=open&per_page=100&page="+page,{
      headers: {Accept:"application/vnd.github+json"},redirect:"error",signal:AbortSignal.timeout(15000)
    });
    if(!response.ok)throw Error("GitHub issues request failed for "+repo+" with HTTP "+response.status);
    const batch=await response.json();
    if(!Array.isArray(batch))throw Error("Invalid GitHub response for "+repo);
    issues.push(...batch.filter(item=>!item.pull_request).map(item=>({repository:repo,number:item.number})));
    if(batch.length<100)break;
    if(page===10)throw Error("Issue pagination exceeded audit bounds.");
  }
  return issues;
}
export async function auditOpenIssues(data,fetcher=fetch){
  const errors=validateManifest(data);
  if(errors.length)throw Error(errors.join("; "));
  const found=(await Promise.all(data.repositories.map(repo=>openIssues(fetcher,repo)))).flat();
  const covered=new Set(data.issues.map(x=>x.repository+"#"+x.number));
  const current=new Set(found.map(x=>x.repository+"#"+x.number));
  return {
    schema:"skunkworks-academy/open-issue-audit/v1",
    openCount:current.size,trackedCount:data.issues.length,
    unmapped:[...current].filter(x=>!covered.has(x)).sort(),
    historical:[...covered].filter(x=>!current.has(x)).sort(),
    // No issue body, personal data or credentials are collected or exported.
    outstanding:[...current].sort()
  };
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===fileURLToPath(new URL("file://"+process.argv[1]))){
  const data=JSON.parse(readFileSync(path,"utf8"));
  const errors=validateManifest(data);
  if(errors.length){console.error(errors.join("\n"));process.exitCode=1;}
  else if(process.argv.includes("--live")){
    try{
      const report=await auditOpenIssues(data);
      console.log(JSON.stringify(report));
      if(report.unmapped.length){console.warn("::warning::New open Academy issues require acceptance mapping: "+report.unmapped.join(", "));}
      if(report.historical.length){console.log("::notice::Review closed issues for actual acceptance: "+report.historical.join(", "));}
    }catch(e){console.error("Issue audit unavailable: "+(e instanceof Error?e.message:"unknown"));process.exitCode=1;}
  }else console.log("Validated "+data.issues.length+" tracked issue acceptance gates");
}
