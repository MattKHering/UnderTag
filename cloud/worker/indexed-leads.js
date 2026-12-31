import {directory} from './source-directory.js';
const providers=new Map(directory.flatMap(([,sites])=>sites.map(([name,url])=>[name,new URL(url).hostname.replace(/^www\./,'')])));
const states=new Set(['found','no-results','blocked','unavailable']);
function acceptable(url,domain){
  if(typeof url!=='string'||url.length>500)return false;
  try{
    const u=new URL(url),host=u.hostname.toLowerCase();
    return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&(host===domain||host.endsWith('.'+domain))&&
      ![...u.searchParams.keys()].some(k=>/^(?:api[-_]?key|access[-_]?token|auth(?:orization)?|password|secret|signature|session|wordfence_syncAttackData|x-amz-.+)$/i.test(k));
  }catch{return false}
}
export function validateIndex(raw){
  if(!raw||raw.version!==1||!Number.isInteger(raw.updated)||raw.updated<=0||!Array.isArray(raw.sources)||raw.sources.length!==providers.size)throw Error('Invalid index');
  const map=new Map();
  for(const s of raw.sources){
    if(!s||!providers.has(s.name)||map.has(s.name)||!states.has(s.state)||!Number.isInteger(s.checked)||s.checked<=0||s.checked>raw.updated||!Array.isArray(s.links)||s.links.length>3)throw Error('Invalid indexed source');
    if((s.state==='found')!==!!s.links.length)throw Error('Invalid index status');
    const links=s.links.map(l=>{
      if(!l||typeof l.label!=='string'||!l.label.trim()||l.label.length>100||!acceptable(l.url,providers.get(s.name)))throw Error('Invalid indexed link');
      return {url:l.url,label:l.label};
    });
    if(new Set(links.map(l=>l.url)).size!==links.length)throw Error('Duplicate indexed link');
    map.set(s.name,{name:s.name,state:s.state,checked:s.checked,links});
  }
  return {updated:raw.updated,sources:map};
}
// Community posts concerning the requested merchant, not a scan of that merchant's catalog.
const retailerAliases={
 'Amazon Outlet':['amazon'], 'Amazon Resale':['amazon'],
 'Best Buy Outlet':['best buy','bestbuy'], 'Dell Outlet':['dell'],
 'Newegg Shell Shocker':['newegg'], "Ben's Bargains":["ben's bargains","bens bargains"],
 'The Grommet':['the grommet','grommet'], 'DailySteals':['dailysteals','daily steals'],
 'Clark Deals':['clark deals'], 'Costco97':['costco97'], 'Hip2Save':['hip2save'],
 'Krazy Coupon Lady':['krazy coupon lady']
};
const qualifiers={
 'Amazon Outlet':/\boutlet\b|\boverstock\b|\bclearance\b/i,
 'Amazon Resale':/\bresale\b|\bwarehouse\b|\brenewed\b|\brefurb|\bused\b|\bopen.box\b/i,
 'Best Buy Outlet':/\boutlet\b|\bclearance\b|\brefurb|\bopen.box\b/i,
 'Dell Outlet':/\boutlet\b|\brefurb|\bopen.box\b/i,
 'Newegg Shell Shocker':/\bshell.shocker\b/i
};
const escapeRX=s=>s.replace(/[.*+?^$(){}|[\]\\]/g,'\\$&');
export function providerPosts(name,items){
 const aliases=retailerAliases[name]||[name.toLowerCase()];
 const direct=[],related=[];
 for(const i of items){
   if(!i.live||i.duplicate||i.action==='hidden')continue;
   if(i.source===name||i.source===name+' API'){direct.push(i);continue}
   const title=String(i.title||''),merchant=[i.retailer,i.store].filter(Boolean).map(s=>String(s).trim().toLowerCase());
   if(qualifiers[name]&&!qualifiers[name].test(title+' '+(i.condition||'')))continue;
   if(aliases.some(a=>merchant.includes(a)||new RegExp('\\b(?:at|from|via|on)\\s+'+escapeRX(a)+'\\b','i').test(title)))related.push(i);
 }
 return {direct,related};
}
