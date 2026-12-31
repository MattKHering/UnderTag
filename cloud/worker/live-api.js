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
    return b&&{...b,kind:'giveaway',price:'Free giveaway',worth:txt(x.worth,60),merchant:txt(x.platforms,160),checked:date(typeof x.published_date==='string'?x.published_date.replace(' ','T'):null),expiryText:txt(x.end_date,60)};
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
export const liveProviders=[
 {name:'GamerPower',home:'https://www.gamerpower.com/',url:'https://www.gamerpower.com/api/giveaways?type=game',parse:giveaways},
 {name:'DiscountsPlease',home:'https://www.discountsplease.com/for-publishers',url:'https://www.discountsplease.com/publisher-offers.json',parse:coupons},
 {name:'Actually Useful Deals',home:'https://www.actuallyusefuldeals.com/',url:'https://www.actuallyusefuldeals.com/wp-json/aud/v1/deals?limit=24',parse:usefulDeals},
 {name:'Scoopdeals',home:'https://scoopdeals.com/',url:'https://scoopdeals.com/wp-json/sdh/v1/browse?category=electronics&sort=off',parse:scoopDeals}
];

// Browser-only fallback: fetch documented public endpoints directly. CORS restrictions
// are honored. No proxies, credentials, persistence, or attempts to bypass access controls.
export async function readLiveProviders(fetcher=fetch,now=Date.now(),names=liveProviders.map(s=>s.name)){
  const sources=await Promise.all(liveProviders.filter(s=>names.includes(s.name)).map(async s=>{
    const checked=now;
    try{
      const response=await fetcher(s.url,{mode:'cors',credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',headers:{Accept:'application/json'},redirect:'follow',signal:AbortSignal.timeout(12000)});
      if(!response.ok)throw Error('HTTP '+response.status);
      if(response.url&&new URL(response.url).hostname.replace(/^www\./,'')!==new URL(s.url).hostname.replace(/^www\./,''))throw Error('Unexpected redirect');
      const reader=response.body?.getReader();
      if(!reader)throw Error('Empty response');
      const decoder=new TextDecoder();
      let bytes=0,body='';
      for(;;){
        const {done,value}=await reader.read();if(done)break;
        bytes+=value.byteLength;
        if(bytes>8*1024*1024){await reader.cancel();throw Error('Response too large');}
        body+=decoder.decode(value,{stream:true});
      }
      body+=decoder.decode();
      const rows=s.parse(JSON.parse(body));
      return {name:s.name,home:s.home,checked,state:rows.length?'ok':'empty',count:rows.length,rows};
    }catch(e){
      return {name:s.name,home:s.home,checked,state:'error',count:0,rows:[],error:'Direct browser request unavailable'};
    }
  }));
  return {version:1,generated:Date.now(),sources};
}
export function needDirectFallback(snapshot,now=Date.now()){
  if(snapshot?.version!==1||!Array.isArray(snapshot.sources))return true;
  return !snapshot.sources.some(s=>s.state==='ok'&&s.count>0&&Number.isFinite(s.checked)&&s.checked>now-2*3600000&&s.checked<=now+300000);
}

// Merge by actual provider check time, never by generated wrapper time. Failed
// CORS requests must not erase a still-valid published offer snapshot.
export function mergeLiveSnapshots(previous,next,{browser=false,now=Date.now()}={}){
  if(next?.version!==1||!Array.isArray(next.sources)||!Number.isFinite(next.generated))return previous;
  const known=new Set(liveProviders.map(s=>s.name)),rows=new Map();
  if(previous?.version===1&&Array.isArray(previous.sources))for(const s of previous.sources)if(s&&known.has(s.name))rows.set(s.name,s);
  for(const s of next.sources){
    if(!s||!known.has(s.name)||!Number.isFinite(s.checked)||s.checked>now+300000)continue;
    const old=rows.get(s.name);
    if(old?.checked>s.checked)continue;
    if(browser&&s.state==='error'&&old?.state==='ok'&&now-old.checked<7200000)continue;
    rows.set(s.name,s);
  }
  return {version:1,generated:Math.max(previous?.generated||0,next.generated),sources:[...rows.values()]};
}
export function delayedPrioritySources(snapshot,now=Date.now()){
  // Only the two lightweight, documented priority APIs on manual refresh.
  // Never accelerate the coupon bulk feed or blocked native sources here.
  return ['GamerPower','Actually Useful Deals'].filter(name=>{
    const s=snapshot?.sources?.find(x=>x.name===name);
    return !Number.isFinite(s?.checked)||now-s.checked>=(s.state==='error'?30:5)*60000;
  });
}
export function latestServerScan(sources){
  return Math.max(0,...(sources||[]).map(s=>Number.isFinite(s.checked)?s.checked:0));
}
export function isScanDelayed(sources,now=Date.now()/1000){
  const last=latestServerScan(sources);
  return !last||now-last>=600;
}
