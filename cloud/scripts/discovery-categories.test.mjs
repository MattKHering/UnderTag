import test from 'node:test';
import assert from 'node:assert/strict';
import {freeGiveaway,observedDrop,reportedDrop,recentDropSections} from '../worker/discovery-categories.js';
import {matchesCurrent} from '../worker/current-offers.js';
const now=1798751527;
const item=(o={})=>({id:'item',live:true,price:5000,points:[[now-20000,10000],[now-1000,5000]],published:now-20000,...o});
test('free category requires explicit zero price; no coupon or unknown price',()=>{
 assert.equal(freeGiveaway({price:0,kind:'giveaway'}),true);
 assert.equal(freeGiveaway({price:0,kind:'deal'}),true);
 assert.equal(freeGiveaway({price:0,kind:'coupon'}),false);
 assert.equal(freeGiveaway({price:null,title:'Free shipping'}),false);
 assert.equal(matchesCurrent({price:0,kind:'giveaway',title:'Free game'},{mode:'Free giveaways'}),true);
 assert.equal(matchesCurrent({price:100,kind:'deal',title:'Paid game'},{mode:'Free giveaways'}),false);
});
test('observations must prove the most recent actual drop on the same active listing',()=>{
 const d=observedDrop(item(),now);
 assert.deepEqual(d,{type:'observed',from:10000,to:5000,stamp:now-1000,saved:5000,percent:50});
 assert.equal(observedDrop(item({points:[[now-1000,5000]]}),now),null);
 assert.equal(observedDrop(item({points:[[now-2000,4000],[now-1000,5000]]}),now),null);
 assert.equal(observedDrop(item({live:false}),now),null);
 assert.equal(observedDrop(item({points:[[now-9*86400,10000],[now-8*86400,5000],[now,5000]]}),now),null);
 assert.equal(observedDrop(item({points:[[now-2000,10000],[now-1000,5000],[now,5000]]}),now).stamp,now-1000);
 assert.equal(observedDrop(item({points:[[now-1000,10000],[now-1000,5000]]}),now),null);
});
test('provider references are separated and cannot create observed drops; sort recent groups then strength',()=>{
 const fresh=item({id:'fresh',price:5000});
 const stronger=item({id:'stronger',price:1000,points:[[now-2000,10000],[now-1100,1000]]});
 const older=item({id:'older',price:100,points:[[now-2*86400,10000],[now-86401,100]]});
 const claim=item({id:'claim',points:[],regular:10000});
 const offer={kind:'deal',id:'provider',price:1000,reference:'$40.00',stamp:now-300};
 const out=recentDropSections([fresh,stronger,older,claim],[offer],now);
 assert.deepEqual(out.observed.map(x=>x.i.id),['stronger','fresh','older']);
 assert.deepEqual(out.reported.map(x=>x.i.id),['provider','claim']);
 assert.equal(out.reported[0].change.type,'reported');
 assert.equal(reportedDrop({...offer,reference:'Was $40 – $50'},'current',now),null);
 assert.equal(reportedDrop({...offer,kind:'coupon'},'current',now),null);
});
