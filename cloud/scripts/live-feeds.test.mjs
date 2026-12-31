import test from 'node:test';
import assert from 'node:assert/strict';
import {giveaways,coupons,usefulDeals,scoopDeals,scan,readPublished} from './live-feeds.mjs';
test('GamerPower game giveaway, status and URL',()=>{
 const valid={id:1,title:'Game',gamerpower_url:'https://www.gamerpower.com/game',status:'Active',type:'Game',worth:'$10',platforms:'PC'};
 assert.equal(giveaways([valid])[0].price,'Free giveaway');
 assert.equal(giveaways([{...valid,status:'Expired'},{...valid,gamerpower_url:'javascript:alert(1)'}]).length,0);
});
test('publisher offers preserve exact links, evidence and restrictions; drop expired',()=>{
 const valid={id:'one',saving:'10% off',share_url:'https://discountsplease.com/store?utm_source=feed#code',merchant:'Example',terms:'First orders only',code:'CODE',source_url:'https://example.com/offer',source_type:'merchant',active_before:'2099-01-01T00:00:00Z',checked:'2026-12-30'};
 const result=coupons({offers:[valid,{...valid,id:'two',active_before:'2020-01-01T00:00:00Z'}]});
 assert.equal(result.length,1);assert.equal(result[0].url,valid.share_url);assert.equal(result[0].terms,valid.terms);assert.equal(result[0].evidence,valid.source_url);assert.equal(result[0].code,valid.code);
});
test('Actually Useful Deals: USD, conditions and source URL',()=>{
 const result=usefulDeals({deals:[{id:1,title:'Lamp',url:'https://www.actuallyusefuldeals.com/lamp',price_details:{currency:'USD',amount:15.5},savings:{conditions:'With coupon',checked_on:'2026-12-30'}}]});
 assert.equal(result[0].price,'$15.50');assert.equal(result[0].terms,'With coupon');
});
test('Scoopdeals: never show an unstamped price',()=>{
 const valid={id:1,title:'Monitor',url:'https://scoopdeals.com/monitor',price:50,price_checked_at:'2026-12-30T10:00:00Z'};
 assert.equal(scoopDeals({items:[valid]})[0].price,'$50.00');
 assert.equal(scoopDeals({items:[{...valid,price_checked_at:null}]}).length,0);
});
test('scans fail independently without inventing rows',async()=>{
 const x=await scan(async url=>url.includes('gamerpower')?Response.json([{id:1,title:'Game',gamerpower_url:'https://www.gamerpower.com/game',status:'Active',type:'Game'}]):new Response('blocked',{status:403}));
 assert.equal(x.sources.length,4);assert.equal(x.sources[0].state,'ok');assert.equal(x.sources[1].state,'error');assert.equal(x.sources[1].count,0);
});

test('fast scheduled scans reuse eligible published feed rows without resetting provider check time',async()=>{
 const start=Date.now()-20*60*1000;
 const previous=await scan(async url=>url.includes('gamerpower')?Response.json([{id:1,title:'Game',gamerpower_url:'https://www.gamerpower.com/game',status:'Active',type:'Game'}]):url.includes('actuallyusefuldeals')?Response.json({deals:[]}):new Response('blocked',{status:403}),{now:start});
 const calls=[];
 const next=await scan(async url=>{calls.push(url);return new Response('blocked',{status:403})},{previous,now:start+20*60*1000});
 assert.equal(calls.length,2);
 assert.ok(calls.some(u=>u.includes('gamerpower')));
 assert.ok(calls.some(u=>u.includes('actuallyusefuldeals')));
 assert.equal(next.sources.find(s=>s.name==='DiscountsPlease').checked,start);
 assert.equal(next.sources.find(s=>s.name==='Scoopdeals').checked,start);
 assert.equal(next.sources.find(s=>s.name==='GamerPower').checked,start+20*60*1000);
});
test('published snapshot fallback is restricted to the existing UnderTag Pages origin',async()=>{
 const snap={version:1,sources:[]};
 const visited=[];
 const result=await readPublished(async url=>{visited.push(url);return url.endsWith('/deals.json')?Response.json({currentOffers:snap}):new Response('missing',{status:404})});
 assert.deepEqual(result,snap);
 assert.deepEqual(visited,['https://mattkhering.github.io/UnderTag/live-feeds.json','https://mattkhering.github.io/UnderTag/deals.json']);
});

test('throttled current feeds retain original retry deadline',async()=>{
 const now=Date.now();
 const old=await scan(async()=>new Response('rate limited',{status:429,headers:{'Retry-After':'5400'}}),{now});
 let calls=0;
 const next=await scan(async()=>{calls++;return new Response('unexpected',{status:403})},{previous:old,now:now+45*60*1000});
 assert.equal(calls,0);
 assert.equal(next.sources[0].checked,now);
 assert.equal(next.sources[0].error,'HTTP 429 · Retry after 5400s');
});
