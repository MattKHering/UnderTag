import {writeFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';

const safeUrl=(value,hosts)=>{
  try {
    const u=new URL(value);
    return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&(!hosts||hosts.includes(u.hostname))?value:null;
  } catch {return null;}
};
const txt=(v,max=300)=>typeof v==='string'&&v.length<=max?v.trim():'';
const money=(v)=>typeof v==='number'&&Number.isFinite(v)&&v>=0?v:null;
const date=(value)=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}(T.*)?$/.test(value)&&Number.isFinite(Date.parse(value))?value:null;
const dedup=rows=>[...new Map(rows.filter(Boolean).map(i=>[i.id,i])).values()];
function items(value,key){
  const rows=key?value?.[key]:value;
  if(!Array.isArray(rows))throw Error('Unexpected response format');
  return rows;
}
function base(id,title,url,hosts){
  if(typeof id!=='string'&&typeof id!=='number')return null;
  title=txt(title,450);url=safeUrl(url,hosts);
  return title&&url&&String(id).trim()?{id:String(id).slice(0,160),title,url}:null;
}
export function giveaways(data){
  return dedup(items(data).slice(0,100).map(x=>{
    if(x?.status!=='Active'||x?.type!=='Game')return null;
    const b=base(x.id,x.title,x.gamerpower_url,['www.gamerpower.com','gamerpower.com']);
    return b&&{...b,kind:'giveaway',price:'Free giveaway',worth:txt(x.worth,60),merchant:txt(x.platforms,160),checked:date(x.published_date?.replace(' ','T')),expiryText:txt(x.end_date,60)};
  }));
}
export function coupons(data, now=Date.now()){
  return dedup(items(data,'offers').map(x=>{
    if(!x||typeof x!=='object')return null;
    const b=base(x.id,x.saving,x.share_url,['www.discountsplease.com','discountsplease.com']);
    const merchant=txt(x.merchant,160),terms=txt(x.terms,8000),code=txt(x.code,200),evidence=safeUrl(x.source_url),expiry=date(x.active_before),expiryText=txt(x.expires,100);
    if(!b||!merchant||!terms||!evidence||!txt(x.source_type,60)||(x.active_before!=null&&!expiry)||(expiry&&Date.parse(expiry)<=now)||(x.code!=null&&!code))return null;
    return {...b,kind:'coupon',merchant,terms,code,expiry,expiryText,checked:date(x.checked),evidence,evidenceType:txt(x.source_type,60),category:txt(x.category,80)};
  })).sort((a,b)=>(b.checked||'').localeCompare(a.checked||'')).slice(0,1500);
}
export function usefulDeals(data){
  const display=(details)=>details?.currency==='USD'&&money(details.amount)!==null?new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(details.amount):'';
  return dedup(items(data,'deals').slice(0,24).map(x=>{
    if(!x||typeof x!=='object')return null;
    const b=base(x.id,x.title,x.url,['www.actuallyusefuldeals.com','actuallyusefuldeals.com']);
    return b&&{...b,kind:'deal',price:display(x.price_details)||txt(x.price,100),reference:display(x.typical_price_details)||txt(x.typical_price,100),merchant:txt(x.merchant,160),terms:txt(x.savings?.conditions,1000),discount:txt(x.discount,130),checked:date(x.savings?.checked_on)||date(x.updated_at),expiryText:txt(x.expiration,180)};
  }));
}
export function scoopDeals(data){
  const rows=Array.isArray(data)?data:[data?.deals,data?.items,data?.results,data?.data].find(Array.isArray);
  if(!rows)throw Error('Unexpected response format');
  return dedup(rows.slice(0,24).map(x=>{
    if(!x||typeof x!=='object')return null;
    const b=base(x.id,x.title,x.deal_url||x.url||x.page_url||x.permalink,['scoopdeals.com','www.scoopdeals.com']);
    const checked=date(x.price_checked_at)||date(x.checked_at)||date(x.price_checked)||date(x.last_checked_at)||date(x.last_checked);
    // Only surface prices with the source's explicit observation timestamp.
    const price=money(x.price);
    const reference=money(x.list_price);
    if(!b||!checked||price===null)return null;
    const currency=new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'});
    return {...b,kind:'deal',price:currency.format(price),reference:reference===null?'':currency.format(reference),merchant:txt(x.store,160),checked};
  }));
}
const sources=[
 {name:'GamerPower',home:'https://www.gamerpower.com/',url:'https://www.gamerpower.com/api/giveaways?type=game',parse:giveaways},
 {name:'DiscountsPlease',home:'https://www.discountsplease.com/for-publishers',url:'https://www.discountsplease.com/publisher-offers.json',parse:coupons},
 {name:'Actually Useful Deals',home:'https://www.actuallyusefuldeals.com/',url:'https://www.actuallyusefuldeals.com/wp-json/aud/v1/deals?limit=24',parse:usefulDeals},
 {name:'Scoopdeals',home:'https://scoopdeals.com/',url:'https://scoopdeals.com/wp-json/sdh/v1/browse?category=electronics&sort=off',parse:scoopDeals}
];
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
