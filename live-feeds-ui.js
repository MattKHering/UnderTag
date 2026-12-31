import {readLiveProviders,needDirectFallback} from './cloud/worker/live-api.js?v=20261231-r2';
const el=id=>document.getElementById(id);
const feeds=el('feeds'),offers=el('offers'),summary=el('summary'),provider=el('provider'),query=el('query'),kind=el('kind'),more=el('more-offers');
let snapshot=globalThis.__undertagCurrentSnapshot||null,limit=40,loading=false,directAttempt=0;
function adopt(next){if(next?.version===1&&Array.isArray(next.sources)&&Number.isFinite(next.generated)&&(!snapshot?.generated||next.generated>=snapshot.generated))snapshot=next;}
const ttl=2*60*60*1000;
function node(tag,text,cls){
  const n=document.createElement(tag);
  if(text!=null)n.textContent=text;
  if(cls)n.className=cls;
  return n;
}
function href(value,hosts){
  try{const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&(!hosts||hosts.includes(u.hostname))?u.href:null;}catch{return null;}
}
function link(label,url,cls,hosts){
  const valid=href(url,hosts);if(!valid)return node('span',label);
  const n=node('a',label,cls);n.href=valid;n.target='_blank';n.rel='noopener noreferrer';return n;
}
const known={
 'GamerPower':['www.gamerpower.com','gamerpower.com'],
 'DiscountsPlease':['www.discountsplease.com','discountsplease.com'],
 'Actually Useful Deals':['www.actuallyusefuldeals.com','actuallyusefuldeals.com'],
 'Scoopdeals':['scoopdeals.com','www.scoopdeals.com']
};
const fresh=(s)=>Number.isFinite(s.checked)&&s.checked<=Date.now()+300000&&Date.now()-s.checked<ttl;
const stamp=t=>Number.isFinite(t)?new Date(t).toLocaleString():'Not checked';
function draw(){
  feeds.replaceChildren();offers.replaceChildren();
  const sources=snapshot?.version===1&&Array.isArray(snapshot.sources)?snapshot.sources.filter(s=>Object.hasOwn(known,s.name)):[];
  const chosen=provider.value;
  provider.replaceChildren(new Option('All feeds',''),...sources.map(s=>new Option(s.name,s.name)));
  if(sources.some(s=>s.name===chosen))provider.value=chosen;
  const q=query.value.trim().toLowerCase(),k=kind.value;
  const list=[];
  for(const s of sources){
    const card=node('article',null,'panel');
    let state=!fresh(s)?'Stale — awaiting scan':s.state==='ok'?'Available':s.state==='empty'?'No usable offers':'Unavailable';
    card.append(node('h2',s.name),node('span',state,'badge'),node('p',stamp(s.checked)));
    if(fresh(s)&&s.state==='ok')card.append(node('p',String(s.count)+' current offers'));
    if(s.state==='error')card.append(node('p',String(s.error||'Feed request failed')));
    card.append(link('Provider',s.home,'',known[s.name]));feeds.append(card);
    if(!fresh(s)||s.state!=='ok'||!Array.isArray(s.rows)||(provider.value&&provider.value!==s.name))continue;
    for(const r of s.rows){
      if(!r||typeof r.title!=='string'||!href(r.url,known[s.name])||(k&&r.kind!==k)||(r.expiry&&Date.parse(r.expiry)<=Date.now()))continue;
      if(q&&![r.title,r.merchant,r.category,r.code,s.name].join(' ').toLowerCase().includes(q))continue;
      list.push({r,s});
    }
  }
  // Interleave providers so a large coupon feed does not bury other deals.
  list.sort((a,b)=>(a.r.kind==='coupon')-(b.r.kind==='coupon')||String(b.r.checked||'').localeCompare(String(a.r.checked||'')));
  summary.textContent=sources.length?list.length.toLocaleString()+' current offers match. Scanned '+sources.filter(s=>fresh(s)&&s.state==='ok').length+'/'+sources.length+' feeds with usable data.':(loading?'Loading current feeds…':'No snapshot available. Retry after the next scheduled scan.');
  for(const {r,s} of list.slice(0,limit)){
    const c=node('article',null,'offer panel'),content=node('div',null,'grow'),side=node('div',null,'side');
    content.append(node('small',s.name+' · '+(r.merchant||r.kind)),node('h2',r.title));
    if(r.code)content.append(node('p','Code: '+r.code,'code'));
    if(r.terms)content.append(node('p',r.terms));
    if(r.discount)content.append(node('p',r.discount));
    if(r.checked)content.append(node('p','Provider date: '+r.checked));
    if(r.expiryText||r.expiry)content.append(node('p','Expiry: '+(r.expiryText||r.expiry)));
    else if(r.kind==='coupon')content.append(node('p','Expiry not listed'));
    if(r.evidence)content.append(node('p',r.evidenceType==='merchant'?'Merchant evidence':'Public listing evidence'),link('Source evidence',r.evidence,'evidence'));
    if(r.price)side.append(node('div',r.price,'price'));
    if(r.reference)side.append(node('p','Provider reference: '+r.reference));
    if(r.worth)side.append(node('p','Provider listed value: '+r.worth));
    side.append(link('View offer',r.url,'',known[s.name]));
    c.append(content,side);offers.append(c);
  }
  more.hidden=list.length<=limit;
}
async function refresh(){
  if(loading)return;loading=true;el('refresh').disabled=true;
  try{
    const response=await fetch('./deals.json',{cache:'no-store'});
    if(!response.ok)throw Error('snapshot unavailable');
    const data=await response.json();
    if(data.currentOffers?.version===1)adopt(data.currentOffers);
    else{
      const direct=await fetch('./live-feeds.json',{cache:'no-store'});
      if(direct.ok){const next=await direct.json();adopt(next);}
    }
  }catch{}
  try{if(needDirectFallback(snapshot)&&Date.now()-directAttempt>=30*60000){directAttempt=Date.now();draw();const next=await readLiveProviders();if(needDirectFallback(snapshot))adopt(next);}}catch{}finally{loading=false;el('refresh').disabled=false;draw();}
}
for(const control of [query,provider,kind])control.addEventListener(control===query?'input':'change',()=>{limit=40;draw();});
more.addEventListener('click',()=>{limit+=40;draw();});
el('refresh').addEventListener('click',refresh);
el('fazy-form').addEventListener('submit',e=>{
  e.preventDefault();const q=el('fazy-query').value.trim();if(!q)return;
  const url=new URL('https://fazy.com/embed/deals');url.searchParams.set('q',q);url.searchParams.set('layout','grid');url.searchParams.set('agent','undertag');
  const frame=node('iframe',null,'fazy-frame');frame.src=url.href;frame.title='Live deals from Fazy';frame.loading='lazy';frame.referrerPolicy='no-referrer';frame.sandbox='allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox';el('fazy-result').replaceChildren(frame);
});
refresh();setInterval(refresh,5*60*1000);setInterval(draw,60000);
