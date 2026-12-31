// Optional independent scheduler. Runs on Cron only (no public HTTP route).
// Token is a secret scoped exclusively to UnderTag Actions: write.
const api='https://api.github.com/repos/MattKHering/UnderTag/actions/workflows/undertag.yml';
const active=new Set(['queued','in_progress','waiting','requested','pending']);
export async function recover(env,fetcher=fetch,now=Date.now()){
  if(!env.UNDERTAG_ACTIONS_TOKEN)return 'secret missing'; // fail closed
  const headers={Authorization:'Bearer '+env.UNDERTAG_ACTIONS_TOKEN,Accept:'application/vnd.github+json','User-Agent':'UnderTag-scheduler','X-GitHub-Api-Version':'2026-03-10'};
  const response=await fetcher(api+'/runs?branch=main&per_page=5',{headers,redirect:'error',signal:AbortSignal.timeout(15000)});
  if(!response.ok)return 'run status unavailable: '+response.status;
  const {workflow_runs:runs}=await response.json();
  if(!Array.isArray(runs))return 'invalid run status';
  if(runs.some(r=>active.has(r.status)))return 'already running';
  const latest=Math.max(0,...runs.map(r=>Date.parse(r.run_started_at||r.created_at)||0));
  if(now-latest<5*60000)return 'recent run';
  const result=await fetcher(api+'/dispatches',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({ref:'main'}),redirect:'error',signal:AbortSignal.timeout(15000)});
  return result.ok?'dispatch accepted':'dispatch rejected: '+result.status;
}
export default {async scheduled(_event,env,ctx){ctx.waitUntil(recover(env).then(result=>console.log(result)).catch(()=>console.log('scheduler request failed')));}};
