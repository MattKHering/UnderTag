const $=s=>document.querySelector(s), list=$('#list'), dialog=$('dialog');
const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const usd=n=>n==null?'—':(n/100).toLocaleString('en-US',{style:'currency',currency:'USD'});
const date=t=>t?new Date(t*1000).toLocaleString():'Pending';
const age=t=>{const m=Math.max(0,Math.floor((Date.now()/1000-t)/60));return m<60?m+'m ago':m<1440?Math.floor(m/60)+'h ago':Math.floor(m/1440)+'d ago'};
const link=(i,label='Open')=>'<a target="_blank" rel="noopener noreferrer" href="'+esc(i.url)+'">'+label+'</a>';
let data, page='Feed', lastAlert, request=0;
const names={Feed:'Live deals',Lows:'Record lows',Saved:'Saved deals',Alerts:'Watchlist & alerts',Sources:'Source health'};
function toast(msg){$('#toast').textContent=msg;setTimeout(()=>$('#toast').textContent='',4200)}
async function load(){
  const id=++request;
  try{
    const res=await fetch('/data');
    if(!res.ok)throw Error();
    const next=await res.json();
    if(id!==request)return;
    if(!data)$('#source').insertAdjacentHTML('beforeend',next.sources.map(s=>'<option>'+esc(s.source)+'</option>').join(''));
    data=next;
    const latest=data.alerts[0];
    if(lastAlert!=null && latest?.id>lastAlert)toast(latest.reason+' · '+latest.title);
    lastAlert=latest?.id||0;
    $('#health').textContent='● '+data.sources.filter(s=>s.state==='Online').length+' / '+data.sources.length+' sources';
    if(!document.activeElement.closest('form') && !dialog.open) render();
  }catch{$('#stamp').textContent='OFFLINE • DISPLAYED DATA MAY BE STALE'}
}
async function post(path,body){
  try{
    const r=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
    if(!r.ok)throw Error();
    document.activeElement.blur();await load();
  }catch{toast('Could not save. Check the values and connection.')}
}
function card(i){
  return `<div class="row"><div class="thumb">${i.image?'<img loading="lazy" src="'+esc(i.image)+'" alt="">':esc(i.source[0])}</div>
    <div class="grow"><div class="meta">${esc(i.source)} · ${age(i.published)} ${i.live?'':'· Last seen '+age(i.seen)}</div>
    <button class="title" data-detail="${i.id}">${esc(i.title)}</button>
    ${i.status?'<span class="badge">'+i.status+'</span>':''}</div>
    <div class="price">${usd(i.price)}</div>
    <button class="star" aria-label="${i.saved?'Unsave':'Save'}" data-save="${i.id}">${i.saved?'★':'☆'}</button>${link(i)}</div>`;
}
function render(){
  if(!data)return;
  document.querySelectorAll('[data-page]').forEach(b=>b.classList.toggle('active',b.dataset.page===page));
  $('#heading').textContent=names[page];
  $('#stamp').textContent='PERSONAL MONITOR  /  '+new Date().toLocaleTimeString();
  $('#filters').style.display=['Alerts','Sources'].includes(page)?'none':'';
  const info=$('#summary');
  if(page==='Sources'){
    info.textContent='Checks run while the local server is running. Listings can expire between checks.';
    list.innerHTML=data.sources.map(s=>`<div class="panel"><b>${esc(s.source)}</b> · ${s.state} · Every ${s.interval/60} min
      <p>${s.count??0} listings · Last successful scan ${date(s.success)}</p>${esc(s.error||'')}
      ${s.source==='Woot'?'<p>First page only. Set WOOT_API_KEY on the server to enable.</p>':''}</div>`).join('');
    return;
  }
  if(page==='Alerts'){
    info.textContent='New and matched record lows are automatic. Rules flag future priced listings and drops. Alerts stay in this inbox.';
    list.innerHTML=`<form class="panel"><input name="keyword" aria-label="Keyword" maxlength="100" placeholder="Keyword or model">
      <input name="price" type="number" step=".01" min=".01" placeholder="Max price in USD" aria-label="Price">
      <label><input name="lows" type="checkbox"> Record lows only</label><button class="primary">Add rule</button></form>
      ${data.rules.map(r=>'<div class="panel group"><div>'+esc(r.keyword||'All titles')+' · '+(r.ceiling?usd(r.ceiling):'Any price')+(r.lows?' · Lows only':'')+'</div><button data-remove="'+r.id+'">Remove</button></div>').join('')}
      <h2>Recent alerts</h2>${data.alerts.map(a=>'<div class="panel"><small>'+esc(a.reason)+' · '+date(a.stamp)+'</small><h3>'+usd(a.price)+' · '+esc(a.title)+'</h3>'+link(a)+'</div>').join('')||'<p>No alerts yet.</p>'}`;
    $('form').onsubmit=e=>{
      e.preventDefault();const f=e.target.elements;
      if(!f.keyword.value.trim()&&!f.price.value)return toast('Enter a keyword or a price.');
      post('/rule',{keyword:f.keyword.value,price:f.price.value,lows:f.lows.checked});
    };
    return;
  }
  const q=$('#search').value.toLowerCase().trim(),src=$('#source').value,max=$('#max').value;
  const items=data.items.filter(i=>(page==='Saved'?i.saved:i.live)&&(page!=='Lows'||['New low','Matched low'].includes(i.status))
      &&(!src||src===i.source)&&(!max||(i.price!=null&&i.price<=Math.round(max*100)))
      &&(i.title+' '+i.source).toLowerCase().includes(q));
  const dir=$('#sort').selectedIndex;
  if(dir) items.sort((a,b)=>a.price==null?1:b.price==null?-1:(a.price-b.price)*(dir===1?1:-1));
  info.textContent=items.length+' listings · Select a title for price history. Confirm price and availability at the store.';
  list.innerHTML=items.map(card).join('')||'<div class="panel">'+(page==='Lows'?'A first price sets the baseline. A later drop or return to a previous low will appear here.':page==='Saved'?'Star a listing to keep it here.':'No matching listings. Check filters or source health.')+'</div>';
}
function chart(points){
  if(points.length<2)return '<p>Waiting for the next price change.</p>';
  const prices=points.map(p=>p[1]),min=Math.min(...prices),max=Math.max(...prices);
  const coords=points.map(([t,p])=>[10+460*(t-points[0][0])/(points.at(-1)[0]-points[0][0]),109-98*(p-min)/(max-min||1)]);
  return `<svg viewBox="0 0 480 120" role="img" aria-label="Observed price changes"><polyline points="${coords.join(' ')}" stroke="#247451" stroke-width="3" fill="none"/>${coords.map(([x,y],j)=>'<circle cx="'+x+'" cy="'+y+'" r="5" fill="#164531"><title>'+date(points[j][0])+' · '+usd(points[j][1])+'</title></circle>').join('')}</svg>`;
}
async function detail(i){
  const r=await fetch('/history/'+i.id);
  if(!r.ok)return toast('History unavailable');
  const {points,stats:s}=await r.json();
  const metrics={'Latest observed':points.at(-1)?.[1],'Previous price':s.previous,'Recorded low':s.low,'Prior low':s.previousLow,'Recorded high':s.high,'Median':s.median};
  $('article').innerHTML=`<small>${esc(i.source)} · Seen ${age(i.seen)}</small><h2>${esc(i.title)}</h2>
    ${points.length?`<div class="group">${Object.entries(metrics).map(([k,v])=>'<div><small>'+k+'</small><b>'+usd(v)+'</b></div>').join('')}</div>
    <p>Recorded since ${date(s.first)} · This listing only</p>${chart(points)}
    <p>Prices reflect listing headlines or offer data and any imported observations. Gaps are unknown. Statistics use recorded events.</p>
    <details><summary>Past prices & period lows</summary><p>${Object.entries(s.lows).map(([k,v])=>k+'d '+usd(v)).join(' · ')}</p>
    <table><tbody>${points.reverse().map(([t,p])=>'<tr><td>'+date(t)+'</td><td>'+usd(p)+'</td></tr>').join('')}</tbody></table></details>`:'<p>No unambiguous price recorded yet.</p>'}
    <p>Listing ID <code>${i.id}</code></p>${link(i,'View listing')}`;
  dialog.showModal();
}
document.addEventListener('click',e=>{
  const d=e.target.dataset;
  if(d.page){page=d.page;render()}
  if(d.save)post('/save',{id:d.save,saved:!data.items.find(i=>i.id===d.save).saved});
  if(d.remove)post('/remove',{id:d.remove});
  if(d.detail)detail(data.items.find(i=>i.id===d.detail)).catch(()=>toast('History unavailable'));
});
list.addEventListener('error',e=>{if(e.target.tagName==='IMG')e.target.parentNode.textContent=e.target.closest('.row').querySelector('.meta').textContent[0]},true);
$('#close').onclick=()=>dialog.close();
$('#filters').oninput=render;
load();setInterval(load,20000);
