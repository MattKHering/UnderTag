import {scope,schema,targetHit,enrich} from './tracking.js';
import {sources,now,download} from './feeds.js';
import {rank,matches} from './rank.js';
import {notify} from './push.js';
import {isDue} from './scan-policy.js';
export async function init(db){
  await db.batch([
    'CREATE TABLE IF NOT EXISTS prefs(id TEXT PRIMARY KEY,value TEXT)',
    'CREATE TABLE IF NOT EXISTS devices(id TEXT PRIMARY KEY,value TEXT)',
    'CREATE TABLE IF NOT EXISTS scans(source TEXT PRIMARY KEY,checked INTEGER,success INTEGER,count INTEGER,error TEXT)',
    'CREATE TABLE IF NOT EXISTS offers(id TEXT PRIMARY KEY,source TEXT,active INTEGER,saved INTEGER DEFAULT 0,value TEXT,tag TEXT,first INTEGER)',
    ...schema,
    'CREATE TABLE IF NOT EXISTS history(id TEXT,stamp INTEGER,price INTEGER,PRIMARY KEY(id,stamp))',
    'CREATE TABLE IF NOT EXISTS rules(id INTEGER PRIMARY KEY,keyword TEXT,ceiling INTEGER,lows INTEGER,discount INTEGER)',
    'CREATE TABLE IF NOT EXISTS alerts(id INTEGER PRIMARY KEY,item TEXT,stamp INTEGER,price INTEGER,reason TEXT,UNIQUE(item,stamp))',
    'CREATE TABLE IF NOT EXISTS exposure(uid TEXT PRIMARY KEY,early INTEGER,front INTEGER)',
    'CREATE INDEX IF NOT EXISTS live_idx ON offers(active,saved)',
  ].map(q=>db.prepare(q)));
}
export const points=async(db,id)=>(await db.prepare('SELECT stamp,price FROM history WHERE id=? ORDER BY stamp').bind(id).all()).results.map(r=>[r.stamp,r.price]);
export async function read(db,env){
  const [scans,offers,hist,rules,alerts,prefs,leads,totals,targets,feedback,related]=await db.batch([
    'SELECT * FROM scans','SELECT * FROM offers WHERE active=1 OR saved=1',
    'SELECT h.* FROM history h JOIN offers o ON o.id=h.id WHERE o.active=1 OR o.saved=1 ORDER BY h.stamp',
    'SELECT * FROM rules','SELECT a.*,o.value FROM alerts a JOIN offers o ON o.id=a.item ORDER BY a.id DESC LIMIT 100',
    "SELECT * FROM prefs WHERE id IN ('delivery','settings')",
    'SELECT count(*) n, avg(front-early) seconds FROM exposure WHERE front>early',
    'SELECT source,count(*) total,sum(first>=unixepoch()-86400) recent FROM offers GROUP BY source',
    'SELECT t.*,o.value FROM targets t JOIN offers o ON o.id=t.item',
    'SELECT * FROM feedback',
    `SELECT m.id,h.stamp,h.price FROM products m JOIN offers o ON o.id=m.id
     JOIN products p ON m.scope=p.scope JOIN history h ON h.id=p.id
     WHERE (o.active=1 OR o.saved=1) AND p.id<>m.id ORDER BY h.stamp`
  ].map(q=>db.prepare(q)));
  const when=now();
  const health=Object.entries(sources).map(([source,[,interval,key]])=>{
    const h=scans.results.find(s=>s.source===source)||{};
    return {source,...h,interval,state:key&&!env[key]?(source==='Woot'?'Key needed':'Feed needed'):h.error?'Retrying':!h.success?'Starting':when-h.success>Math.max(7200,interval*2)?'Stale':'Online'};
  });
  const series=new Map(),groups=new Map();
  for(const r of hist.results){if(!series.has(r.id))series.set(r.id,[]);series.get(r.id).push([r.stamp,r.price])}
  const original=new Map(series);
  for(const r of related.results){
    const old=series.get(r.id)||[];
    if(old===original.get(r.id))series.set(r.id,old.slice());
    if(!series.has(r.id))series.set(r.id,[]);
    series.get(r.id).push([r.stamp,r.price]);
  }
  for(const id of new Set(related.results.map(x=>x.id))){
    const own=original.get(id)||[],last=own.at(-1);
    if(!last){series.delete(id);continue}
    const values=series.get(id).filter(p=>p[0]<last[0]).sort((a,b)=>a[0]-b[0]);
    series.set(id,[...values,last]);
  }
  const rows=offers.results.map(r=>{
    const o=JSON.parse(r.value);
    const key=r.tag?'manual:'+r.tag:o.game?'game:'+o.game:o.code?'gtin:'+o.code+':'+o.variant:'';
    const group=key?JSON.stringify([key,o.condition]):'';
    const live=!!r.active&&(!o.expires||o.expires>when)&&(o.source==='My stores'||health.some(s=>s.source===o.source&&s.state==='Online'));
    const i={...o,group,live,tag:r.tag||'',saved:r.saved,first:r.first};
    if(group){if(!groups.has(group))groups.set(group,[]);groups.get(group).push(i)}
    return i;
  });
  const early=new Set(rows.filter(x=>x.live&&x.source==='Slickdeals').map(x=>x.uid));
  const items=rows.filter(x=>x.saved||x.source!=='Frontpage'||!early.has(x.uid)).map(i=>rank(i,series.get(i.id)||[],groups.get(i.group)||[],when)).sort((a,b)=>b.published-a.published);
  const goals=targets.results.map(({value,...t})=>({...t,title:JSON.parse(value).title}));
  for(const i of items)i.watch=rules.results.some(r=>matches(r,i));
  enrich(items,series,goals,feedback.results);
  for(const i of items)i.watch=!!(i.watch||i.target);
  return {items,targets:goals,lead:leads.results[0],totals:totals.results,sources:health,rules:rules.results,bestbuy:!!env.BESTBUY_API_KEY,
    ...Object.fromEntries(prefs.results.map(p=>[p.id,JSON.parse(p.value)])),
    alerts:alerts.results.map(({value,...a})=>({...a,title:JSON.parse(value).title,url:JSON.parse(value).url}))};
}
export async function ingest(db,source,rows,stamp){
  const ops=[];
  if(source!=='My stores')ops.push(db.prepare('UPDATE offers SET active=0 WHERE source=?').bind(source));
  for(const row of rows){
    if(source==='Frontpage'||source==='Slickdeals'){
      const field=source==='Frontpage'?'front':'early';
      ops.push(db.prepare(`INSERT INTO exposure(uid,${field}) VALUES(?,?) ON CONFLICT(uid) DO UPDATE SET ${field}=COALESCE(${field},excluded.${field})`).bind(row.uid,stamp));
    }
    ops.push(db.prepare(`INSERT INTO offers(id,source,value,active,first) VALUES(?,?,?,1,?)
      ON CONFLICT(id) DO UPDATE SET active=1,value=CASE WHEN json_extract(excluded.value,'$.product')='' AND json_extract(offers.value,'$.product') IS NOT NULL
      THEN json_set(excluded.value,'$.product',json_extract(offers.value,'$.product')) ELSE excluded.value END`).bind(row.id,source,JSON.stringify(row),stamp));
    if(row.product){
      ops.push(db.prepare('INSERT OR IGNORE INTO products VALUES(?,?)').bind(row.id,scope(row)));
      ops.push(db.prepare('UPDATE OR IGNORE targets SET scope=? WHERE scope=?').bind(scope(row),row.id));
    }
    if(row.price)ops.push(db.prepare(`INSERT OR IGNORE INTO history SELECT ?,?,?
      WHERE COALESCE((SELECT price FROM history WHERE id=? ORDER BY stamp DESC LIMIT 1),-1)<>?`).bind(row.id,stamp,row.price,row.id,row.price));
  }
  ops.push(db.prepare('INSERT OR REPLACE INTO scans VALUES(?,?,?,?,NULL)').bind(source,stamp,stamp,rows.length));
  await db.batch(ops);
}
export async function refresh(env,origin,manual){
  const db=env.DB, stamp=now();
  const lease=await db.prepare(`INSERT INTO prefs VALUES('lease',?) ON CONFLICT(id) DO UPDATE SET value=excluded.value WHERE CAST(value AS INTEGER)<?`).bind(String(stamp),stamp-60).run();
  if(!lease.meta.changes)return {busy:true};
  try{
    const before=await read(db,env),old=new Map(before.items.map(i=>[i.id,i]));
    if(manual)await ingest(db,'My stores',manual,stamp);
    else {
      const due=before.sources.filter(h=>isDue(h,stamp));
      await Promise.all(due.map(async h=>{
        try{await ingest(db,h.source,await download(h.source,env),stamp)}
        catch(e){
          const msg=/^(?:HTTP \d{3}(?: · Retry after \d+s)?|Empty feed|Unexpected feed|Invalid report)$/.test(e.message)?e.message:'Check source availability or format';
          await db.prepare(`INSERT INTO scans VALUES(?,?,NULL,0,?) ON CONFLICT(source) DO UPDATE SET checked=excluded.checked,error=excluded.error`).bind(h.source,stamp,msg).run();
        }
      }));
    }
    const after=await read(db,env),fresh=[];
    for(const i of after.items){
      if(!i.live||!i.price||i.seen<stamp||i.action==='hidden')continue;
      const last=old.get(i.id);
      const restock=!!last&&!last.live&&last.saved&&before.sources.some(h=>h.source===i.source&&h.state==='Online');
      if(!restock&&(last?.price===i.price||(!last&&i.first<stamp&&!i.target)))continue;
      const settings=after.settings||{};
      const reason=[targetHit(i.target,i,last),restock&&settings.returns!==false?'Saved listing returned':'',i.anomaly&&settings.radar!==false?'Possible pricing error':'',settings.records!==false&&['New low','Matched low'].includes(i.status)?i.status:'',after.rules.some(r=>matches(r,i))&&(!last||i.price<last.price||!last.watch)?'Watchlist':''].filter(Boolean).join(' · ');
      if(reason){
        const key=(['Frontpage','Slickdeals'].includes(i.source)?'thread:'+i.uid:i.id)+':'+i.price;
        if(!fresh.some(x=>x.alertKey===key))fresh.push({...i,reason,alertKey:key});
      }
    }
    if(fresh.length){
      await db.batch(fresh.map(i=>db.prepare('INSERT OR IGNORE INTO alerts(item,stamp,price,reason) VALUES(?,?,?,?)').bind(i.id,stamp,i.price,i.reason)));
      const top=fresh.sort((a,b)=>b.score-a.score)[0],hour=Number(new Intl.DateTimeFormat('en-US',{hour:'numeric',hourCycle:'h23',timeZone:'America/Detroit'}).format(new Date()));
      const muted=after.settings?.quiet&&(hour>=22||hour<7)&&!fresh.some(i=>i.anomaly);
      const result=muted?{muted:true}:await notify(db,top.reason+' • $'+(top.price/100).toFixed(2)+' '+top.title+(fresh.length>1?' + '+(fresh.length-1)+' more':'')+' '+origin+'/#Alerts',origin,env);
      await db.prepare("INSERT OR REPLACE INTO prefs VALUES('delivery',?)").bind(JSON.stringify({...result,stamp})).run();
    }
    return {stamp,count:after.items.filter(i=>i.live).length,sources:after.sources,alerts:fresh.length};
  }finally{await db.prepare("DELETE FROM prefs WHERE id='lease' AND value=?").bind(String(stamp)).run()}
}
