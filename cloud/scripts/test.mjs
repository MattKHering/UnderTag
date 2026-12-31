import test from 'node:test';
import assert from 'node:assert/strict';
import {localDB} from './local.mjs';
import app from '../dist/server/index.js';
import {headline,normalize,report,parse} from '../worker/feeds.js';
import {rank,stats,matches} from '../worker/rank.js';
import {keys,valid} from '../worker/push.js';
import {buildPushPayload} from '@block65/webcrypto-web-push';
const url='https://example.org';
const env={DB:localDB(),ADMIN_TOKEN:"test"};
const api=(path,body)=>app.fetch(new Request(url+"/admin"+path,body?{method:'POST',headers:{Authorization:'Bearer test','Content-Type':'application/json'},body:JSON.stringify(body)}:{headers:{Authorization:"Bearer test"}}),env);
test('profile and report ingestion',async()=>{
 assert.equal((await api('/rule',{keyword:'monitor & !stand',price:'500'})).status,200);
 const row={title:'Monitor',store:'shop',location:'Local',usd:'244.99',url,sku:'3',code:'123456789012',observed:new Date().toISOString()};
 const r=await api('/report',[row,{...row,store:'shop2',usd:'999.99'},{...row,store:'shop3',condition:'Open box'}]);
 assert.equal(r.status,200);
 const state=await (await api('/data')).json();
 assert.equal(state.items.length,3);
 const item=state.items.find(i=>i.store==='shop');
 assert.equal(item.peers.length,1);
 assert.equal(item.anomaly,true);
 assert.equal(state.alerts.length,2);
 const id=item.id;
 assert.equal((await api('/backfill',{id,rows:[['2020-01-01T00:00:00Z','799']]})).status,200);
 const history=await (await api('/history/'+id)).json();
 assert.equal(history.stats.status,'New low');
 assert.equal(history.stats.previous,79900);
 assert.equal((await api('/save',{id,saved:true})).status,200);
 assert.equal((await api('/report',[{...row,url:'javascript:alert()'}])).status,400);
});
test('headline and XML',()=>{
 assert.equal(headline('Laptop $1,299.99'),129999);
 assert.equal(headline('Get $50 off'),null);
 assert.equal(parse('Slickdeals','<rss><channel><item><title>Disk $42</title><link>https://example.org</link></item></channel></rss>')[0].price,4200);
});
test('price records and anomalies',()=>{
 assert.equal(stats([[1,5]],3).status,'');
 assert.equal(stats([[1,5],[2,9],[3,5]],4).status,'Matched low');
 assert.equal(rank({price:300,title:'item'},[[1,700],[2,300]],[],3).anomaly,true);
 assert.equal(rank({price:300,title:'deposit'},[[1,700],[2,300]],[],3).anomaly,false);
 assert.equal(matches({keyword:'laptop & !used | console'},{title:'Used laptop'}),false);
});
test('web push payload generation',async()=>{
 const k=await keys(env.DB);
 const sub={endpoint:'https://web.push.apple.com/x',keys:{p256dh:k.publicKey,auth:'AAAAAAAAAAAAAAAAAAAAAA'}};
 assert.ok(valid(sub));
 const payload=await buildPushPayload({data:'test',options:{ttl:900}},sub,{...k,subject:url});
 assert.equal(payload.method.toUpperCase(),'POST');
 assert.ok(!valid({...sub,endpoint:'http://127.0.0.1'}));
});

import {identity,scope,targetHit} from '../worker/tracking.js';
import {ingest,read,init,refresh} from '../worker/store.js';
test('accept only a single retailer product ID, never guesses from similar names',()=>{
 const a='https://www.amazon.com/dp/B0ABCDEF12?ref=x',w='https://www.walmart.com/ip/Desk/12345678';
 assert.equal(identity('https://slickdeals.net/click?url='+encodeURIComponent(a),'Desk'),'ASIN B0ABCDEF12');
 assert.equal(identity(w,'Desk'),'Walmart 12345678');
 assert.equal(identity(a+' '+w,'Desk'),'');
 assert.equal(identity('https://notamazon.com/dp/B0ABCDEF12','Desk'),'');
 assert.equal(identity(a,'Various sizes'),'');
});
test('history survives feed rotation, follows exact products and keeps conditions separate',async()=>{
 const e={DB:localDB(),ADMIN_TOKEN:"test"},db=e.DB;await init(db);
 const row={uid:'1',title:'Desk',url,price:8999,product:'Walmart 12345678'};
 const t=Math.floor(Date.now()/1000);
 const [a,b,c]=await normalize('Meh',[row,{...row,uid:'2',price:4000},{...row,uid:'3',price:800,condition:'Open box'}]);
 await ingest(db,'Meh',[a],t-100);
 const call=(path,body)=>app.fetch(new Request(url+"/admin"+path,body?{method:'POST',headers:{Authorization:'Bearer test','Content-Type':'application/json'},body:JSON.stringify(body)}:{headers:{Authorization:"Bearer test"}}),e);
 assert.equal((await call('/target',{id:a.id,price:'45',near:5})).status,200);
 await ingest(db,'Meh',[b,c],t);
 const state=await read(db,e);
 const second=state.items.find(i=>i.id===b.id),third=state.items.find(i=>i.id===c.id);
 assert.equal(second.previous,8999);
 assert.equal(second.status,'New low');
 assert.equal(second.target.ceiling,4500);
 assert.equal(third.status,'');
 assert.equal(third.target,undefined);
 assert.equal((await (await call('/history/'+b.id)).json()).timeline.length,2);
 const archived=await (await call('/archive?q=desk&source=Meh')).json();
 assert.equal(archived.items.length,3);
 assert.equal((await (await call('/archive?q=monitor')).json()).items.length,0);
 assert.equal((await call('/target',{id:b.id,remove:true})).status,200);
 assert.equal((await read(db,e)).targets.length,0);
});
test('notify for a qualifying drop and suppress identical repeats',async()=>{
 const e={DB:localDB(),ADMIN_TOKEN:"test"},db=e.DB;await init(db);
 const [a]=await normalize('My stores',[{uid:'1',title:'Drive',price:10000,url}]);
 await ingest(db,'My stores',[a],Math.floor(Date.now()/1000)-100);
 await db.prepare('INSERT INTO targets VALUES(?,?,?,?)').bind(scope(a),a.id,9500,0).run();
 const drop={...a,price:9300,seen:Math.floor(Date.now()/1000)+1};
 assert.equal((await refresh(e,url,[drop])).alerts,1);
 assert.equal((await refresh(e,url,[drop])).alerts,0);
 assert.match((await read(db,e)).alerts[0].reason,/Price target/);
 assert.equal(targetHit({near:5},{price:1049,live:true,previousLow:1000},{price:1120}),'Within 5% of low');
 assert.equal(targetHit({near:5},{price:1051,live:true,previousLow:1000},{price:1120}),'');
});
test('window lows need a comparison and adequate history',()=>{
 const t=400*86400;
 assert.deepEqual(rank({price:200,title:'a'},[[1,800],[t-100,300],[t,200]],[],t).windows,[30,90,365]);
 assert.deepEqual(rank({price:200,title:'a'},[[t-100,300],[t,200]],[],t).windows,[]);
});
import {dashboard,profile,change,details} from '../worker/profile.js';
test('public API is read only and excludes private data',async()=>{
 const e={DB:localDB(),ADMIN_TOKEN:'secret'};
 await init(e.DB);
 const call=(path,method='GET')=>app.fetch(new Request(url+path,{method}),e);
 for(const path of ['/save','/refresh','/report','/backfill','/settings','/subscribe']){
   assert.equal((await call(path,'POST')).status,405);
   assert.equal((await call('/admin'+path,'POST')).status,401);
 }
 assert.equal((await call('/admin/data')).status,401);
 assert.equal((await call('/key')).status,404);
 const [row]=await normalize('My stores',[{uid:'private',title:'private report',url,price:500}]);
 await ingest(e.DB,'My stores',[row],1);
 assert.equal((await call('/history/'+row.id)).status,404);
 for(const path of ['/data','/archive']){
   const r=await call(path);assert.equal(r.status,200);
   assert.doesNotMatch(await r.text(),/private report|secret|saved|settings|targets|devices/);
 }
});
test('browser targets persist across reload and trigger only below the ceiling',async()=>{
 const storage=new Map();
 globalThis.localStorage={getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)};
 const t=Math.floor(Date.now()/1000);
 const [row]=await normalize('Meh',[{uid:'sku',title:'Desk',url,price:9000}]);
 const id=row.id,raw={rows:[{...row,active:1,first:t}],scans:[{source:'Meh',success:t}],history:[{id,stamp:t-2,price:9000}],exposure:[]};
 const p=profile();dashboard(raw,p);
 await change(p,'/target',{id,price:'40'},row);
 assert.equal(profile().targets[0].ceiling,4000);
 raw.rows[0].price=6000;raw.history.push({id,stamp:t-1,price:6000});
 p.settings.records=false;
 assert.equal(dashboard(raw,p).fresh.length,0);
 raw.rows[0].price=3900;raw.history.push({id,stamp:t,price:3900});
 const d=dashboard(raw,p);
 assert.equal(d.fresh[0].reason,'Price target');
 assert.equal(details(d.items[0]).stats.low,3900);
 assert.equal(dashboard(raw,p).fresh.length,0);
 delete globalThis.localStorage;
});

test('new syndicated sources accept RSS and Atom without importing article text',async()=>{
 const rss='<rss><channel><item><title>USB Hub $12.99 &amp; cable</title><link>https://example.org/deal?x=1&amp;y=2</link><description>Private article text</description></item><item><title>Save $20 off headphones</title><link>https://example.org/promo</link></item></channel></rss>';
 const rows=parse('Clark Deals',rss);
 assert.equal(rows[0].price,1299);
 assert.equal(rows[0].url,'https://example.org/deal?x=1&y=2');
 assert.equal(rows[1].price,null);
 assert.doesNotMatch(JSON.stringify(rows),/Private article text/);
 const atom='<feed xmlns="http://www.w3.org/2005/Atom"><entry><title>Clearance item 99¢</title><link rel="alternate" href="https://example.org/item"/><updated>2026-12-30T12:00:00Z</updated></entry></feed>';
 const parsed=await normalize('TechBargains',parse('TechBargains',atom));
 assert.equal(parsed.length,1);
 assert.equal(parsed[0].price,99);
 assert.throws(()=>parse('TechBargains','<html>not a feed</html>'),/Unexpected feed/);
});
import {directory} from '../worker/source-directory.js';
test('requested source directory includes 46 safe direct links',()=>{
 const entries=directory.flatMap(([,sites])=>sites);
 assert.equal(entries.length,46);
 assert.equal(new Set(entries.map(([name])=>name)).size,46);
 assert.ok(entries.every(([,url])=>url.startsWith('https://')));
 assert.ok(entries.some(([name,url])=>name==='Hidden Clearances'&&url==='https://www.hiddenclearances.com'));
});

import {partnerConfig,partnerRows,scanPartners} from './partner-feeds.mjs';
import {snapshot} from '../worker/snapshot.js';
test('all 46 directory providers can accept individually authorized partner feeds',()=>{
 const config=Object.fromEntries(directory.flatMap(([,entries])=>entries.map(([name])=>[name,{endpoint:'https://feed.example.org/offers',format:'json',publicArchiveAllowed:true}])));
 assert.equal(partnerConfig(JSON.stringify(config)).length,46);
 assert.throws(()=>partnerConfig(JSON.stringify({Woot:{...config.Woot,publicArchiveAllowed:false}})),/Invalid authorized/);
 assert.throws(()=>partnerConfig(JSON.stringify({Woot:{...config.Woot,endpoint:'http://localhost:3000'}})),/Invalid authorized/);
 assert.throws(()=>partnerConfig(JSON.stringify({Unknown:config.Woot})),/Invalid authorized/);
});
test('licensed API imports only mapped public fields; auth never enters the archive',async()=>{
 const configs=partnerConfig(JSON.stringify({'Hidden Clearances':{
   endpoint:'https://feed.example.org/retailer',format:'json',publicArchiveAllowed:true,itemsPath:'deals',
   auth:{type:'bearer',token:'TEST_PRIVATE_SECRET'},fields:{uid:'sku',title:'name',url:'link',price:'sale.usd',regular:'sale.regular'}
 }}));
 const [c]=configs;
 const payload={deals:[
   {sku:'one',name:'Desk lamp',link:'https://shop.example.org/lamp',sale:{usd:'12.99',regular:'29.99'},private:'TEST_PRIVATE_SECRET'},
   {sku:'two',name:'Private item',link:'https://shop.example.org/item?access_token=TEST_PRIVATE_SECRET',sale:{usd:'9.99'}},
   {sku:'three',name:'TEST_PRIVATE_SECRET',link:'https://shop.example.org/other',sale:{usd:'2'}}
 ]};
 const parsed=partnerRows(c,JSON.stringify(payload));
 assert.equal(parsed.length,1);assert.equal(parsed[0].price,1299);
 assert.doesNotMatch(JSON.stringify(parsed),/TEST_PRIVATE_SECRET|feed.example.org|private/);
 const db=localDB();await init(db);
 const originalFetch=globalThis.fetch;
 try{
   globalThis.fetch=async(url,opts)=>{
     assert.equal(url,c.endpoint);assert.equal(opts.headers.Authorization,'Bearer TEST_PRIVATE_SECRET');
     assert.equal(opts.redirect,'error');
     return new Response(JSON.stringify(payload));
   };
   const results=await scanPartners(db,configs);assert.equal(results[0].state,'Online');
   const data=await snapshot(db,{PARTNER_SOURCES:configs.map(({source,interval})=>({source,interval}))});
   assert.equal(data.rows.length,1);assert.equal(data.history[0].price,1299);
   assert.deepEqual(data.partnerSources,[{source:'Hidden Clearances API',interval:3600}]);
   assert.doesNotMatch(JSON.stringify(data),/TEST_PRIVATE_SECRET|feed.example.org/);
   const d=dashboard(data,{saved:{},tags:{},feedback:{},rules:[],targets:[],reports:{},imports:{},alerts:[],settings:{}});
   assert.equal(d.sources.find(s=>s.source==='Hidden Clearances API').state,'Online');
   assert.equal(d.items[0].live,true);
   assert.equal((await scanPartners(db,configs))[0].state,'Not due');
 }finally{globalThis.fetch=originalFetch}
});
test('failed provider keeps the previous scan without exposing its request details',async()=>{
 const [c]=partnerConfig(JSON.stringify({'Tanga':{endpoint:'https://feed.example.org/data',format:'json',publicArchiveAllowed:true}}));
 const db=localDB();await init(db);
 const originalFetch=globalThis.fetch;
 try{
   globalThis.fetch=async()=>new Response('denied',{status:403});
   const [r]=await scanPartners(db,[c]);assert.equal(r.error,'HTTP 403');
   assert.equal(r.state,'Retrying');
 }finally{globalThis.fetch=originalFetch}
});

import {readFileSync} from 'node:fs';
import {validateIndex,providerPosts} from '../worker/indexed-leads.js';
test('public web index covers exactly the directory, with no duplicate names or unsafe URLs',()=>{
 const raw=JSON.parse(readFileSync(new URL('../../indexed-leads.json',import.meta.url),'utf8'));
 const index=validateIndex(raw);
 assert.equal(index.sources.size,46);
 assert.ok(index.sources.has('Hidden Clearances'));
 const changed=structuredClone(raw);
 const first=changed.sources.find(s=>s.name==='Hidden Clearances');
 first.state='found';first.links=[{label:'Public browse page',url:'https://other-domain.example/deal'}];
 assert.throws(()=>validateIndex(changed));
 first.links[0].url='javascript:alert(1)';
 assert.throws(()=>validateIndex(changed));
 first.links[0].url='https://www.hiddenclearances.com/deal?access_token=SECRET';
 assert.throws(()=>validateIndex(changed));
});
test('related community matches never count as direct merchant scan or match outlet variants loosely',()=>{
 const items=[
  {id:'direct',source:'Best Buy Outlet API',title:'Laptop',live:true},
  {id:'matched',source:'Slickdeals',title:'Open box laptop at Best Buy',live:true,price:39900},
  {id:'notoutlet',source:'Slickdeals',title:'Laptop at Best Buy',live:true},
  {id:'expired',source:'Best Buy Outlet API',title:'Laptop',live:false},
  {id:'wrong',source:'Slickdeals',title:'Best buy for a laptop',live:true}
 ];
 const p=providerPosts('Best Buy Outlet',items);
 assert.deepEqual(p.direct.map(i=>i.id),['direct']);
 assert.deepEqual(p.related.map(i=>i.id),['matched']);
});
