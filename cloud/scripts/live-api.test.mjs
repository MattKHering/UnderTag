import test from 'node:test';
import assert from 'node:assert/strict';
import {readLiveProviders,needDirectFallback} from '../worker/live-api.js';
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
