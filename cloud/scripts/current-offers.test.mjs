import test from 'node:test';
import assert from 'node:assert/strict';
import {currentOffers,matchesCurrent,summarizeCurrent,mergeDiscovery} from '../worker/current-offers.js';
const now=Date.parse('2026-12-30T20:00:00Z');
const snap={version:1,sources:[
 {name:'DiscountsPlease',home:'https://discountsplease.com/for-publishers',state:'ok',checked:now,rows:[
  {id:'a',kind:'coupon',title:'20% off',merchant:'Shop',code:'CODE',terms:'New customers',url:'https://discountsplease.com/shop?campaign=1',evidence:'https://example.com',evidenceType:'merchant',expiry:'2027-01-01T00:00:00Z'},
  {id:'old',kind:'coupon',title:'old',url:'https://discountsplease.com/shop',expiry:'2026-12-01T00:00:00Z'}]},
 {name:'Actually Useful Deals',state:'ok',checked:now,rows:[
  {id:'b',kind:'deal',title:'Laptop stand',url:'https://www.actuallyusefuldeals.com/stand',price:'$15.99',checked:'2026-12-30T19:30:00Z'},
  {id:'x',kind:'deal',title:'bad',url:'javascript:alert(1)',price:'$0.01'}]},
 {name:'GamerPower',state:'ok',checked:now,rows:[{id:'c',kind:'giveaway',title:'Game',price:'Free giveaway',url:'https://www.gamerpower.com/game'}]}
]};
test('three distinct current offer types with safe links and fresh data',()=>{
 const {rows,sources}=currentOffers(snap,now);
 assert.deepEqual(summarizeCurrent(rows),{total:3,coupons:1,deals:1,giveaways:1});
 assert.equal(sources.reduce((n,s)=>n+s.count,0),3);
 assert.equal(rows[0].code,'CODE');assert.equal(rows[0].url,snap.sources[0].rows[0].url);
 assert.equal(currentOffers(snap,now+2*3600000).rows.length,0);
});
test('shared search, source, mode, price and archival filters',()=>{
 const {rows}=currentOffers(snap,now);
 const f=opts=>rows.filter(i=>matchesCurrent(i,{now,...opts}));
 assert.equal(f({query:'laptop'}).length,1);assert.equal(f({query:'code'}).length,1);
 assert.equal(f({mode:'Coupons'}).length,1);assert.equal(f({mode:'Games'}).length,1);
 assert.equal(f({mode:'Direct'}).length,3);assert.equal(f({source:'GamerPower'}).length,1);
 assert.equal(f({max:'10'}).length,1);assert.equal(f({score:10}).length,0);assert.equal(f({mode:'Near lows'}).length,0);
});
test('combined discovery includes both types and sorts comparable prices only',()=>{
 const {rows}=currentOffers(snap,now);
 const native=[{price:200,published:now/1000,title:'Tracked item'}];
 const result=mergeDiscovery(native,rows,1);
 assert.equal(result.length,4);assert.deepEqual(result.map(r=>r.i.price),[0,200,1599,null]);
 assert.equal(mergeDiscovery(native,rows,0).at(-1).i.kind,'coupon');
});
