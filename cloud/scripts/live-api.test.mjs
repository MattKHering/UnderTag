import test from 'node:test';
import assert from 'node:assert/strict';
import {readLiveProviders,needDirectFallback,mergeLiveSnapshots,delayedPrioritySources,latestServerScan,isScanDelayed} from '../worker/live-api.js';
const now=Date.now();
test('aged or absent deployments use direct fallback; fresh successful deployments do not',()=>{
 const snap={version:1,generated:now,sources:[{checked:now,state:'ok',count:50}]};
 assert.equal(needDirectFallback(null,now),true);
 assert.equal(needDirectFallback(snap,now),false);
 assert.equal(needDirectFallback(snap,now+7200001),true);
 assert.equal(needDirectFallback({...snap,sources:[{checked:now,state:'error',count:0}]},now),true);
});
test('direct fetch honors browser access limits and isolates provider failures',async()=>{
 const seen=[];
 const x=await readLiveProviders(async(url,opts)=>{
   seen.push(url);
   assert.equal(opts.mode,'cors');assert.equal(opts.credentials,'omit');assert.equal(opts.cache,'no-store');
   if(url.includes('gamerpower'))return Response.json([{id:1,title:'Game',gamerpower_url:'https://www.gamerpower.com/game',status:'Active',type:'Game'}]);
   if(url.includes('discountsplease'))throw TypeError('CORS unavailable');
   return new Response('blocked',{status:403});
 });
 assert.equal(seen.length,4);assert.equal(x.sources[0].count,1);
 assert.deepEqual(x.sources.slice(1).map(s=>[s.state,s.count]),[['error',0],['error',0],['error',0]]);
 assert.equal(needDirectFallback(x),false);
});

test('mark missed schedule as delayed and do not reset the native scan timestamp',()=>{
 const scans=[{checked:1000},{checked:1200}];
 assert.equal(latestServerScan(scans),1200);
 assert.equal(isScanDelayed(scans,1799),false);
 assert.equal(isScanDelayed(scans,1800),true);
});
test('manual delayed priority check respects per-source time and merges without erasing usable published rows',async()=>{
 const old={version:1,generated:now-20*60000,sources:[
 {name:'GamerPower',state:'ok',checked:now-20*60000,count:1,rows:[{id:'a'}]},
 {name:'DiscountsPlease',state:'ok',checked:now-20*60000,count:1,rows:[{id:'b'}]},
 ]};
 const names=delayedPrioritySources(old,now);
 assert.deepEqual(names,['GamerPower','Actually Useful Deals']);
 const requested=[];
 const next=await readLiveProviders(async url=>{requested.push(url);return new Response('denied',{status:403})},now,names);
 assert.equal(requested.length,2);
 const merged=mergeLiveSnapshots(old,next,{browser:true,now});
 assert.equal(merged.sources.find(s=>s.name==='GamerPower').checked,old.sources[0].checked);
 assert.equal(merged.sources.find(s=>s.name==='DiscountsPlease').rows.length,1);
 const updated=mergeLiveSnapshots(merged,{version:1,generated:now,sources:[{name:'GamerPower',state:'empty',checked:now,count:0,rows:[]}]},{browser:true,now});
 assert.equal(updated.sources.find(s=>s.name==='GamerPower').state,'empty');
});
