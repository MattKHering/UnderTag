import {profile,persist,change,dashboard,details} from './profile.js';
import {game} from './feeds.js';
import {directory,accessInfo} from './source-directory.js';
import {validateIndex,providerPosts} from './indexed-leads.js';
import {currentOffers,matchesCurrent,summarizeCurrent,mergeDiscovery} from './current-offers.js';
import {readLiveProviders,needDirectFallback,liveProviders,mergeLiveSnapshots,delayedPrioritySources,latestServerScan,isScanDelayed} from './live-api.js';
import {freeGiveaway,recentDropSections} from './discovery-categories.js';
const pages=document.documentElement.hasAttribute('data-pages');
let cached,indexed,currentSnapshot=globalThis.__undertagCurrentSnapshot,feedLimit=60,leadQuery='',leadFilter='all',directAttempt=0,directLoading=false;
const $=s=>document.querySelector(s), list=$('#list'), dialog=$('dialog');
const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const usd=n=>n==null?'—':(n/100).toLocaleString('en-US',{style:'currency',currency:'USD'});
const date=t=>t?new Date(t*1000).toLocaleString():'Pending';
const age=t=>{const m=Math.max(0,Math.floor((Date.now()/1000-t)/60));return m<60?m+'m ago':m<1440?Math.floor(m/60)+'h ago':Math.floor(m/1440)+'d ago'};
const link=(i,label='Open')=>'<a target="_blank" rel="noopener noreferrer" href="'+esc(i.url)+'">'+label+'</a>';
let publishedRevision='',lastPublishedFetch=0,pollingPublished=false;
const revision=r=>r.headers.get('etag')||r.headers.get('last-modified')||'';
let data, page=location.hash==='#Alerts'?'Alerts':'Feed', lastAlert, request=0;
let mode='All',radius=50;
const names={Archive:'Price history',Feed:'Discover deals',Lows:'Record lows',Saved:'Saved deals',Alerts:'Watchlist & alerts',Sources:'Source health',Leads:'Indexed deal leads'};
if(Object.hasOwn(names,location.hash.slice(1)))page=location.hash.slice(1);
let archived=[],offset=0,archiveRequest=0,archiveTimer,layout=localStorage.getItem('layout')||'list',lowMode='Records';
const findItem=id=>data.items.find(i=>i.id===id)||archived.find(i=>i.id===id);
window.addEventListener('hashchange',()=>{
  const name=location.hash.slice(1);
  const view=Object.hasOwn(names,name)?name:'Feed';
  if(view===page)return;
  if(dialog.open)dialog.close();
  page=view;mode='All';offset=0;feedLimit=60;render();
  const active=$('nav .active');if(active)reveal(active);
});
function toast(msg){$('#toast').textContent=msg;setTimeout(()=>$('#toast').textContent='',4200)}
function adoptCurrent(next){currentSnapshot=mergeLiveSnapshots(currentSnapshot,next);}
function showServerStamp(){
  if(!data||page==='Leads')return;
  const lastScan=latestServerScan(data.sources);
  $('#stamp').textContent='SERVER SCAN / '+date(lastScan)+(lastScan?' · '+age(lastScan):'')+(isScanDelayed(data.sources)?' · DELAYED':'');
  $('#stamp').classList.toggle('scan-delayed',isScanDelayed(data.sources));
}
async function refreshDirectIfNeeded(manual=false){
  const delayed=manual&&data&&isScanDelayed(data.sources);
  if(!pages||directLoading||(!delayed&&!needDirectFallback(currentSnapshot))||Date.now()-directAttempt<(delayed?15:30)*60000)return null;
  const names=delayed?delayedPrioritySources(currentSnapshot):liveProviders.map(s=>s.name);
  if(!names.length)return null;
  directAttempt=Date.now();directLoading=true;
  if(data&&!dialog.open&&!document.activeElement.closest('form,#extra'))render();
  try{
    const next=await readLiveProviders(fetch,Date.now(),names);
    currentSnapshot=mergeLiveSnapshots(currentSnapshot,next,{browser:true});
    return {checked:next.sources.length,usable:next.sources.filter(s=>s.state==='ok'||s.state==='empty').length};
  }finally{directLoading=false;if(data&&!dialog.open&&!document.activeElement.closest('form,#extra'))render();}
}
async function load(reload=false){
  const id=++request;
  try{
    if(!cached||reload){
      const res=await fetch(pages?'./deals.json':'/data',{cache:'no-store',credentials:'omit'});
      if(!res.ok)throw Error();
      const payload=await res.json();
      if(id!==request)return;
      const {currentOffers:publishedCurrent,...archivePayload}=payload;
      if(pages){publishedRevision=revision(res);lastPublishedFetch=Date.now();}
      if(pages)adoptCurrent(publishedCurrent);
      cached=archivePayload;
      if(pages){
        // Auxiliary current-only snapshots are independent of the price-history archive.
        await Promise.allSettled([
          fetch('./indexed-leads.json',{cache:'no-cache',credentials:'omit',signal:AbortSignal.timeout(5000)}).then(async r=>{if(r.ok){const next=validateIndex(await r.json());if(id===request)indexed=next}}),
          ...(publishedCurrent?.version===1?[]:[fetch('./live-feeds.json',{cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(5000)}).then(async r=>{if(r.ok){const next=await r.json();if(id===request)adoptCurrent(next)}})])
        ]);
      }
    }
    const p=profile(),next=dashboard(cached,p);
    try{persist(p)}catch{toast('Browser storage unavailable')}
    const hour=Number(new Intl.DateTimeFormat('en-US',{hour:'numeric',hourCycle:'h23',timeZone:'America/Detroit'}).format(new Date()));
    const alert=next.fresh.find(a=>!p.settings.quiet||hour>=7&&hour<22||a.reason==='Possible pricing error');
    if(alert&&p.notifications)notify(alert.reason+' · '+usd(alert.price)+' · '+alert.title);

    if(id!==request)return;
    data=next;
    const latest=data.alerts[0];
    if(lastAlert!=null && latest?.id>lastAlert)toast(latest.reason+' · '+latest.title);
    lastAlert=latest?.id||0;
    refreshSourceHealth();
    if(!document.activeElement.closest('form,#extra') && !dialog.open) render();
    if(pages)void refreshDirectIfNeeded();
  }catch{$('#stamp').textContent='OFFLINE • DISPLAYED DATA MAY BE STALE';if(pages&&data)void refreshDirectIfNeeded();}
}
async function post(path,body){
  try{
    await change(profile(),path,body,findItem(body.id));

    document.activeElement.blur();await load();return true;
  }catch{toast('Could not save. Check the values and connection.')}
}
function dropBadge(change){return change?.type?'<span class="badge">'+Math.round(change.percent*10)/10+'% '+(change.type==='observed'?'observed drop':'below reported reference')+' · '+usd(change.saved)+' less · '+age(change.stamp)+'</span> ':'';}
function card(i,change){
  const promo=i.anomaly?'Possible price error':i.status|| (i.discount?i.discount+'% off '+(i.regular&&Math.round(100*(1-i.price/i.regular))===i.discount?'list':'comparison'):'');
  return `<div class="row"><div class="thumb">${i.image?'<img loading="lazy" src="'+esc(i.image)+'" alt="">':esc(i.source[0])}</div>
    <div class="grow"><div class="meta">${esc(i.store||i.source)} ${i.retailer?'· '+esc(i.retailer):''} · ${age(i.published)} ${i.location?esc(i.location):""} ${i.live?'':'· Last seen '+age(i.seen)}</div>
    <button class="title" data-detail="${i.id}">${esc(i.title)}</button>
    ${i.action?'<span class="badge">'+(i.action==='hidden'?'Hidden':'Purchased')+'</span> ':''}${i.target?.ceiling?'<span class="badge">Target '+usd(i.target.ceiling)+'</span> ':''}${!i.live&&i.active?'<span class="badge">Last known · unverified</span> ':''}${dropBadge(change)}${promo?'<span class="badge">'+promo+'</span> ':''}${i.watch?'<span class="badge">Watching</span> ':''}${i.peers.length?'<span class="badge">'+(i.peers.length+1)+' offers</span>':''}${i.location?'<small> '+esc(i.stock)+'</small>':''}</div>
    <div class="price">${i.spark?.length>1?spark(i.spark):''}${usd(i.price)}${change?.type?'<small>'+(change.type==='observed'?'Observed before ':'List/reference ')+usd(change.from)+'</small>':i.previous?'<small>Prev '+usd(i.previous)+'</small>':i.regular?'<small>List '+usd(i.regular)+'</small>':''}</div>
    <button class="star" aria-label="${i.saved?'Unsave':'Save'}" data-save="${i.id}">${i.saved?'★':'☆'}</button>${link(i)}</div>`;
}
function refreshSourceHealth(current=currentOffers(currentSnapshot)){
  const direct=pages?liveProviders.map(p=>current.sources.find(s=>s.name===p.name)||{name:p.name,state:'Pending',count:0}):current.sources;
  $('#health').textContent='● '+(data.sources.filter(s=>s.state==='Online').length+direct.filter(s=>s.state==='Online').length)+' / '+(data.sources.length+direct.length)+' sources';
}
function syncSources(current){
  const select=$('#source'),previous=select.value;
  const values=[...new Set([...data.sources.map(s=>s.source),'My stores',...(page==='Feed'?current.sources.map(s=>s.name):[])])];
  if([...select.options].slice(1).map(o=>o.value).join('\n')!==values.join('\n')){
    select.replaceChildren(new Option('All sources',''),...values.map(s=>new Option(s,s)));
    if(values.includes(previous))select.value=previous;
  }
}
function currentCard(i,change){
  const kind=i.kind==='coupon'?'Coupon':i.kind==='giveaway'?'Free game':'Product offer';
  const label=i.kind==='coupon'?'Coupon':i.priceLabel||'See source';
  return '<article class="row current-card"><div class="thumb" aria-hidden="true">'+esc(i.source[0])+'</div><div class="grow"><div class="meta">'+esc(i.source)+(i.merchant?' · '+esc(i.merchant):'')+'</div><div class="title">'+esc(i.title)+'</div><span class="badge">'+kind+'</span> <small>Current-only · no price history</small> '+dropBadge(change)+
    (i.code?'<p><b>Code: '+esc(i.code)+'</b></p>':'')+(i.terms?'<p>'+esc(i.terms)+'</p>':'')+(i.discount?'<p>'+esc(i.discount)+'</p>':'')+(i.checked?'<p>Provider date: '+esc(i.checked)+'</p>':'')+
    (i.expiryText||i.expiry?'<p>Expiry: '+esc(i.expiryText||i.expiry)+'</p>':i.kind==='coupon'?'<p>Expiry not listed</p>':'')+
    (i.evidence?'<p>'+esc(i.evidenceType==='merchant'?'Merchant evidence':'Public listing evidence')+' · <a class="feed-evidence" href="'+esc(i.evidence)+'" target="_blank" rel="noopener noreferrer">Source</a></p>':'')+
    '</div><div class="price">'+esc(label)+(i.reference?'<small>Provider reference '+esc(i.reference)+'</small>':'')+(i.worth?'<small>Listed value '+esc(i.worth)+'</small>':'')+'</div>'+link(i,'View offer')+'</article>';
}
function render(){
  if(!data)return;
  const current=currentOffers(currentSnapshot);syncSources(current);refreshSourceHealth(current);
  document.querySelectorAll('[data-page]').forEach(b=>b.classList.toggle('active',b.dataset.page===page));
  $('#heading').textContent=names[page];
  showServerStamp();
  $('#filters').style.display=['Alerts','Sources','Leads'].includes(page)?'none':'';
  const browse=['Feed','Saved','Lows'].includes(page);
  $('#more').hidden=!browse;
  $('#view').textContent=layout==='grid'?'List view':'Grid view';
  list.classList.toggle('grid',browse&&layout==='grid');
  $('#sort').hidden=$('#max').hidden=page==='Archive';
  const dropMode=page==='Feed'&&mode==='Newest best drops';
  $('#sort').disabled=dropMode;$('#sort').options[0].textContent=dropMode?'Newest / strongest drops':'Newest';
  if(dropMode)$('#sort').selectedIndex=0;
  $('#filters').classList.toggle('archive',page==='Archive');
  controls(current);
  if(page==='Archive'){clearTimeout(archiveTimer);archiveTimer=setTimeout(loadArchive,180);return}
  archiveRequest++;
  const info=$('#summary');
  if(page==='Leads'){renderIndexed();return}
  if(page==='Sources'){
    info.textContent=pages?'24/7 server scans are scheduled every 5 minutes; each provider has its own minimum interval and error backoff. Publish timing can vary. Confirm availability with the retailer.':'Scheduled scans check eligible feeds. Confirm availability with the retailer.';
    const total=data.totals.reduce((n,s)=>n+s.total,0),recent=data.totals.reduce((n,s)=>n+s.recent,0);
    list.innerHTML='<div class="panel group"><div><small>Listings observed</small><b>'+total+'</b></div><div><small>New in 24 hours</small><b>'+recent+'</b></div><div><small>Average head start over Frontpage</small><b>'+(data.lead.n?Math.round(data.lead.seconds/60)+' min · '+data.lead.n+' matches':'Awaiting matches')+'</b></div></div>'+data.sources.map(s=>`<div class="panel"><b>${esc(s.source)}</b> · ${s.state} · Minimum interval ${s.interval/60} min
      <p>${s.count??0} listings · Last successful scan ${date(s.success)}</p>${esc(s.error||'')}
      ${s.source==='Store reports'?'<p>Optional authorized price feed. Set STORE_FEED_URL to enable.</p>':s.source==='Woot'?'<p>First page only. Set WOOT_API_KEY on the server to enable.</p>':''}</div>`).join('');

    if(pages) list.insertAdjacentHTML('beforeend','<h2>Direct current feeds</h2><p>These offers are shown in Discover but not used for all-time-low records.</p>'+liveProviders.map(p=>current.sources.find(s=>s.name===p.name)||{name:p.name,state:'Pending',home:p.home,count:0,checked:0}).map(s=>'<div class="panel"><b>'+esc(s.name)+'</b> · '+esc(s.state)+'<p>'+s.count+' current offers · Last check '+date(s.checked/1000)+'</p>'+esc(s.error||'')+(s.home?' '+link({url:s.home},'Provider'):'')+'</div>').join('')+'<div class="panel"><a href="./live.html">Full direct-feed details and live Fazy search</a></div>');
    const healthByName=new Map(data.sources.map(s=>[s.source,s]));
    const directoryHtml=directory.map(([category,entries],idx)=>'<details class="panel" '+(idx===0?'open':'')+'><summary><b>'+esc(category)+' ('+entries.length+')</b></summary>'+entries.map(([name,url,note])=>{
      const api=healthByName.get(name+' API'),health=api||healthByName.get(name),status=api?'API · '+api.state:health?health.state:'API approval needed';
      const access=accessInfo[name];
      return '<div class="group" style="padding:.55rem 0;justify-content:space-between"><div><b>'+esc(name)+'</b><small> · '+esc(status)+'</small>'+(note?'<p>'+esc(note)+'</p>':'')+(access?'<small>'+esc(access[1])+'</small>':'')+'</div><div class="group">'+link({url},'Visit site')+(access?' '+link({url:access[0]},'Access info'):'')+'</div>'+'</div>';
    }).join('')+'</details>').join('');
    list.insertAdjacentHTML('beforeend','<div class="panel group"><div><b>Public index coverage</b><p>Separately discover publicly indexed pages for the full directory.</p></div><button data-page="Leads">View indexed leads</button></div><h2>Source directory</h2><p>All requested sites. API approval needed means no authorized feed is configured. Access info links to published developer or partner programs where available. API keys are configured by the operator, never in this page.</p>'+directoryHtml);
    return;
  }
  if(page==='Alerts'){
    info.textContent='Saved in this browser. Alerts are evaluated when UnderTag loads and while it stays open.';
    list.innerHTML=`<form class="panel" id="watch"><div class="wide"><b>Watch for a deal</b><p>Use &amp; for all words, | for alternatives and ! to exclude. Try laptop &amp; RTX &amp; !refurbished.</p></div><input name="keyword" aria-label="Keyword" maxlength="100" placeholder="Keyword or model">
      <input name="price" type="number" step=".01" min=".01" placeholder="Max price in USD" aria-label="Price">
      <input name="discount" type="number" min="1" max="100" aria-label="Minimum discount" placeholder="Min % off"><label><input name="lows" type="checkbox"> Record lows only</label><button class="primary">Add rule</button></form>
      ${data.rules.map(r=>'<div class="panel group"><div>'+esc(r.keyword||'All titles')+' · '+(r.ceiling?usd(r.ceiling):'Any price')+(r.discount?' · '+r.discount+'% off':'')+(r.lows?' · Lows only':'')+'</div><button data-remove="'+r.id+'">Remove</button></div>').join('')}
      ${data.targets.length?'<h2>Exact targets</h2>'+data.targets.map(t=>'<div class="panel group"><div><button class="title" data-detail="'+t.item+'">'+esc(t.title)+'</button><small>'+(t.ceiling?usd(t.ceiling)+' or less ':'')+(t.near?'Within '+t.near+'% of low':'')+'</small></div><button data-cancel="'+t.item+'">Remove</button></div>').join(''):''}
      <div class="panel"><b>Automatic alerts</b><div class="group actions">${[['records','Record lows'],['returns','Saved listing returns'],['radar','Possible errors']].map(([id,label])=>'<label><input type="checkbox" id="'+id+'" '+(data.settings?.[id]===false?'':'checked')+'> '+label+'</label>').join('')}</div><p>Exact targets and watchlist rules work independently.</p><b>Delivery</b><p>Allow browser notifications for new matches while this page is open.</p><div class="group"><button id="subscribe">Enable &amp; test alerts</button><button id="unsubscribe">Disable on this device</button><label><input type="checkbox" id="quiet" ${data.settings?.quiet?'checked':''}> Quiet 10 PM–7 AM Eastern except possible errors</label></div>${data.delivery?'<p>Last batch · '+date(data.delivery.stamp)+' · '+(data.delivery.muted?'Muted':data.delivery.sent+' sent, '+data.delivery.failed+' failed')+'</p>':''}</div><h2>Recent alerts</h2>${data.alerts.map(a=>'<div class="panel"><small>'+esc(a.reason)+' · '+date(a.stamp)+'</small><h3>'+usd(a.price)+' · '+esc(a.title)+'</h3>'+link(a)+'</div>').join('')||'<p>No alerts yet.</p>'}`;
    $('form').onsubmit=e=>{
      e.preventDefault();const f=e.target.elements;
      if(!f.keyword.value.trim()&&!f.price.value&&!f.discount.value&&!f.lows.checked)return toast('Enter a keyword or a price.');
      post('/rule',{keyword:f.keyword.value,discount:f.discount.value,price:f.price.value,lows:f.lows.checked});
    };
    return;
  }
  const q=$('#search').value.toLowerCase().trim(),src=$('#source').value,max=$('#max').value;
  const stale=data.items.some(x=>x.active&&!x.live&&x.source!=='My stores');
  const items=data.items.filter(i=>visible(i)&&(page==='Saved'?i.saved:!i.duplicate&&(i.live||page==='Feed'&&['All','Clearance','Direct','Coupons','Games','Open box','Local leads'].includes(mode)&&i.active&&i.source!=='My stores')&&i.action!=='hidden')&&(page!=='Lows'||lowFilters[lowMode](i))
      &&(!$('#condition').value||i.condition===$('#condition').value)&&i.score>=Number($('#score').value)&&i.discount>=Number($('#off').value)&&i.savings>=Math.round(100*Number($('#saving').value))
      &&(!src||src===i.source)&&(!max||(i.price!=null&&i.price<=Math.round(max*100)))
      &&(i.title+' '+(i.product||'')+' '+(i.retailer||'')+' '+i.source+' '+(i.store||'')+' '+(i.code||'')+' '+(i.sku||'')).toLowerCase().includes(q));
  const dir=$('#sort').selectedIndex;
  if(dir>=3)items.sort((a,b)=>b[['score','drop','discount','relevance','savings'][dir-3]]-a[['score','drop','discount','relevance','savings'][dir-3]]);
  else if(dir) items.sort((a,b)=>a.price==null?1:b.price==null?-1:(a.price-b.price)*(dir===1?1:-1));
  if(page==='Feed'){
    const extra=current.rows.filter(i=>matchesCurrent(i,{mode,query:q,source:src,max,condition:$('#condition').value,score:$('#score').value,off:$('#off').value,saving:$('#saving').value}));
    if(mode==='Newest best drops'){
      const {observed,reported}=recentDropSections(items,extra);
      const count=observed.length+reported.length;
      info.textContent=observed.length+' observed price drops · '+reported.length+' provider-reported discounts · Last 7 days. Newest 24-hour groups first, largest percentage cuts within each group.';
      const section=(title,rows,limit)=>rows.length?'<h2 class="drop-section">'+title+' ('+rows.length+')</h2>'+rows.slice(0,Math.max(0,limit)).map(({kind,i,change})=>kind==='native'?card(i,change):currentCard(i,change)).join(''):'';
      list.innerHTML=section('Observed price drops',observed,feedLimit)||
        '<div class="panel">No recent observed price drops yet. This section requires a recorded decrease on the same active listing.</div>';
      if(feedLimit>observed.length)list.insertAdjacentHTML('beforeend',section('Recently reported discounts · not observed price drops',reported,feedLimit-observed.length));
      if(count>feedLimit)list.insertAdjacentHTML('beforeend','<div class="panel group"><span>Showing '+feedLimit+' of '+count+'</span><button data-feed-more="1">Show 60 more</button></div>');
      return;
    }
    const combined=mergeDiscovery(items,extra,dir),counts=summarizeCurrent(extra);
    if(mode==='Free giveaways'){
      info.textContent=combined.length.toLocaleString()+' free giveaways and $0 offers · Check eligibility and expiry at the source.';
      list.innerHTML=combined.slice(0,feedLimit).map(({kind,i})=>kind==='native'?card(i):currentCard(i)).join('')||'<div class="panel">No matching free giveaways currently available. Check your filters or return after the next scan.</div>';
      if(combined.length>feedLimit)list.insertAdjacentHTML('beforeend','<div class="panel group"><span>Showing '+feedLimit+' of '+combined.length+'</span><button data-feed-more="1">Show 60 more</button></div>');
      return;
    }
    info.textContent=combined.length.toLocaleString()+' matching offers · '+items.filter(i=>i.live).length.toLocaleString()+' fresh tracked listings'+(items.some(i=>!i.live)?' · '+items.filter(i=>!i.live).length.toLocaleString()+' last-known tracked listings':'')+' · '+counts.deals.toLocaleString()+' current product offers · '+counts.giveaways.toLocaleString()+' free games · '+counts.coupons.toLocaleString()+' coupons. '+(dir>=3&&extra.length?'Current-only offers have no historical score and appear after tracked listings. ':'')+(stale?'Tracked prices may be stale. ':'')+'Confirm prices and terms at the source.';
    list.innerHTML=combined.slice(0,feedLimit).map(({kind,i})=>kind==='native'?card(i):currentCard(i)).join('')||'<div class="panel">No matching offers. Check your filters or source health.</div>';
    if(combined.length>feedLimit) list.insertAdjacentHTML('beforeend','<div class="panel group"><span>Showing '+Math.min(feedLimit,combined.length).toLocaleString()+' of '+combined.length.toLocaleString()+'</span><button data-feed-more="1">Show 60 more</button></div>');
    return;
  }
  info.textContent=items.length+' listings · Select a title for price history. Confirm price and availability at the store.';
  list.innerHTML=items.map(card).join('')||'<div class="panel">'+(page==='Lows'?'A first price sets the baseline. A later drop or return to a previous low will appear here.':page==='Saved'?'Star a listing to keep it here.':mode==='Local'?'No recent reports within range. Add a store observation above or connect a store feed.':mode==='Radar'?'No qualifying anomalies. UnderTag needs previous prices or competing offers.':'No matching listings. Check filters or source health.')+'</div>';
}
function chart(points){
  if(points.length<2)return '<p>Waiting for the next price change.</p>';
  const prices=points.map(p=>p[1]),min=Math.min(...prices),max=Math.max(...prices);
  const coords=points.map(([t,p])=>[10+460*(t-points[0][0])/(points.at(-1)[0]-points[0][0]),109-98*(p-min)/(max-min||1)]);
  return `<svg viewBox="0 0 480 120" role="img" aria-label="Observed price changes"><polyline points="${coords.join(' ')}" stroke="#247451" stroke-width="3" fill="none"/>${coords.map(([x,y],j)=>'<circle cx="'+x+'" cy="'+y+'" r="5" fill="#164531"><title>'+date(points[j][0])+' · '+usd(points[j][1])+'</title></circle>').join('')}</svg>`;
}
async function detail(i){
  const {points,stats:s,week,month,offer,target,timeline}=details(i);

  if(!offer)throw Error();
  i={reasons:[],peers:[],score:0,...offer,...i,target};s.week=week;s.month=month;
  const metrics={'Latest observed':points.at(-1)?.[1],'Previous price':s.previous,'Recorded low':s.low,'Prior low':s.previousLow,'Recorded high':s.high,'Median':s.median,'Average':s.average,'Most common':s.mode,'Prior median':s.typical};
  $('article').innerHTML=`<small>${esc(i.source)} · Seen ${age(i.seen)}</small><h2>${esc(i.title)}</h2>
    <div id="tracking"></div>
    ${points.length?`<div class="group">${Object.entries(metrics).map(([k,v])=>'<div><small>'+k+'</small><b>'+usd(v)+'</b></div>').join('')}</div>
    <p>Recorded since ${date(s.first)} · This listing only</p><div id="graph">${chart(points)}</div>
    <p>Prices reflect listing headlines or offer data and any imported observations. Gaps are unknown. Statistics use recorded events.</p>
    <details><summary>Past prices & period lows</summary><p>${Object.entries(s.lows).map(([k,v])=>k+'d '+usd(v)).join(' · ')}</p>
    <table><tbody>${points.slice().reverse().map(([t,p])=>'<tr><td>'+date(t)+'</td><td>'+usd(p)+'</td></tr>').join('')}</tbody></table></details>`:'<p>No unambiguous price recorded yet.</p>'}
    <div id="intelligence"></div><p>Listing ID <code>${i.id}</code></p>${link(i,'View listing')}`;
  tracking(i,timeline); if(!dialog.open)dialog.showModal(); intelligence(i,points,s);dialog.scrollTop=0;
}
document.addEventListener('click',e=>{
  const d=e.target.dataset;
  if(d.page){offset=0;feedLimit=60;page=d.page;mode="All";location.hash=page;render();if(e.target.closest('nav'))reveal(e.target)}
  if(d.feedMore){feedLimit+=60;render()}
  if(d.save)post('/save',{id:d.save,saved:!findItem(d.save).saved});
  if(d.remove)post('/remove',{id:d.remove});
  if(d.cancel)post('/target',{id:d.cancel,remove:true});
  if(d.low){lowMode=d.low;render()}
  if(d.offset){offset=Number(d.offset);loadArchive();window.scrollTo(0,0)}
  if(d.detail)detail(findItem(d.detail)||{id:d.detail}).catch(()=>toast('History unavailable'));
});
list.addEventListener('error',e=>{if(e.target.tagName==='IMG')e.target.parentNode.textContent=e.target.closest('.row').querySelector('.meta').textContent[0]},true);
$('#close').onclick=()=>dialog.close();
$('#filters').oninput=()=>{offset=0;feedLimit=60;archiveRequest++;render()};
$('#advanced').oninput=()=>{feedLimit=60;render()};
$('#reset').onclick=()=>{for(const e of document.querySelectorAll('#filters input,#filters select,#more input,#more select')){if(e.tagName==='SELECT')e.selectedIndex=0;else e.value=''}feedLimit=60;render()};
$('#view').onclick=()=>{layout=layout==='grid'?'list':'grid';localStorage.setItem('layout',layout);render()};

const modes={
  All:i=>true,'Free giveaways':i=>i.live&&freeGiveaway(i),'Newest best drops':i=>i.live,'Current offers':i=>false,Coupons:i=>i.coupon||/promo code|coupon|rebate/i.test(i.title),'Price drops':i=>i.drop>0,'Unusual discounts':i=>i.rare,'Local leads':i=>/in.store|ymmv|local pickup|store pickup/i.test(i.title),Fresh:i=>Date.now()/1000-i.published<3600,Direct:i=>['Woot','Meh'].includes(i.source),Radar:i=>i.anomaly,
  'Near lows':i=>i.status==='Near low', 'Open box':i=>/open.box|refurb|renewed/i.test(i.condition+' '+i.title),
  Local:i=>i.location&&(radius===99999||i.miles!=null&&i.miles<=radius),
  Clearance:i=>i.clearance||/clearance|liquidation/i.test(i.title),
  Compare:i=>i.peers.length||i.game,Watching:i=>i.watch,Games:i=>i.game
};
function visible(i){return page!=='Feed'||modes[mode](i)}
function reveal(button){
  const parent=button.parentElement,rect=button.getBoundingClientRect(),area=parent.getBoundingClientRect();
  if(rect.left<area.left)parent.scrollLeft+=rect.left-area.left-8;
  else if(rect.right>area.right)parent.scrollLeft+=rect.right-area.right+8;
}

function renderIndexed(){
  $('#stamp').classList.remove('scan-delayed');$('#stamp').textContent='WEB INDEX / '+date(indexed?.updated);
  const all=directory.flatMap(([category,sites])=>sites.map(([name,url])=>{
    const index=indexed?.sources.get(name),health=data.sources.find(s=>s.source===name+' API')||data.sources.find(s=>s.source===name);
    return {category,name,url,index,health,...providerPosts(name,data.items)};
  }));
  const found=all.filter(x=>x.index?.links.length).length,checked=all.filter(x=>x.index).length;
  $('#tools').innerHTML='<div class="group"><span>'+checked+' / '+all.length+' index checks</span><span>'+found+' providers with links</span><button id="scan">Refresh</button></div>';
  $('#summary').textContent='Indexed links are navigation leads, not verified stock or prices. Direct and community observations below are labeled separately. Open a source to verify.';
  $('#extra').innerHTML='<div class="group"><input type="search" id="lead-search" aria-label="Search indexed providers" placeholder="Search sites or lead pages" value="'+esc(leadQuery)+'"><select id="lead-filter" aria-label="Filter indexed providers"><option value="all">All providers</option><option value="found">Indexed links</option><option value="online">Direct feed online</option><option value="related">Community matches</option><option value="missing">No index links</option></select></div>';
  $('#lead-filter').value=leadFilter;
  const draw=()=>{
    const q=leadQuery.trim().toLowerCase();
    const rows=all.filter(x=>(!q||[x.name,x.category,...(x.index?.links||[]).map(l=>l.label)].join(' ').toLowerCase().includes(q))&&
      (leadFilter==='all'||leadFilter==='found'&&x.index?.links.length||leadFilter==='online'&&x.health?.state==='Online'||leadFilter==='related'&&x.related.length||leadFilter==='missing'&&!x.index?.links.length));
    const posts=(items,label)=>items.length?'<details><summary>'+esc(label)+' · '+items.length+'</summary>'+items.slice(0,5).map(i=>'<p><button class="title" data-detail="'+esc(i.id)+'">'+esc(i.title)+'</button> · '+usd(i.price)+' · '+esc(i.source)+'</p>').join('')+(items.length>5?'<small>Showing the five most recent observations. Use Discover to search for more.</small>':'')+'</details>':'';
    list.innerHTML=rows.map(x=>{
      const state=x.index?.state==='found'?x.index.links.length+' indexed links':x.index?.state==='blocked'?'Index access blocked':x.index?.state==='no-results'?'No useful index results':x.index?.state==='unavailable'?'Index query unavailable':'Index not checked';
      const direct=x.health?'Direct feed: '+x.health.state:'Direct API not configured';
      const ageLabel=x.index?.checked?' · Checked '+date(x.index.checked):'';
      const links=(x.index?.links||[]).map(l=>'<p>'+link(l,esc(l.label))+'</p>').join('');
      return '<div class="panel"><div class="group"><div><b>'+esc(x.name)+'</b><small>'+esc(x.category)+'</small><small>'+esc(direct)+' · '+esc(state+ageLabel)+'</small></div>'+link({url:x.url},'Visit site')+'</div>'+links+posts(x.direct,'Direct feed observations')+posts(x.related,'Related community posts (not direct)')+'</div>';
    }).join('')||'<div class="panel">No matching providers.</div>';
  };
  $('#lead-search').oninput=e=>{leadQuery=e.target.value;draw()};
  $('#lead-filter').onchange=e=>{leadFilter=e.target.value;draw()};
  draw();
}

function controls(current){
  const home=page==='Feed',live=data.items.filter(i=>i.live&&!i.duplicate&&i.action!=='hidden'),counts=summarizeCurrent(current.rows);
  const known=data.items.filter(i=>i.active&&!i.live&&!i.duplicate&&i.action!=='hidden'&&i.source!=='My stores').length;
  const status=directLoading?' · Checking public feeds…':pages&&!counts.total?' · Current feeds unavailable or delayed':'';
  $('#tools').innerHTML=home?`<div class="group"><span><b>${(live.length+counts.total).toLocaleString()} current offers</b>${known?' · '+known.toLocaleString()+' last-known tracked listings':''}</span><span>${live.length.toLocaleString()} fresh tracked listings · ${(counts.deals+counts.giveaways).toLocaleString()} current deals &amp; free games · ${counts.coupons.toLocaleString()} coupons${status}</span><span>${live.filter(i=>i.status==='New low').length} new lows · ${live.filter(i=>i.anomaly).length} possible errors</span><button id="scan">Refresh</button></div>`:'';
  const tabs=$('#tabs'), field=home?'mode':page==='Lows'?'low':'';
  // Only replace buttons when switching pages. Refreshes must keep focus and scroll position.
  if(tabs.dataset.field!==field){
    tabs.dataset.field=field;
    tabs.replaceChildren();
    for(const label of Object.keys(home?modes:field?lowFilters:{}).filter(label=>pages||label!=='Current offers')){
      const button=document.createElement('button');
      button.dataset[field]=label;
      button.textContent=label;
      tabs.append(button);
    }
    tabs.scrollLeft=0;
  }
  for(const button of tabs.children){
    const selected=button.dataset[field]===(home?mode:lowMode);
    if(selected&&!button.classList.contains('on'))reveal(button);
    button.classList.toggle('on',selected);
    button.setAttribute('aria-pressed',String(selected));
  }
  const extra=$('#extra');extra.innerHTML='';
  if(!home)return;
  if(mode==='Local'){
    extra.innerHTML=`<div class="panel"><div class="group"><b>Hancock, MI · 49930</b><select id="radius" aria-label="Search radius">${[5,10,25,50,100,250,99999].map(n=>'<option value="'+n+'" '+(radius===n?'selected':'')+'>'+(n===99999?'All distances':n+' miles')+'</option>').join('')}</select></div>
      <p>Store reports expire after 24 hours. Distance is reported from Hancock. Confirm stock before driving.</p>
      <details><summary>Add a store price</summary><form id="report">
      ${['store','location','miles','title','sku','code','variant','usd','regular','url'].map((k,j)=>'<label>'+['Retailer','Store address','Miles','Product','Store SKU','UPC / GTIN','Size or variant','Price ($)','Regular ($)','HTTPS product URL'][j]+'<input name="'+k+'" '+(['code','variant','regular'].includes(k)?'':'required')+'></label>').join('')}
      <select name="condition"><option>New</option><option>Open box</option><option>Refurbished</option></select><select name="stock"><option value="">Unknown stock</option><option value="in">In stock</option></select>
      <label><input name="clearance" type="checkbox"> Clearance</label><button class="primary">Save report</button></form></details></div>`;
    $('#radius').onchange=e=>{radius=+e.target.value;render()};
    $('#report').onsubmit=async e=>{
      e.preventDefault();const b=Object.fromEntries(new FormData(e.target));
      if(!/^https:\/\//.test(b.url)||!b.miles.trim()||!(Number(b.miles)>=0)||!(Number(b.usd)>0))return toast('Check the URL, miles and price');
      if(await post('/report',[{...b,clearance:!!b.clearance,observed:new Date().toISOString()}]))toast('Observation saved');
    };
  }
  if(mode==='Compare'){
    extra.innerHTML='<div class="panel">Compare matched products below. Open a title to assign a shared model and variant or check all participating game stores.'+(data.bestbuy?'<form id="best"><input name="query" placeholder="Search Best Buy"><button>Find sale prices</button></form><div id="results"></div>':'<p>Best Buy live search requires a developer key.</p>')+'</div>';
    if($('#best'))$('#best').onsubmit=async e=>{
      e.preventDefault();const el=$('#results');el.textContent='Looking up prices…';
      try{const r=await fetch('/bestbuy?q='+encodeURIComponent(e.target.elements.query.value));if(!r.ok)throw Error();
        el.innerHTML=(await r.json()).map(i=>'<p>'+link(i,esc(i.title))+' '+usd(i.price)+' • '+esc(i.code||i.model||'')+'</p>').join('')||'No matches';
      }catch{el.textContent='Best Buy unavailable'}
    };
  }
  if(mode==='Local leads')extra.innerHTML='<p>Public posts mentioning in-store deals. Availability near Hancock has not been confirmed.</p>';
  if(mode==='Free giveaways')extra.innerHTML='<p>Free games and explicitly priced $0 offers, not coupons or free shipping.</p>';
  if(mode==='Newest best drops')extra.innerHTML='<p>Recorded decreases first. Publisher reference-price discounts are listed separately and are not price-history evidence.</p>';
  if(mode==='Radar')extra.innerHTML='<p>Flags drops of 50% against the previous price, 60% against a prior median, or 70% against matched offers. Check for listing changes and conditions.</p>';
}
function intelligence(i,points,s){
  const el=$('#intelligence'),related=data.items.filter(o=>i.peers.includes(o.id));
  el.innerHTML=`<h3>Deal score · ${i.price?i.score+' / 100':'Unpriced'}</h3>
    <p>${i.reasons.map(esc).join(' · ')||'Too little evidence to establish a discount.'}</p>
    <p>${esc(i.condition)} · ${esc(i.stock)} · ${esc(i.store||i.source)}</p>
    ${i.location?'<p>'+esc(i.location)+' · '+esc(i.miles??'Unknown')+' mi · <a target="_blank" rel="noreferrer" href="https://maps.google.com/?q='+encodeURIComponent(i.location)+'">Directions</a></p>':''}
    ${points.length?`<p>Observed at this price ${s.visits} time(s). Last recorded low on ${date(s.lastLow)}.</p>
    <select id="period" aria-label="Chart period">${[0,1,7,30,90,180,365,730].map(d=>'<option value="'+d+'">'+(d?d+' days':'All history')+'</option>').join('')}</select>
    <details><summary>Import earlier observations</summary><p>CSV without a header. Newest first, one ISO timestamp and USD price per line. Use the same listing and condition.</p><form id="import"><textarea required placeholder="2025-01-01T12:00:00Z,49.99"></textarea><button>Import</button></form></details>`:''}
    <h3>Timing &amp; costs</h3><p>${i.anomaly?'Check the exact variant and checkout price.':!s.typical?'Collecting more prices before making a recommendation.':i.price&&i.price<=s.typical*.75?'Strong price relative to earlier observations.':i.price>s.typical*1.1?'Consider waiting. This price is above the prior median.':'Near the usual range or modestly discounted.'}</p>
    <p>${[s.week,s.month].map((v,j)=>v?'A lower price appeared in '+v.rate+'% of '+v.windows+' observed '+(j?30:7)+'-day windows.':'').join(' ')}</p>
    ${i.coupon?'<p>Possible code <b>'+esc(i.coupon)+'</b> · Verify eligibility before ordering.</p>':''}
    <details><summary>Calculate stacked savings</summary><p>Only enter discounts that can be combined and are not included already.</p><form id="cost"><input name="pct" type="number" min="0" max="100" placeholder="Percent off"><input name="fixed" type="number" min="0" placeholder="Coupon $"><input name="ship" type="number" min="0" placeholder="Shipping $"><input name="tax" type="number" min="0" placeholder="Tax %"><output></output></form></details>
    <h3>Compare offers</h3><div id="peers">${related.map(o=>'<p>'+link(o,esc(o.store||o.source)+' '+usd(o.price))+' '+esc(o.title)+'</p>').join('')||'No other confirmed matches yet.'}</div>
    <form id="tag"><input name="tag" placeholder="Shared model + variant" value="${esc(i.tag)}"><button>Match</button></form>
    <p>Apply the same label to identical listings. Condition groups stay separate. Clear to unlink.</p>
    <details><summary>Resale calculator</summary><form id="profit"><input name="sale" type="number" placeholder="Resale price"><input name="fees" type="number" placeholder="Fees %"><input name="cost" type="number" placeholder="Shipping and tax"><output></output></form></details>`;
  $('#tag').onsubmit=async e=>{e.preventDefault();if(await post('/tag',{id:i.id,tag:e.target.elements.tag.value})){dialog.close();render()}};
  $('#cost').oninput=()=>{const f=$('#cost').elements,net=Math.max(0,i.price*(1-Math.min(100,Math.max(0,f.pct.value))/100)-100*f.fixed.value)*(1+f.tax.value/100)+100*f.ship.value;$('#cost output').textContent=i.price?'Estimate '+usd(net):'No starting price'};
  $('#profit').oninput=e=>{const f=$('#profit').elements,net=f.sale.value*(1-f.fees.value/100)*100-i.price-f.cost.value*100;$('#profit output').textContent=i.price&&f.sale.value?'Net '+usd(net)+' · '+Math.round(net/i.price*100)+'% of purchase price':'Enter a resale price'};
  if($('#period')){
    $('#period').onchange=e=>{const d=+e.target.value;$('#graph').innerHTML=chart(points.filter(p=>!d||p[0]>=Date.now()/1000-86400*d))};
    $('#import').onsubmit=async e=>{e.preventDefault();if(await post('/backfill',{id:i.id,rows:$('textarea').value.trim().split(/\r?\n/).map(l=>l.split(','))})){dialog.close();render();detail(findItem(i.id)||i)}};
  }
  if(i.game){
    const target=$('#peers');target.textContent='Checking CheapShark…';
    (pages?game(i.game).then(g=>Response.json(g)):fetch('/compare?id='+encodeURIComponent(i.game))).then(r=>{if(!r.ok)throw Error();return r.json()}).then(g=>{
      target.innerHTML='<p>CheapShark recorded low · '+usd(g.low)+' · '+date(g.date)+'</p>'+g.offers.map(o=>'<p>'+link(o,esc(o.store)+' · '+usd(o.price))+'</p>').join('');
    }).catch(()=>target.textContent='Store comparison unavailable');
  }
}
async function notify(body){
  try{
    await navigator.serviceWorker.register('./sw.js');
    const registration=await navigator.serviceWorker.ready;
    await registration.showNotification('UnderTag',{body});
  }catch{toast('Notifications unavailable on this device')}
}
async function push(enable){
  if(enable&&(!('Notification' in window)||await Notification.requestPermission()!=='granted'))return toast('Notifications unavailable');
  const p=profile();p.notifications=enable;persist(p);
  if(enable)await notify('Alerts enabled while UnderTag is open');
  else toast('Alerts disabled');
}
async function update(clicked=false){
  const before=data?latestServerScan(data.sources):0;
  await load(true);
  if(!clicked||!data)return;
  const last=latestServerScan(data.sources);
  if(last>before){toast('New server scan loaded · '+age(last));return;}
  if(!isScanDelayed(data.sources)){toast('Server scan unchanged · '+age(last));return;}
  toast('Server scan delayed · '+(last?age(last):'not yet scanned')+'. Checking eligible public APIs.');
  const direct=await refreshDirectIfNeeded(true);
  if(direct?.usable)toast('Direct browser check succeeded for '+direct.usable+' public feed(s). Server scan still delayed.');
  else toast('No new server scan yet. Last scan '+(last?age(last):'unavailable')+'.');
}

document.addEventListener('click',e=>{
  if(e.target.dataset.mode){mode=e.target.dataset.mode;feedLimit=60;if(['Free giveaways','Newest best drops'].includes(mode))$('#sort').selectedIndex=0;render()}
  if(e.target.id==='scan')update(true);
  if(['subscribe','unsubscribe'].includes(e.target.id))push(e.target.id==='subscribe');
  if(['quiet','records','returns','radar'].includes(e.target.id))post('/settings',Object.fromEntries(['quiet','records','returns','radar'].map(k=>[k,$('#'+k).checked])));
});
dialog.addEventListener('close',render);
const lowFilters={
  Records:i=>['New low','Matched low'].includes(i.status),
  'New low':i=>i.status==='New low','Matched low':i=>i.status==='Matched low',
  'Within 5%':i=>i.previousLow&&i.price&&i.price<=i.previousLow*1.05,
  'Within 10%':i=>i.previousLow&&i.price&&i.price<=i.previousLow*1.1,
  '30 days':i=>i.windows.includes(30),'90 days':i=>i.windows.includes(90),'1 year':i=>i.windows.includes(365)
};
load();
async function pollPublished(){
  if(document.visibilityState!=='visible'||pollingPublished)return;
  if(pages)showServerStamp();
  if(!pages){await update();return;}
  pollingPublished=true;
  try{
    // A small HEAD check notices new deployments without downloading the full archive every minute.
    if(Date.now()-lastPublishedFetch>=300000){await update();return;}
    const res=await fetch('./deals.json',{method:'HEAD',cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(10000)});
    const next=revision(res);
    if(res.ok&&next&&publishedRevision&&next!==publishedRevision)await update();
  }catch{}finally{pollingPublished=false;}
}
setInterval(()=>pollPublished(),pages?60000:300000);
if(pages)document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')void pollPublished();});
function spark(values){
  const lo=Math.min(...values),hi=Math.max(...values);
  const pts=values.map((v,k)=>[2+68*k/(values.length-1),22-(v-lo)*19/(hi-lo||1)]).join(' ');
  return '<svg width="72" height="25" aria-label="Recent prices"><polyline points="'+pts+'" fill="none" stroke="currentColor" stroke-width="2"/></svg>';
}
async function loadArchive(){
  const request=++archiveRequest;
  const params=new URLSearchParams({offset,q:$('#search').value,source:$('#source').value});
  try{
    const q=params.get('q').trim().toLowerCase(),src=params.get('source');
    const matches=data.items.filter(i=>(!src||i.source===src)&&[i.title,i.product,i.retailer,i.store,i.sku,i.code].join(' ').toLowerCase().includes(q)).sort((a,b)=>b.first-a.first);
    const result={items:matches.slice(offset,offset+40),more:matches.length>offset+40};

    if(request!==archiveRequest||page!=='Archive')return;
    archived=result.items;
    $('#summary').textContent='All observed listings, including expired offers. Prices are the last seen amounts. Select a title to inspect history.';
    const pager='<div class="group pager"><button data-offset="'+Math.max(0,offset-40)+'" '+(!offset?'disabled':'')+'>Previous</button><small>Page '+(1+offset/40)+'</small><button data-offset="'+(offset+40)+'" '+(!result.more?'disabled':'')+'>Next</button></div>';
    list.innerHTML=pager+(archived.map(i=>card(findItem(i.id))).join('')||'<div class="panel">No matching observations.</div>')+pager;
  }catch{if(page==='Archive')$('#summary').textContent='History could not be loaded.'}
}
function tracking(i,timeline){
  const t=i.target;
  const cross=timeline.some(p=>p[2]!==i.id);
  $('#tracking').innerHTML=`<details class="target" ${t?'open':''}><summary>${t?'Edit price alert':'Set a price alert'}</summary>
    <form id="exact"><label>At or below ($)<input name="price" type="number" min=".01" step=".01" value="${t?.ceiling?t.ceiling/100:''}"></label>
    <label>Or near the recorded low<select name="near">${[0,5,10].map(n=>'<option value="'+n+'" '+(n===t?.near?'selected':'')+'>'+(n?'Within '+n+'%':'Off')+'</option>').join('')}</select></label>
    <button class="primary">${t?'Update':'Track price'}</button></form>
    <p>${i.product?'Includes reposts matching '+esc(i.product)+' and condition.':'This listing only.'} Tracking saves this listing. Alerts apply to future observations while the item appears in a feed.</p></details>
    <div class="group actions"><button data-mark="${i.action==='hidden'?'clear':'hidden'}">${i.action==='hidden'?'Unhide':'Hide deal'}</button>
    <button data-mark="${i.action==='bought'?'clear':'bought'}">${i.action==='bought'?'Undo purchase':'Mark purchased'}</button>
    ${timeline.length?'<button id="csv">Export prices</button>':''}</div>
    ${cross?'<details><summary>Matched posts · '+esc(i.product)+' · Low '+usd(Math.min(...timeline.map(p=>p[1])))+'</summary><p>Store identifier and condition match. Verify quantities and terms on each post.</p><table>'+timeline.slice().reverse().map(([stamp,price,id])=>'<tr><td>'+date(stamp)+'</td><td>'+usd(price)+'</td><td>'+(id===i.id?'Here':'<button data-detail="'+id+'">Post</button>')+'</td></tr>').join('')+'</table></details>':''}`;
  $('#exact').onsubmit=async e=>{
    e.preventDefault();
    const f=e.target.elements;
    if(!f.price.value&&!Number(f.near.value))return toast('Enter a target or choose a low range.');
    if(await post('/target',{id:i.id,price:f.price.value,near:f.near.value})){dialog.close();toast('Price alert saved')}
  };
  for(const b of document.querySelectorAll('[data-mark]'))b.onclick=async()=>{
    if(await post('/feedback',{id:i.id,action:b.dataset.mark})){dialog.close();toast(b.dataset.mark==='clear'?'Preference cleared':'Updated in Saved')}
  };
  if($('#csv'))$('#csv').onclick=()=>{
    const csv=['timestamp_utc,usd,listing_id',...timeline.map(([t,p,id])=>[new Date(t*1000).toISOString(),(p/100).toFixed(2),id].join(','))].join('\r\n');
    const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([csv],{type:'text/csv'}));a.download='UnderTag-'+i.id+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000);
  };
}
