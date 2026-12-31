import {identity} from './tracking.js';
import {httpError} from './scan-policy.js';
import {XMLParser} from 'fast-xml-parser';
export const sources={
  Slickdeals:['https://slickdeals.net/forums/external.php?type=RSS2&forumids=9',300],
  "Ben's Bargains":['https://bensbargains.com/rss/',300],
  Frontpage:['https://slickdeals.net/newsearch.php?mode=frontpage&searcharea=deals&searchin=first&rss=1',300],
  Meh:['https://meh.com/feed.json',300],
  Woot:['https://developer.woot.com/feed/All?page=1',900,'WOOT_API_KEY'],
  CheapShark:['https://www.cheapshark.com/api/1.0/deals?pageSize=60&onSale=1',3600],
  'Clark Deals':['https://clarkdeals.com/feed/',900],
  TechBargains:['https://www.techbargains.com/rss.xml',1800],
  'Store reports':['',900,'STORE_FEED_URL']
};
export const now=()=>Math.floor(Date.now()/1000);
export const cents=x=>Number.isFinite(+x)&&+x>0&&+x<=1e6&&/^\d+(\.\d{1,2})?$/.test(String(x))?Math.round(x*100):null;
export function headline(t){
  t=t.replace(/\bor on \$35\+/ig,'');
  const m=[...t.matchAll(/\$([\d,]+(?:\.\d+)?)/g)];
  if(m.length!==1||/\$[\d,.]+\s*(?:off\b|back\b|gift card|\/mo|per month|credit|\+\d|[-–]\s*\d)|\b(?:save|spend|over|orders? of|up to|from|starting at)\s*\$|\bexpired\b/i.test(t))return null;
  return cents(m[0][1].replaceAll(',',''));
}
export const safe=x=>{try{const u=new URL(x);return u.protocol==='https:'&&!u.username&&!u.password?u.href:''}catch{return ''}};
export async function get(url,headers={}){
  const r=await fetch(url,{headers:{'User-Agent':'UnderTag/1.0 (personal feed reader)',...headers},signal:AbortSignal.timeout(18000),redirect:headers['x-api-key']||url.includes('apiKey=')?'error':'follow'});
  if(!r.ok)throw httpError(r);
  const txt=await r.text();
  if(txt.length>3e6||/<!DOCTYPE/i.test(txt))throw Error('Unexpected feed');
  return txt;
}
export const gameURL=id=>'https://www.cheapshark.com/redirect?dealID='+id;
export async function game(id){
  if(!/^\d+$/.test(id))throw Error('Bad game ID');
  const [g,stores]=await Promise.all(['games?id='+id,'stores'].map(async p=>JSON.parse(await get('https://www.cheapshark.com/api/1.0/'+p))));
  return {low:cents(g.cheapestPriceEver.price),date:g.cheapestPriceEver.date,offers:g.deals.map(d=>({store:stores.find(s=>s.storeID===d.storeID)?.storeName||d.storeID,price:cents(d.price),url:gameURL(d.dealID)})).filter(o=>o.price).sort((a,b)=>a.price-b.price)};
}
// Published RSS/Atom feeds only. Retain attributed headline, link and unambiguous headline price;
// never copy the article body or guess a price from promotional prose.
const syndicated=new Set(['Clark Deals','TechBargains']);
const xmlText=x=>String(typeof x==='object'&&x!==null?x['#text']||'':x||'').replace(/&(?:amp|lt|gt|quot|apos|#\d{1,7}|#x[\da-f]{1,6});/gi,m=>{
  const named={'&amp;':'&','&lt;':'<','&gt;':'>','&quot;':'"','&apos;':"'"};
  if(named[m.toLowerCase()])return named[m.toLowerCase()];
  const code=m.startsWith('&#x')?parseInt(m.slice(3,-1),16):parseInt(m.slice(2,-1),10);
  return Number.isFinite(code)&&code>0&&code<=0x10ffff?String.fromCodePoint(code):m;
}).trim();
function syndicatedRows(raw){
  const doc=new XMLParser({ignoreAttributes:false,parseTagValue:false,processEntities:false,removeNSPrefix:true}).parse(raw);
  const items=doc.rss?.channel?.item??doc.feed?.entry;
  if(!items)throw Error('Unexpected feed');
  return [items].flat().map(i=>{
    const links=[i.link||[]].flat();
    const url=links.map(l=>typeof l==='object'&&l!==null?(l['@_rel']&&l['@_rel']!=='alternate'?'':xmlText(l['@_href']||l)):xmlText(l)).find(safe)||'';
    const title=xmlText(i.title),published=Date.parse(xmlText(i.pubDate||i.published||i.updated))/1000;
    // A cents-only amount is useful for clearance leads; ranges, coupons and "off" are not prices.
    const cent=[...title.matchAll(/(?:^|\s)(\d{1,2})¢(?=\s|$|[,.!])/g)];
    const price=cent.length===1&&!title.includes('$')&&!/\b(?:off|save|back|from|starting|up to|coupon)\b/i.test(title)?Number(cent[0][1])||null:headline(title);
    return {uid:url,title,url,price,published};
  }).filter(i=>i.url&&i.title);
}

export function parse(source,raw){
  if(syndicated.has(source))return syndicatedRows(raw);
  if(source==='Meh')return JSON.parse(raw).items.map(i=>({uid:i.id,title:i.title,image:i.image,url:i.url,price:headline(i.title),published:Date.parse(i.date_published)/1000}));
  if(source==='Woot')return JSON.parse(raw).Items.filter(i=>!i.IsSoldOut&&i.SalePrice?.Minimum===i.SalePrice?.Maximum&&Date.parse(i.EndDate)>Date.now()).map(i=>({uid:i.OfferId,title:i.Title,image:i.Photo,url:i.Url,condition:i.Condition||'Unspecified',price:cents(i.SalePrice.Minimum),regular:cents(i.ListPrice?.Minimum),published:Date.parse(i.StartDate)/1000,expires:Date.parse(i.EndDate)/1000}));
  if(source==='CheapShark')return JSON.parse(raw).map(i=>({uid:i.gameID+'-'+i.storeID,game:i.gameID,title:i.title,image:i.thumb,url:gameURL(i.dealID),price:cents(i.salePrice),regular:cents(i.normalPrice),published:+i.lastChange}));
  if(source==='Store reports')return JSON.parse(raw).map(report);
  const items=new XMLParser({ignoreAttributes:true,parseTagValue:false,processEntities:false}).parse(raw)?.rss?.channel?.item;
  return [items||[]].flat().map(i=>{
    const clean=x=>String(x||'').replaceAll('&amp;','&').replaceAll('&quot;','"').replaceAll('&#39;',"'");
    const title=clean(i.title),url=clean(i.link);
    const markup=clean(i['content:encoded']||i.description);
    const retailer=(title+' '+clean(i.description)).match(/\b(amazon|walmart|menards|home depot|lowe.s|best buy|target|woot|newegg|costco|sam.s club|micro center|kohls|meijer|adidas|ebay|lenovo|dell|staples|gamestop|tractor supply|harbor freight)\b/i)?.[0];
    const coupon=markup.replace(/<[^>]+>/g,' ').match(/(?:promo|coupon) code\s*[:=]?\s*([A-Z0-9]{5,24})\b/i)?.[1];
    const image=markup.match(/<img[^>]* src="(?:https:)?(\/\/[^"]+)"/)?.[1];
    return {product:identity(markup,title),retailer,coupon:coupon&&/[0-9]/.test(coupon)&&coupon===coupon.toUpperCase()?coupon:null,uid:url.match(/\/f\/(\d+)/)?.[1]||url,title,url,image:image?'https:'+image:'',price:headline(title),published:Date.parse(i.pubDate)/1000};
  });
}
export function report(r){
  const {store,sku,condition='New',title,location='',variant='',code='',url}=r;
  const price=cents(r.usd),published=Date.parse(r.observed)/1000;
  if(![store,sku,title].every(t=>typeof t==='string'&&t.trim())||!safe(url)||!price||!Number.isFinite(published)||published>now()+60)throw Error('Invalid report');
  if(code&&!/^\d{8,14}$/.test(code))throw Error('Invalid identifier');
  return {uid:JSON.stringify([store,sku,location,condition,variant]),store,sku,title,url,condition,variant,code,location,
    miles:r.miles!=null&&Number.isFinite(+r.miles)&&+r.miles>=0?+r.miles:null,
    stock:r.stock==='in'?'Reported in stock':r.stock==='out'?'Sold out':'Unknown stock',
    price,published,expires:published+86400,regular:cents(r.regular),image:safe(r.image),clearance:r.clearance===true};
}
export async function normalize(source,rows){
  const unique=new Map();
  for(const r of rows.slice(0,200)){
    if(!safe(r.url)||!r.uid||!r.title||r.stock==='Sold out'||r.expires<=now())continue;
    const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(source+'|'+r.uid));
    const id=Array.from(new Uint8Array(hash).slice(0,12),x=>x.toString(16).padStart(2,'0')).join('');
    const condition=r.condition||(/open[- ]box/i.test(r.title)?'Open box':/renewed|refurb/i.test(r.title)?'Refurbished':'Unspecified');
    unique.set(id,{...r,id,condition,source,image:safe(r.image),title:String(r.title).slice(0,450),published:r.published||now(),seen:now(),stock:r.stock||'Unknown stock'});
  }
  return [...unique.values()];
}
export async function download(name,env){
  const [url]=sources[name];
  const raw=await get(url||safe(env.STORE_FEED_URL),name==='Woot'?{'x-api-key':env.WOOT_API_KEY}:{});
  const rows=await normalize(name,parse(name,raw));
  if(!rows.length&&name!=='Store reports'&&name!=='Woot')throw Error('Empty feed');
  return rows;
}
// Best Buy content is returned only for the current request. Never persist or alert from it.
export async function bestbuy(env,term){
  if(!env.BESTBUY_API_KEY)throw Error('Key needed');
  const words=term.match(/[a-z0-9]+/ig)?.slice(0,5)||[];
  const filter=['onSale=true','onlineAvailability=true',...words.map(w=>'search='+w)].join('&');
  const query=new URLSearchParams({apiKey:env.BESTBUY_API_KEY,format:'json',show:'sku,name,url,image,regularPrice,salePrice,upc,modelNumber',sort:'percentSavings.desc',pageSize:'40'});
  const data=JSON.parse(await get('https://api.bestbuy.com/v1/products('+filter+')?'+query));
  return data.products.filter(p=>safe(p.url)).map(p=>({store:'Best Buy',title:p.name,url:p.url,price:cents(p.salePrice),regular:cents(p.regularPrice),code:p.upc,model:p.modelNumber}));
}
