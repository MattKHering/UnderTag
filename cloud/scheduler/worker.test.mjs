import test from 'node:test';
import assert from 'node:assert/strict';
import {recover} from './worker.mjs';
const now=Date.now(),env={UNDERTAG_ACTIONS_TOKEN:'test-token'};
test('scheduler never dispatches without secret, on active scans or when recent',async()=>{
 let calls=0;
 assert.equal(await recover({},async()=>{calls++},now),'secret missing');
 assert.equal(calls,0);
 for(const run of [{status:'queued',created_at:new Date(now-1000000).toISOString()},{status:'completed',created_at:new Date(now-60000).toISOString()}]){
   calls=0;
   const state=await recover(env,async()=>{calls++;return Response.json({workflow_runs:[run]})},now);
   assert.equal(calls,1);assert.ok(['recent run','already running'].includes(state));
 }
});
test('stale schedule triggers exactly one scoped GitHub dispatch, no token in URL',async()=>{
 const calls=[];
 const state=await recover(env,async(url,opts)=>{
   calls.push({url,opts});
   assert.ok(url.startsWith('https://api.github.com/repos/MattKHering/UnderTag/actions/workflows/undertag.yml/'));
   assert.equal(opts.redirect,'error');
   assert.equal(opts.headers.Authorization,'Bearer test-token');
   return opts.method==='POST'?new Response(null,{status:204}):Response.json({workflow_runs:[{status:'completed',created_at:new Date(now-20*60000).toISOString()}]});
 },now);
 assert.equal(calls.length,2);assert.equal(state,'dispatch accepted');
 assert.deepEqual(JSON.parse(calls[1].opts.body),{ref:'main'});
});
test('status API errors fail closed, no duplicate dispatch',async()=>{
 let calls=0;
 assert.equal(await recover(env,async()=>{calls++;return new Response('denied',{status:403})},now),'run status unavailable: 403');
 assert.equal(calls,1);
});
