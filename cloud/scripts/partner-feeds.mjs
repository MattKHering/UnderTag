// Optional Pages scanner for licensed partner data. No credential or endpoint is exposed to the browser.
import {directory} from '../worker/source-directory.js';
import {normalize,parse,cents,now,safe} from '../worker/feeds.js';
import {ingest} from '../worker/store.js';
const allowed=new Set(directory.flatMap(([,entries])=>entries.map(([name])=>name)));
const fieldNames=new Set(['uid','title','url','price','regular','currency','condition','published','expires']);
const pathValid=p=>typeof p==='string'&&p.length<=180&&p.split('.').every(x=>/^[a-zA-Z0-9_-]+$/.test(x)&&!['__proto__','prototype','constructor'].includes(x));
function pathValue(obj,path){
  for(const key of path.split('.')){
    if(!obj||typeof obj!=='object'||!Object.hasOwn(obj,key))return undefined;
    obj=obj[key];
  }
  return obj;
}
function publicHTTPS(value){
  if(!safe(value))return false;
  const u=new URL(value);
  // An operator supplies an authorized public Internet feed, never a private network endpoint.
  return u.port===''&&u.hostname.includes('.')&&!/^[\d.]+$/.test(u.hostname)&&!u.hostname.endsWith('.local')&&!u.hostname.endsWith('.internal')&&!u.hostname.endsWith('.localhost');
}
export function partnerConfig(input){
  if(!input)return [];
  let obj;
  try{obj=JSON.parse(input)}catch{throw Error('Invalid UNDERTAG_PARTNER_FEEDS JSON')}
  if(!obj||Array.isArray(obj)||typeof obj!=='object')throw Error('Partner config must be an object');
  return Object.entries(obj).map(([name,c])=>{
    if(!allowed.has(name)||!c||c.publicArchiveAllowed!==true||!publicHTTPS(c.endpoint)||!['json','rss'].includes(c.format))throw Error('Invalid authorized partner entry');
    const interval=c.intervalMinutes??60;
    if(!Number.isInteger(interval)||interval<30||interval>1440)throw Error('Invalid partner check interval');
    if(c.auth!==undefined&&(!c.auth||!['bearer','x-api-key'].includes(c.auth.type)||typeof c.auth.token!=='string'||!c.auth.token||c.auth.token.length>8192||/[\r\n]/.test(c.auth.token)))throw Error('Invalid partner authentication');
    if(c.itemsPath!==undefined&&!pathValid(c.itemsPath))throw Error('Invalid items path');
    const fields=c.fields??{};
    if(!fields||Array.isArray(fields)||typeof fields!=='object'||Object.entries(fields).some(([k,p])=>!fieldNames.has(k)||!pathValid(p)))throw Error('Invalid partner field mapping');
    if(c.priceUnit!==undefined&&!['usd','cents'].includes(c.priceUnit))throw Error('Invalid partner price unit');
    return {name,source:name+' API',endpoint:c.endpoint,format:c.format,interval:interval*60,auth:c.auth,itemsPath:c.itemsPath,fields,priceUnit:c.priceUnit??'usd'};
  });
}
function scalar(v){return typeof v==='string'||typeof v==='number'?String(v):''}
function amount(v,unit){
  if(unit==='cents')return /^\d+$/.test(scalar(v))&&+v>0&&+v<=1e8?+v:null;
  return cents(v);
}
function stamp(v){
  if(typeof v==='number'&&Number.isFinite(v)&&v>0)return Math.floor(v>1e12?v/1000:v);
  if(typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T/.test(v)){const t=Date.parse(v)/1000;return Number.isFinite(t)?Math.floor(t):undefined}
}
function safeListing(url,c){
  if(!publicHTTPS(url)||url===c.endpoint)return false;
  const u=new URL(url);
  // Do not publish request credentials, session secrets or signed private URLs.
  return ![...u.searchParams.keys()].some(k=>/^(?:api[-_]?key|access[-_]?token|auth(?:orization)?|password|secret|signature|session|x-amz-.+)$/i.test(k));
}
export function partnerRows(c,body){
  let mapped;
  if(c.format==='rss'){
    mapped=parse('Clark Deals',body);
  }else{
    const root=JSON.parse(body),items=c.itemsPath?pathValue(root,c.itemsPath):root;
    if(!Array.isArray(items))throw Error('Unexpected partner data shape');
    mapped=items.slice(0,200).map(item=>{
      const read=k=>pathValue(item,c.fields[k]||k);
      const currency=scalar(read('currency')).trim().toUpperCase();
      if(currency&&currency!=='USD')return null;
      const url=scalar(read('url'));
      const title=scalar(read('title')).trim();
      const declared=scalar(read('condition')).trim();
      const condition=['New','Open box','Refurbished','Used','Unspecified'].includes(declared)?declared:'Unspecified';
      return {uid:scalar(read('uid'))||url,url,title,price:amount(read('price'),c.priceUnit),regular:amount(read('regular'),c.priceUnit),condition,published:stamp(read('published')),expires:stamp(read('expires'))};
    });
  }
  const rows=mapped.filter(r=>r&&r.title&&r.uid&&safeListing(r.url,c)).map(r=>{
    // Only explicitly whitelisted public product fields may enter the archive.
    const row={uid:r.uid,title:r.title,url:r.url,price:r.price??null,regular:r.regular??null,condition:r.condition,published:r.published,expires:r.expires};
    if(c.auth?.token){
      let decoded='';
      try{decoded=decodeURIComponent(row.url)}catch{}
      if([row.uid,row.title,row.url,decoded].some(s=>String(s).includes(c.auth.token)))return null;
    }
    return row;
  }).filter(Boolean);
  if(mapped.length&&!rows.length)throw Error('No valid public partner rows');
  return rows;
}
export async function scanPartners(db,configs){
  const stamp=now(),result=[];
  // Small batches avoid bursting 46 provider endpoints at the same instant.
  for(let start=0;start<configs.length;start+=6){
    const batch=await Promise.all(configs.slice(start,start+6).map(async c=>{
      const previous=await db.prepare('SELECT * FROM scans WHERE source=?').bind(c.source).first();
      if(previous&&stamp-(previous.checked||0)<c.interval)return {source:c.source,state:'Not due',count:previous.count};
      try{
        const headers={'User-Agent':'UnderTag/1.0 (authorized partner feed reader)','Accept':c.format==='json'?'application/json':'application/rss+xml, application/atom+xml, text/xml'};
        if(c.auth?.type==='bearer')headers.Authorization='Bearer '+c.auth.token;
        if(c.auth?.type==='x-api-key')headers['x-api-key']=c.auth.token;
        const response=await fetch(c.endpoint,{headers,signal:AbortSignal.timeout(15000),redirect:'error'});
        if(!response.ok)throw Error('HTTP '+response.status);
        const body=await response.text();
        if(body.length>3e6||/<!DOCTYPE/i.test(body))throw Error('Unexpected feed');
        const rows=await normalize(c.source,partnerRows(c,body));
        await ingest(db,c.source,rows,stamp);
        return {source:c.source,state:'Online',count:rows.length};
      }catch(e){
        // Do not log raw response objects, URLs, tokens, or provider errors.
        const error=/^HTTP \d{3}$/.test(e.message)?e.message:'Partner feed unavailable or invalid';
        await db.prepare('INSERT INTO scans VALUES(?,?,NULL,0,?) ON CONFLICT(source) DO UPDATE SET checked=excluded.checked,error=excluded.error').bind(c.source,stamp,error).run();
        return {source:c.source,state:'Retrying',count:previous?.count??0,error};
      }
    }));
    result.push(...batch);
  }
  return result;
}
