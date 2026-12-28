import {scope,archive,seriesFor} from './tracking.js';
import html from './index.html';
import client from './app.js';
import style from './style.css';
import sw from './sw.js';
import {now,normalize,report,cents,game,bestbuy} from './feeds.js';
import {snapshot} from "./snapshot.js";
import {init,points,read,refresh} from './store.js';
import {stats,outlook} from './rank.js';
import {keys,valid,notify} from './push.js';
const manifest={name:'UnderTag',short_name:'UnderTag',start_url:'/',display:'standalone',background_color:'#f5f6f2',theme_color:'#112c24',icons:[{src:'/icon.svg',sizes:'any',type:'image/svg+xml'}]};
const assets=new Map(Object.entries({'/':[html,'text/html'],'/app.js':[client,'text/javascript'],'/style.css':[style,'text/css'],'/sw.js':[sw,'text/javascript'],'/manifest.webmanifest':[JSON.stringify(manifest),'application/manifest+json'],'/icon.svg':['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 36 36"><rect width="36" height="36" rx="7" fill="#112c24"/><path fill="#bcfc78" d="M4 4H20L33 17 17 33 4 20Z"/><circle cx="11" cy="11" r="3"/><path d="M12 22L22 12M17 26L26 17" stroke="#112c24" stroke-width="3"/></svg>','image/svg+xml']}));
const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'self'; img-src https: data:; base-uri 'none'; object-src 'none'; form-action 'self'"};
const json=(v,status=200)=>Response.json(v,{headers,status});
export default {
 async scheduled(event,env,ctx){
   ctx.waitUntil((async()=>{await init(env.DB);await refresh(env,env.PUBLIC_ORIGIN||'https://undertag.invalid')})());
 },
 async fetch(request,env){
  const u=new URL(request.url),route=u.pathname,admin=route.startsWith("/admin/"),path=admin?route.slice(6):route,db=env.DB;
  if(request.method==='GET'&&assets.has(path)){
    const [value,mime]=assets.get(path);
    return new Response(value,{headers:{...headers,'Content-Type':mime+'; charset=utf-8'}});
  }
  if(!admin){
    if(request.method!=='GET')return json({},405);
    if(path==='/data')return json(await snapshot(db,env));
    if(path==='/archive')return json(await archive(db,u,true));
    if(/^\/history\/[a-f0-9]{24}$/.test(path)){
      const id=path.slice(9);
      if(!await db.prepare("SELECT id FROM offers WHERE id=? AND source!='My stores'").bind(id).first())return json({},404);
      return json({points:await points(db,id)});
    }
    if(path==='/compare')try{return json(await game(u.searchParams.get('id')))}catch{return json({},502)}
    return json({},404);
  }
  if(!env.ADMIN_TOKEN||request.headers.get('Authorization')!=='Bearer '+env.ADMIN_TOKEN)return json({},401);
  if(request.method==='POST'&&(request.headers.get('content-type')!=='application/json'||(request.headers.has('Origin')&&request.headers.get('Origin')!==u.origin)))return json({},403);
  await init(db);
  if(request.method==='GET'){
    if(path==='/archive')return json(await archive(db,u));
    if(path==='/data')return json(await read(db,env));
    if(path==='/key')return json({key:(await keys(db)).publicKey});
    if(/^\/history\/[a-f0-9]{24}$/.test(path)){
      const id=path.split('/')[2],p=await points(db,id),row=await db.prepare('SELECT value,active FROM offers WHERE id=?').bind(id).first();
      const item=row&&JSON.parse(row.value);
      const offer=row&&JSON.parse(row.value),target=offer?await db.prepare('SELECT * FROM targets WHERE scope=?').bind(scope(offer)).first():null;
      const timeline=await seriesFor(db,id);
      return json({offer,target,timeline,points:p,week:outlook(p,7),month:outlook(p,30),stats:stats(p,now(),row?.active&&item.price?item.seen:null)});
    }
    try{
      if(path==='/compare')return json(await game(u.searchParams.get('id')));
      if(path==='/bestbuy')return json(await bestbuy(env,u.searchParams.get('q')||''));
    }catch{return json({},502)}
    return json({},404);
  }
  if(request.method!=='POST')return json({},405);
  if(path==='/refresh')return json(await refresh(env,u.origin));
  try{
    const text=await request.text();if(text.length>90000)throw Error();
    const b=JSON.parse(text),id=String(b.id||'');
    if(path==='/target'){
      const row=await db.prepare('SELECT value FROM offers WHERE id=?').bind(id).first();
      if(!row)throw Error();
      const key=scope(JSON.parse(row.value)),ceiling=cents(b.price),near=Number(b.near||0);
      if(b.remove)await db.prepare('DELETE FROM targets WHERE scope=?').bind(key).run();
      else{
        if((b.price&&!ceiling)||(!ceiling&&!near)||![0,5,10].includes(near))throw Error();
        await db.batch([db.prepare('INSERT OR REPLACE INTO targets VALUES(?,?,?,?)').bind(key,id,ceiling,near),db.prepare('UPDATE offers SET saved=1 WHERE id=?').bind(id)]);
      }
    }else if(path==='/feedback'){
      if(!['hidden','bought','clear'].includes(b.action))throw Error();
      if(b.action==='clear')await db.prepare('DELETE FROM feedback WHERE item=?').bind(id).run();
      else await db.batch([db.prepare('INSERT OR REPLACE INTO feedback VALUES(?,?)').bind(id,b.action),db.prepare('UPDATE offers SET saved=1 WHERE id=?').bind(id)]);
    }else if(path==='/save')await db.prepare('UPDATE offers SET saved=? WHERE id=?').bind(+!!b.saved,id).run();
    else if(path==='/tag')await db.prepare('UPDATE offers SET tag=? WHERE id=?').bind(b.tag.trim().toLowerCase().slice(0,80),id).run();
    else if(path==='/rule'){
      const k=b.keyword.trim().slice(0,150),price=cents(b.price),off=Number(b.discount||0);
      if((b.price&&!price)||(!k&&!price&&!off&&!b.lows)||!Number.isInteger(off)||off<0||off>100)throw Error();
      await db.prepare('INSERT INTO rules(keyword,ceiling,lows,discount) VALUES(?,?,?,?)').bind(k,price,+!!b.lows,off).run();
    }else if(path==='/remove')await db.prepare('DELETE FROM rules WHERE id=?').bind(id).run();
    else if(path==='/settings')await db.prepare("INSERT OR REPLACE INTO prefs VALUES('settings',?)").bind(JSON.stringify({quiet:!!b.quiet,records:b.records!==false,returns:b.returns!==false,radar:b.radar!==false})).run();
    else if(path==='/report'){
      if(!b.length||b.length>100)throw Error();
      const rows=await normalize('My stores',b.map(report));
      if(!rows.length)throw Error();
      const result=await refresh(env,u.origin,rows);
      return json(result,result.busy?409:200);
    }else if(path==='/backfill'){
      const p=await points(db,id);
      if(!p.length||!b.rows.length||b.rows.length>250)throw Error();
      let last=p[0][0];
      const ops=b.rows.map(([date,usd])=>{
        const t=Math.floor(Date.parse(date)/1000),price=cents(usd);
        if(!price||!Number.isFinite(t)||t>=last||!/(Z|[+-]\d\d:\d\d)$/.test(date))throw Error();
        last=t;return db.prepare('INSERT INTO history VALUES(?,?,?)').bind(id,t,price);
      });
      await db.batch(ops);
    }else if(path==='/subscribe'||path==='/unsubscribe'){
      if(!valid(b))throw Error();
      if(path==='/unsubscribe')await db.prepare('DELETE FROM devices WHERE id=?').bind(b.endpoint).run();
      else{
        const result=await notify(db,'UnderTag alerts are enabled',u.origin,env,b);
        if(!result.sent)return json(result,502);
        await db.prepare('INSERT OR REPLACE INTO devices VALUES(?,?)').bind(b.endpoint,JSON.stringify(b)).run();
      }
    }else return json({},404);
    return json({ok:true});
  }catch{return json({error:'Invalid entry or unavailable service'},400)}
 }
};
