import {rank,matches,stats,outlook} from './rank.js';
import {enrich,scope,targetHit} from './tracking.js';
import {now,sources,cents,normalize,report} from './feeds.js';
const key='undertag.profile.v1';
export function profile(){
  let raw;
  try{raw=JSON.parse(localStorage.getItem(key))}catch{}
  return {saved:{},tags:{},feedback:{},rules:[],targets:[],reports:{},imports:{},alerts:[],settings:{},...raw};
}
export function persist(p){localStorage.setItem(key,JSON.stringify(p))}
export async function change(p,path,b,i){
  const id=b.id;
  switch(path){
    case '/save':p.saved[id]=b.saved;break;
    case '/tag':p.tags[id]=b.tag.trim().toLowerCase().slice(0,80);break;
    case '/feedback':p.feedback[id]=b.action==='clear'?'':b.action;p.saved[id]=true;break;
    case '/settings':p.settings=b;break;
    case '/rule':p.rules.push({id:Date.now(),keyword:b.keyword.trim(),ceiling:cents(b.price),lows:b.lows,discount:+b.discount});break;
    case '/remove':p.rules=p.rules.filter(r=>r.id!==+id);break;
    case '/target':{
      p.targets=p.targets.filter(t=>t.item!==id&&(!i||t.scope!==scope(i)));
      if(!b.remove){
        if(!i||(!cents(b.price)&&!+b.near))throw Error();
        p.targets.push({scope:scope(i),item:id,title:i.title,ceiling:cents(b.price),near:+b.near});p.saved[id]=true;
      }
      break;
    }
    case '/report':{
      const [row]=await normalize('My stores',b.map(report));
      if(!row)throw Error();
      const old=p.reports[row.id];
      if(old&&old.price!==row.price)(p.imports[row.id]??=[]).push([old.seen,old.price]);
      p.reports[row.id]={...row,active:1,first:old?.first||row.seen};
      break;
    }
    case '/backfill':{
      let last=i.points[0][0];
      if(b.rows.length>250)throw Error();
      const points=b.rows.map(([date,v])=>{
        const t=Date.parse(date)/1000;
        if(!(t<last)||!cents(v)||!/(Z|[+-]\d\d:\d\d)$/.test(date))throw Error();
        last=t;return [t,cents(v)];
      });
      p.imports[id]=points.concat(p.imports[id]||[]);break;
    }
    default:throw Error();
  }
  persist(p);
}
export function dashboard(raw,p){
  const stamp=now(),series=new Map(),groups=new Map(),products=new Map();
  const configuredPartners=(raw.partnerSources||[]).filter(p=>typeof p.source==='string'&&p.source.endsWith(' API')&&Number.isFinite(p.interval));
  const sourceRegistry=[...Object.entries(sources),...configuredPartners.map(p=>[p.source,['',p.interval]])];
  const health=sourceRegistry.map(([source,[,interval,key]])=>{
    const h=raw.scans.find(s=>s.source===source)||{};
    const state=key&&!raw.enabled?.includes(key)?(source==='Woot'?'Key needed':'Feed needed'):h.error?'Retrying':!h.success?'Starting':stamp-h.success>Math.max(7200,interval*2)?'Stale':'Online';
    return {source,...h,interval,state};
  });
  const rows=[...raw.rows,...Object.values(p.reports)].map(o=>{
    const tag=p.tags[o.id]||'';
    const group=tag?'manual:'+tag:o.game?'game:'+o.game:o.code?'gtin:'+o.code+':'+o.variant:o.product;
    const live=!!o.active&&(!o.expires||o.expires>stamp)&&(o.source==='My stores'||health.some(h=>h.source===o.source&&h.state==='Online'));
    const i={...o,live,tag,saved:!!p.saved[o.id],points:[...p.imports[o.id]||[]],group:group&&JSON.stringify([group,o.condition])};
    if(o.source==='My stores')i.points.push([o.seen,o.price]);
    if(group){if(!groups.has(i.group))groups.set(i.group,[]);groups.get(i.group).push(i)}
    return i;
  });
  const byId=new Map(rows.map(i=>[i.id,i]));
  for(const h of raw.history)byId.get(h.id)?.points.push([h.stamp,h.price]);
  for(const i of rows){
    i.points.sort((a,b)=>a[0]-b[0]);
    const k=scope(i);
    if(!products.has(k))products.set(k,[]);
    for(const [t,v] of i.points)products.get(k).push([t,v,i.id]);
  }
  const early=new Set(rows.filter(i=>i.live&&i.source==='Slickdeals').map(i=>i.uid));
  const items=rows.map(i=>{
    const timeline=products.get(scope(i)).sort((a,b)=>a[0]-b[0]);
    const last=i.points.at(-1);
    const history=last?[...timeline.filter(a=>a[0]<last[0]),last]:[];
    series.set(i.id,history);
    const item=rank(i,history,groups.get(i.group)||[],stamp);
    item.timeline=timeline;
    item.duplicate=i.source==='Frontpage'&&early.has(i.uid);
    item.watch=p.rules.some(r=>matches(r,item));
    return item;
  }).sort((a,b)=>b.published-a.published);
  enrich(items,series,p.targets,Object.entries(p.feedback).map(([item,action])=>({item,action})));
  const previous=p.previous||{},current={},fresh=[];
  for(const i of items){
    const ruleHit=i.watch; i.watch=!!(ruleHit||i.target);
    const last=previous[i.id];
    if(!i.live||!i.price||i.duplicate||i.action==='hidden'){
      if(last&&health.some(h=>h.source===i.source&&h.state!=='Online'))current[i.id]=last;
      continue;
    }
    current[i.id]={price:i.price};
    if(last?.price===i.price)continue;
    const reason=targetHit(i.target,i,last)||(ruleHit&&(!last||i.price<last.price)?'Watchlist':i.saved&&!last&&p.previous&&p.settings.returns!==false&&i.first<p.checked?'Saved listing returned':i.anomaly&&p.settings.radar!==false?'Possible pricing error':p.settings.records!==false&&['New low','Matched low'].includes(i.status)?i.status:'');
    if(reason&&p.previous)fresh.push({reason,id:Date.now()+fresh.length,item:i.id,stamp,title:i.title,url:i.url,price:i.price});
  }
  p.previous=current;p.checked=stamp;
  p.alerts=[...fresh.reverse(),...p.alerts].slice(0,100);
  const leads=raw.exposure.filter(r=>r.early&&r.front>r.early);
  const totals=health.map(({source})=>{const a=rows.filter(i=>i.source===source);return {source,total:a.length,recent:a.filter(i=>i.first>=stamp-86400).length}});
  return {items,sources:health,totals,lead:{n:leads.length,seconds:leads.reduce((v,r)=>v+r.front-r.early,0)/leads.length},alerts:p.alerts,rules:p.rules,targets:p.targets,settings:p.settings,fresh};
}
export function details(i){
  const {points,timeline,target}=i;
  return {points,timeline,target,offer:i,stats:stats(points,now(),i.seen),week:outlook(points,7),month:outlook(points,30)};
}

