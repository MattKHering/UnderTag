import fs from 'node:fs';
import {localDB} from './local.mjs';
import {init,refresh} from '../worker/store.js';
import {scope} from '../worker/tracking.js';
import {snapshot} from '../worker/snapshot.js';
import {partnerConfig,scanPartners} from './partner-feeds.mjs';
const file='../deals.json',old=JSON.parse(fs.readFileSync(file));
const backup=process.argv.includes('--backup');
if(backup&&fs.existsSync('archive.sqlite'))throw Error('Move the existing backup before exporting');
const db=localDB(backup?'archive.sqlite':undefined);
await init(db);
const insert=(table,cols,values)=>db.prepare('INSERT OR IGNORE INTO '+table+' ('+cols+') VALUES ('+values.map(()=>'?').join(',')+')').bind(...values);
const ops=[];
for(const {first,active,...o} of old.rows){
  ops.push(insert('offers','id,source,value,first,active',[o.id,o.source,JSON.stringify(o),first,active]));
  if(o.product)ops.push(insert('products','id,scope',[o.id,scope(o)]));
}
for(const [table,cols] of Object.entries({history:'id,stamp,price',exposure:'uid,early,front',scans:'source,checked,success,count,error'})){
  for(const row of old[table])ops.push(insert(table,cols,cols.split(',').map(k=>row[k])));
}
await db.batch(ops);
if(backup||process.argv.includes('--verify')){
  const copy=await snapshot(db);
  for(const key of ['rows','history','exposure','scans'])if(copy[key].length!==old[key].length)throw Error(key);
  console.log('Archive round trip passed');
}else{
  const partners=partnerConfig(process.env.UNDERTAG_PARTNER_FEEDS);
  const env={DB:db,WOOT_API_KEY:process.env.WOOT_API_KEY,PARTNER_SOURCES:partners.map(({source,interval})=>({source,interval}))};
  const result=await refresh(env,'https://mattkhering.github.io/UnderTag');
  console.table(result.sources.map(({source,state,error,count})=>({source,state,error,count})));
  const partnerResults=await scanPartners(db,partners);
  if(partnerResults.length)console.table(partnerResults);
  const next=await snapshot(db,env);
  if(next.rows.length<old.rows.length||next.history.length<old.history.length)throw Error('Archive shrink blocked');
  fs.writeFileSync(file,JSON.stringify(next)+'\n');
}
