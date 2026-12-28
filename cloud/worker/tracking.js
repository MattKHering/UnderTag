
// Never follow redirects supplied by a feed. Accept only one unambiguous item.
export function identity(html,title){
  if(/\b(?:bundle|various|assorted|select sizes|or more|choose from|trade.in|renewed|subscription|refurbished|used|open.box|s&s)\b/i.test(title))return '';
  let text=html;
  for(let n=0;n<2;n++)text=text.replace(/(?:%[0-9a-f]{2})+/gi,s=>{try{return decodeURIComponent(s)}catch{return s}});
  const ids=new Set();
  for(const [,link] of text.matchAll(/(https?:\/\/[^\s"'<>]+?)(?=[\s"'<>]|$)/gi)){
    const nested=link.split(/(?=https?:\/\/)/i);
    for(const part of nested){
      try{
        const u=new URL(part),host=u.hostname.replace(/^(www|smile|m)\./,''),path=u.pathname;
        const patterns={
          'amazon.com':[/\/(?:dp|gp\/product|gp\/aw\/d)\/([A-Z0-9]{10})(?:\/|$)/i,'ASIN'],
          'walmart.com':[/^\/ip\/(?:[^/]+\/)?(\d+)(?:\/|$)/,'Walmart'],
          'target.com':[/\/A-(\d+)(?:\/|$)/,'Target'],
          'bestbuy.com':[/\/(\d{6,9})\.p$/,'Best Buy'],
          'homedepot.com':[/^\/p\/(?:[^/]+\/)?(\d{9})\/?$/,'Home Depot'],
          'newegg.com':[/\/p\/([A-Z0-9-]{8,24})\/?$/i,'Newegg']
        };
        const [pattern,name]=patterns[host]||[];
        const id=pattern&&path.match(pattern)?.[1];
        if(id)ids.add(name+' '+id.toUpperCase());
      }catch{}
    }
  }
  return ids.size===1?[...ids][0]:'';
}
export const scope=i=>i.product?JSON.stringify([i.product,i.condition]):i.id;
export const schema=[
  'CREATE TABLE IF NOT EXISTS products(id TEXT PRIMARY KEY,scope TEXT)',
  'CREATE INDEX IF NOT EXISTS product_scope ON products(scope)',
  'CREATE TABLE IF NOT EXISTS targets(scope TEXT PRIMARY KEY,item TEXT,ceiling INTEGER,near INTEGER)',
  'CREATE TABLE IF NOT EXISTS feedback(item TEXT PRIMARY KEY,action TEXT)',
  'CREATE INDEX IF NOT EXISTS archive_sort ON offers(first DESC,id DESC)'
];
export async function seriesFor(db,id){
  const rows=(await db.prepare(`SELECT h.stamp,h.price,h.id FROM history h
    WHERE h.id=? OR h.id IN (SELECT id FROM products WHERE scope=(SELECT scope FROM products WHERE id=?))
    ORDER BY h.stamp,h.id`).bind(id,id).all()).results;
  return rows.map(r=>[r.stamp,r.price,r.id]);
}
export async function archive(db,u,publicOnly=false){
  const q=(u.searchParams.get('q')||'').trim().toLowerCase().slice(0,120);
  const src=u.searchParams.get('source')||'';
  const offset=Math.max(0,Math.min(1000000,parseInt(u.searchParams.get('offset'))||0));
  const rows=(await db.prepare(`SELECT * FROM offers WHERE ${publicOnly?"source != 'My stores' AND ":""}(?='' OR source=?)
    AND instr(lower(json_extract(value,'$.title')||' '||coalesce(json_extract(value,'$.product'),'')||' '||coalesce(json_extract(value,'$.store'),'')||' '||coalesce(json_extract(value,'$.sku'),'')||' '||coalesce(json_extract(value,'$.retailer'),'')),?)>0
    ORDER BY first DESC,id DESC LIMIT 41 OFFSET ?`).bind(src,src,q,offset).all()).results;
  return {more:rows.length>40,items:rows.slice(0,40).map(r=>({...JSON.parse(r.value),saved:publicOnly?0:r.saved,first:r.first,tag:publicOnly?"":r.tag||'',peers:[],archived:true}))};
}
export function targetHit(t,i,last){
  if(!t||!i.price||!i.live||last?.price===i.price)return '';
  if(t.ceiling&&i.price<=t.ceiling&&(!last?.price||i.price<last.price))return 'Price target';
  if(t.near&&i.previousLow&&i.price<=i.previousLow*(1+t.near/100)&&(!last?.price||i.price<last.price))return 'Within '+t.near+'% of low';
  return '';
}
export function enrich(items,history,targets,feedback){
  const lookup=new Map(targets.map(t=>[t.scope,t]));
  const actions=new Map(feedback.map(f=>[f.item,f.action]));
  const weights=new Map();
  const words=i=>[...new Set((i.title.toLowerCase().match(/[a-z][a-z0-9-]{3,}/g)||[]).filter(x=>!['free','with','shipping','prime','from','your','pack','more','code','coupon','deal','promo'].includes(x)).slice(0,7))];
  for(const i of items){
    i.action=actions.get(i.id)||'';
    i.target=lookup.get(scope(i));
    const amount=i.action==='hidden'?-3:i.action==='bought'?4:i.saved?2:0;
    if(amount)for(const word of words(i))weights.set(word,(weights.get(word)||0)+amount);
  }
  for(const i of items){
    i.relevance=(i.watch?25:0)+(i.target?30:0)+Math.min(20,words(i).reduce((sum,w)=>sum+(weights.get(w)||0),0));
    const points=history.get(i.id)||[];
    i.spark=points.slice(-16).map(p=>p[1]);
    i.rare=points.length>=5&&i.price&&points.filter(p=>p[1]<=i.price).length/points.length<=.2;
  }
}
