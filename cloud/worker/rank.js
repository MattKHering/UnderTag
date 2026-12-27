export const median=values=>{
  const a=[...values].sort((a,b)=>a-b),n=a.length;
  return n?Math.round((a[Math.floor(n/2)]+a[Math.floor((n-1)/2)])/2):null;
};
export function stats(points,now,seen){
  if(!points.length)return {};
  const p=points.map(o=>o[1]),prior=p.slice(0,-1),current=p.at(-1),low=Math.min(...p),prev=prior.at(-1),old=prior.length?Math.min(...prior):null;
  const status=!old?'':current<old?'New low':current===old&&prev>old?'Matched low':current>low&&current<=low*1.05?'Near low':'';
  const lows={},averages={};
  for(const d of [1,7,30,90,180,365]){
    const start=now-d*86400,values=points.filter(o=>o[0]>=start).map(o=>o[1]);
    if(!values.length&&seen>=start)values.push(current);
    lows[d]=values.length?Math.min(...values):null;
    averages[d]=values.length?Math.round(values.reduce((a,b)=>a+b)/values.length):null;
  }
  const counts=new Map();
  for(const x of p)counts.set(x,(counts.get(x)||0)+1);
  return {low,high:Math.max(...p),previous:prev,previousLow:old,first:points[0][0],last:points.at(-1)[0],status,
    median:median(p),average:Math.round(p.reduce((a,b)=>a+b)/p.length),lows,averages,typical:prior.length>=3?median(prior):null,
    mode:[...counts].sort((a,b)=>b[1]-a[1])[0][0],visits:counts.get(current),lastLow:points.findLast(o=>o[1]===low)[0]};
}
export function matches(r,i){
  const t=(i.title+' '+(i.retailer||'')+' '+(i.store||'')+' '+i.source).toLowerCase();
  const hit=r.keyword.toLowerCase().split('|').some(group=>group.split('&').every(k=>k.trim().startsWith('!')?!t.includes(k.trim().slice(1)):t.includes(k.trim())));
  return hit&&(!r.ceiling||i.price&&i.price<=r.ceiling)&&(!r.lows||['New low','Matched low'].includes(i.status))&&(!r.discount||i.discount>=r.discount);
}
export function rank(i,history,peers=[],now){
  const s=stats(history,now,i.seen),p=i.price;
  const others=peers.filter(x=>x.id!==i.id&&x.price&&x.live);
  const market=median(others.map(x=>x.price));
  const pct=base=>base&&p?Math.round(100*(1-p/base)):0;
  const drop=pct(s.previous),gap=pct(market),typical=pct(s.typical),advertised=pct(i.regular);
  const discount=Math.max(0,typical,advertised,gap);
  const risk=/deposit|installment|per month|\/mo\b|trade.in|parts only|empty box|subscription|gift card|replacement|accessory/i.test(i.title);
  const anomaly=!!p&&!risk&&(drop>=50||typical>=60||gap>=70);
  const reasons=[];
  if(drop>0)reasons.push(drop+'% below previous');
  if(typical>0)reasons.push(typical+'% below prior median');
  if(gap>0)reasons.push(gap+'% below other offers');
  if(advertised>0)reasons.push(advertised+'% off listed regular price');
  if(advertised>=30&&s.typical&&typical<5)reasons.push('Advertised discount is close to usual pricing');
  if(risk)reasons.push('Check eligibility or product type');
  const score=p?Math.min(100,Math.max(0,Math.round(Math.max(0,typical)*.3+Math.max(0,gap)*.25+Math.max(0,drop)*.2+Math.max(0,advertised)*.1+(now-i.published<3600?8:0)+(s.status==='New low'?7:0)-(risk?20:0)))):0;
  const windows=[30,90,365].filter(d=>p&&s.first<=now-d*86400&&p===s.lows[d]&&s.previous&&s.previous>p&&history.some(([t,v])=>t>=now-d*86400&&v>p));
  const savings=p?Math.max(0,(s.typical||market||i.regular||s.previous||p)-p):0;
  return {...i,savings,windows,previousLow:s.previousLow,status:p?s.status:'',low:s.low,previous:s.previous,discount,drop,anomaly,score,reasons,market,peers:others.map(x=>x.id)};
}

// Estimate using non-overlapping windows with observed endpoints, excluding long data gaps.
export function outlook(points,days){
  const length=days*86400,samples=[];
  let begin=0;
  for(let end=1;end<points.length;end++){
    if(points[end][0]-points[end-1][0]>length/2){begin=end;continue}
    if(points[end][0]-points[begin][0]<length)continue;
    const window=points.slice(begin,end).map(v=>v[1]);
    samples.push(Math.min(...window,points[end][0]===points[begin][0]+length?points[end][1]:Infinity)<window[0]);
    begin=end;
  }
  if(samples.length<10)return null;
  return {windows:samples.length,rate:Math.round(100*samples.filter(Boolean).length/samples.length)};
}
