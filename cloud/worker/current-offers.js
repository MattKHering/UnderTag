import {freeGiveaway} from './discovery-categories.js';
// Current-only provider rows must never enter the history dashboard, archive or alert engine.
const hosts={
  'GamerPower':['gamerpower.com','www.gamerpower.com'],
  'DiscountsPlease':['discountsplease.com','www.discountsplease.com'],
  'Actually Useful Deals':['actuallyusefuldeals.com','www.actuallyusefuldeals.com'],
  'Scoopdeals':['scoopdeals.com','www.scoopdeals.com']
};
const TTL=2*60*60*1000;
const text=(v,n=300)=>typeof v==='string'&&v.length<=n?v:'';
const safe=(s,allowed)=>{
  try {
    const u=new URL(s);
    return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&(!allowed||allowed.includes(u.hostname))?s:'';
  }catch{return '';}
};
function asPrice(label,kind){
  if(kind==='giveaway'&&label==='Free giveaway')return 0;
  // No inferred price from coupon or a range/conditional description.
  const m=typeof label==='string'&&label.match(/^\$([0-9]+(?:,[0-9]{3})*)(?:\.([0-9]{2}))?$/);
  if(!m)return null;
  const value=Math.round(Number(m[1].replaceAll(',',''))*100)+Number(m[2]||0);
  return Number.isSafeInteger(value)?value:null;
}
export function currentOffers(snapshot,now=Date.now()){
  const sources=[],rows=[],seen=new Set();
  if(snapshot?.version!==1||!Array.isArray(snapshot.sources))return {sources,rows};
  for(const s of snapshot.sources){
    if(!s||!Object.hasOwn(hosts,s.name)||seen.has(s.name))continue;
    seen.add(s.name);
    const live=Number.isFinite(s.checked)&&s.checked<=now+300000&&s.checked>now-TTL;
    const state=!live?'Stale':s.state==='ok'?'Online':s.state==='empty'?'No usable offers':'Unavailable';
    const source={name:s.name,state,checked:s.checked,home:safe(s.home,hosts[s.name]),error:text(s.error),count:0};
    sources.push(source);
    if(state!=='Online'||!Array.isArray(s.rows))continue;
    const ids=new Set();
    for(const r of s.rows.slice(0,1500)){
      if(!r||!['coupon','deal','giveaway'].includes(r.kind)||typeof r.id!=='string'||ids.has(r.id))continue;
      const title=text(r.title,450),url=safe(r.url,hosts[s.name]),expiry=text(r.expiry,100);
      if(!title||!url||(expiry&&(!Number.isFinite(Date.parse(expiry))||Date.parse(expiry)<=now)))continue;
      const code=text(r.code,200),terms=text(r.terms,8000),evidence=safe(r.evidence),merchant=text(r.merchant,160),evidenceType=text(r.evidenceType,80);
      if(r.kind==='coupon'&&(!terms||!merchant||!evidence||!evidenceType))continue;
      const priceLabel=text(r.price,100),checked=text(r.checked,100);
      const row={id:s.name+':'+r.id,source:s.name,sourceUrl:source.home,kind:r.kind,title,url,merchant,code,terms,evidence,evidenceType,priceLabel,price:r.kind==='coupon'?null:asPrice(priceLabel,r.kind),reference:text(r.reference,100),worth:text(r.worth,80),discount:text(r.discount,130),category:text(r.category,80),checked,stamp:Number.isFinite(Date.parse(checked))?Date.parse(checked)/1000:0,expiry,expiryText:text(r.expiryText,180)};
      ids.add(r.id);rows.push(row);source.count++;
    }
    if(!source.count)source.state='No usable offers';
  }
  return {sources,rows};
}
export function matchesCurrent(i,{mode='All',query='',source='',max='',condition='',score=0,off=0,saving=0,now=Date.now()}={}){
  if(source&&i.source!==source)return false;
  if(max!==''&&(i.price===null||i.price>Math.round(Number(max)*100)))return false;
  // A current-only result cannot satisfy archival, score, condition or comparison filters.
  if(condition||Number(score)>0||Number(off)>0||Number(saving)>0)return false;
  const hay=[i.title,i.merchant,i.source,i.category,i.code].join(' ').toLowerCase();
  if(!hay.includes(query.trim().toLowerCase()))return false;
  switch(mode){
    case 'All':case 'Current offers':case 'Direct':return true;
    case 'Coupons':return i.kind==='coupon';
    case 'Games':return i.kind==='giveaway';
    case 'Free giveaways':return freeGiveaway(i);
    case 'Newest best drops':return i.kind==='deal';
    case 'Fresh':return i.stamp>0&&now/1000-i.stamp>=0&&now/1000-i.stamp<3600;
    case 'Clearance':return /clearance|liquidation/i.test(i.title);
    case 'Open box':return /open.box|refurb|renewed/i.test(i.title);
    default:return false;
  }
}
export function summarizeCurrent(rows){
  return {total:rows.length,coupons:rows.filter(r=>r.kind==='coupon').length,deals:rows.filter(r=>r.kind==='deal').length,giveaways:rows.filter(r=>r.kind==='giveaway').length};
}
// Native rows retain their existing score/history sort. Unknown current prices always sort last.
export function mergeDiscovery(native,current,sortIndex){
  const rows=[...native.map(i=>({kind:'native',i})),...current.map(i=>({kind:'current',i}))];
  if(sortIndex===0){
    // Separate coupon codes from physical product listings and games; show newest within each type.
    rows.sort((a,b)=>Number(a.i.kind==='coupon')-Number(b.i.kind==='coupon')||
      (b.kind==='native'?b.i.published||0:b.i.stamp)-(a.kind==='native'?a.i.published||0:a.i.stamp));
  }else if(sortIndex===1||sortIndex===2){
    rows.sort((a,b)=>a.i.price==null?(b.i.price==null?0:1):b.i.price==null?-1:(a.i.price-b.i.price)*(sortIndex===1?1:-1));
  }
  // When sorted by deal score/history/etc., native sorted rows lead; current rows have no such evidence.
  return rows;
}
