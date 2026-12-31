import test from 'node:test';
import assert from 'node:assert/strict';
import {retryAfterSeconds,httpError,isDue,waitSeconds} from '../worker/scan-policy.js';
test('fast sources become due at five minutes and keep longer provider intervals',()=>{
 assert.equal(isDue({checked:1000,interval:300,state:'Online'},1299),false);
 assert.equal(isDue({checked:1000,interval:300,state:'Online'},1300),true);
 assert.equal(isDue({checked:1000,interval:3600,state:'Online'},1300),false);
 assert.equal(isDue({checked:0,interval:300,state:'Key needed'},100000),false);
});
test('block, throttling and transient errors impose automatic backoff',()=>{
 assert.equal(waitSeconds(300,'HTTP 403'),3600);
 assert.equal(waitSeconds(300,'HTTP 429'),1800);
 assert.equal(waitSeconds(300,'Invalid report'),900);
 assert.equal(waitSeconds(300,'HTTP 429 · Retry after 5400s'),5400);
 assert.equal(isDue({checked:1000,interval:300,state:'Retrying',error:'HTTP 429 · Retry after 5400s'},6399),false);
 assert.equal(isDue({checked:1000,interval:300,state:'Retrying',error:'HTTP 429 · Retry after 5400s'},6400),true);
});
test('parse retry after seconds and HTTP dates without storing raw headers',()=>{
 const now=Date.parse('2026-12-31T21:00:00Z');
 assert.equal(retryAfterSeconds('120',now),120);
 assert.equal(retryAfterSeconds('Thu, 31 Dec 2026 21:30:00 GMT',now),1800);
 assert.equal(retryAfterSeconds('invalid',now),0);
 assert.equal(httpError(new Response('',{status:429,headers:{'Retry-After':'120'}}),now).message,'HTTP 429 · Retry after 120s');
});
