import {writeFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';

import {liveProviders as sources} from '../worker/live-api.js';
import {httpError,waitSeconds} from '../worker/scan-policy.js';
export {giveaways,coupons,usefulDeals,scoopDeals} from '../worker/live-api.js';
// One bounded request per eligible provider. Do not crawl or follow redirects to new hosts.
export const intervals={GamerPower:5*60000,'Actually Useful Deals':5*60000,DiscountsPlease:30*60000,Scoopdeals:30*60000};
const priorOrigin='https://mattkhering.github.io/UnderTag/';
async function fetchJson(src,fetcher){
  const response=await fetcher(src.url,{headers:{Accept:'application/json','User-Agent':'UnderTag/1.0 (public deal feed reader)'},redirect:'follow',signal:AbortSignal.timeout(20000)});
  if(!response.ok)throw httpError(response);
  if(response.url&&new URL(response.url).hostname.replace(/^www\./,'')!==new URL(src.url).hostname.replace(/^www\./,''))throw Error('Unexpected redirect');
  const reader=response.body?.getReader();
  if(!reader)throw Error('Empty response body');
  const buffers=[];let size=0;
  for(;;){
    const {done,value}=await reader.read();if(done)break;
    size+=value.byteLength;
    if(size>8*1024*1024){await reader.cancel();throw Error('Response too large');}
    buffers.push(Buffer.from(value));
  }
  try{return JSON.parse(Buffer.concat(buffers).toString('utf8'));}catch{throw Error('Invalid JSON');}
}
// Reuse only a recently published, correctly shaped snapshot from our own Pages site.
// Keep original checked timestamps; republishing is not a new provider observation.
export async function readPublished(fetcher=fetch){
  for(const path of ['live-feeds.json','deals.json']){
    try{
      const raw=await fetchJson({url:priorOrigin+path},fetcher);
      const snapshot=path==='deals.json'?raw.currentOffers:raw;
      if(snapshot?.version===1&&Array.isArray(snapshot.sources))return snapshot;
    }catch{}
  }
  return null;
}
function reusable(src,previous,now){
  if(previous?.version!==1||!Array.isArray(previous.sources))return null;
  const prior=previous.sources.find(s=>s?.name===src.name);
  if(!prior||prior.home!==src.home||!Number.isFinite(prior.checked)||prior.checked>now||now-prior.checked>=1000*waitSeconds(intervals[src.name]/1000,prior.state==='error'?prior.error||'Request failed':''))return null;
  if(!['ok','error','empty'].includes(prior.state)||!Array.isArray(prior.rows)||prior.rows.length!==prior.count||prior.rows.length>1500)return null;
  if((prior.state==='ok')!==Boolean(prior.count))return null;
  return prior;
}
export async function scan(fetcher=fetch,{previous=null,now=Date.now()}={}){
  const results=await Promise.all(sources.map(async(src)=>{
    const cached=reusable(src,previous,now);
    if(cached)return cached;
    const checked=now;
    try{
      const raw=await fetchJson(src,fetcher),rows=src.parse(raw);
      return {name:src.name,home:src.home,checked,state:rows.length?'ok':'empty',count:rows.length,rows};
    }catch(e){
      const message=String(e.message||'');
      return {name:src.name,home:src.home,checked,state:'error',count:0,rows:[],error:/^(HTTP \d{3}(?: · Retry after \d+s)?|Unexpected response format|Unexpected redirect|Empty response body|Response too large|Invalid JSON)$/.test(message)?message:'Request failed'};
    }
  }));
  return {version:1,generated:Date.now(),sources:results};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const previous=process.argv.includes('--reuse-published')?await readPublished():null;
  const snapshot=await scan(fetch,{previous});
  console.table(snapshot.sources.map(({name,state,count,error,checked})=>({name,state,count,error,checked:new Date(checked).toISOString()})));
  await writeFile(process.argv[2]||'live-feeds.json',JSON.stringify(snapshot)+'\n');
}
