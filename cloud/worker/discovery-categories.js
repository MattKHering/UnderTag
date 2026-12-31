// Discovery-only categories: never infer a past price from list-price claims.
const DAY=86400;
const recent=(stamp,now)=>Number.isFinite(stamp)&&stamp<=now&&stamp>=now-7*DAY;
const centsLabel=label=>{
  const match=typeof label==='string'&&label.match(/^\$([0-9]+(?:,[0-9]{3})*)(?:\.([0-9]{2}))?$/);
  if(!match)return null;
  const value=Number(match[1].replaceAll(',',''))*100+Number(match[2]||0);
  return Number.isSafeInteger(value)?value:null;
};
export function freeGiveaway(i){
  // A coupon, free shipping, or unpriced listing is not proof of a free product.
  return i.kind!=='coupon'&&i.price===0;
}
const change=(type,from,to,stamp)=>({type,from,to,stamp,saved:from-to,percent:100*(from-to)/from});
export function observedDrop(i,now=Date.now()/1000){
  if(!i.live||!Number.isSafeInteger(i.price)||i.price<=0||!Array.isArray(i.points)||i.points.length<2)return null;
  const points=i.points;
  let j=points.length-1;
  if(points[j][1]!==i.price)return null;
  // Repeated observations of the same price must not refresh the actual drop timestamp.
  while(j>0&&points[j-1][1]===i.price)j--;
  if(!j)return null;
  const [stamp,price]=points[j], [priorStamp,prior]=points[j-1];
  if(!recent(stamp,now)||!Number.isFinite(priorStamp)||priorStamp>=stamp||!Number.isSafeInteger(prior)||prior<=price)return null;
  return change('observed',prior,price,stamp);
}
export function reportedDrop(i,kind,now=Date.now()/1000){
  if(kind==='native'&&!i.live||kind==='current'&&i.kind!=='deal')return null;
  const from=kind==='native'?i.regular:centsLabel(i.reference);
  const stamp=kind==='native'?i.published:i.stamp;
  if(!Number.isSafeInteger(from)||!Number.isSafeInteger(i.price)||i.price<=0||from<=i.price||!recent(stamp,now))return null;
  return change('reported',from,i.price,stamp);
}
export function recentDropSections(native,current,now=Date.now()/1000){
  const observed=[],reported=[];
  for(const [kind,rows] of [['native',native],['current',current]])for(const i of rows){
    const actual=kind==='native'?observedDrop(i,now):null;
    if(actual){observed.push({kind,i,change:actual});continue;}
    const claim=reportedDrop(i,kind,now);
    if(claim)reported.push({kind,i,change:claim});
  }
  // Most recent 24-hour bucket first; within a bucket compare percentage and actual dollars.
  const compare=(a,b)=>Math.floor((now-a.change.stamp)/DAY)-Math.floor((now-b.change.stamp)/DAY)||
    b.change.percent-a.change.percent||b.change.saved-a.change.saved||b.change.stamp-a.change.stamp;
  return {observed:observed.sort(compare),reported:reported.sort(compare)};
}
