import {writeFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';

import {liveProviders as sources} from '../worker/live-api.js';
export {giveaways,coupons,usefulDeals,scoopDeals} from '../worker/live-api.js';
// One bounded request per provider per scheduled run. Do not crawl or follow redirects to new hosts.
async function fetchJson(src,fetcher){
  const response=await fetcher(src.url,{headers:{Accept:'application/json','User-Agent':'UnderTag/1.0 (public deal feed reader)'},redirect:'follow',signal:AbortSignal.timeout(20000)});
  if(!response.ok)throw Error('HTTP '+response.status);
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
export async function scan(fetcher=fetch){
  const results=await Promise.all(sources.map(async(src)=>{
    const checked=Date.now();
    try{
      const raw=await fetchJson(src,fetcher),rows=src.parse(raw);
      return {name:src.name,home:src.home,checked,state:rows.length?'ok':'empty',count:rows.length,rows};
    }catch(e){
      const message=String(e.message||'');
      return {name:src.name,home:src.home,checked,state:'error',count:0,rows:[],error:/^(HTTP \d{3}|Unexpected response format|Unexpected redirect|Empty response body|Response too large|Invalid JSON)$/.test(message)?message:'Request failed'};
    }
  }));
  return {version:1,generated:Date.now(),sources:results};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const snapshot=await scan();
  console.table(snapshot.sources.map(({name,state,count,error})=>({name,state,count,error})));
  await writeFile(process.argv[2]||'live-feeds.json',JSON.stringify(snapshot)+'\n');
}
