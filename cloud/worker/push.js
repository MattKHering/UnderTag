import {buildPushPayload} from '@block65/webcrypto-web-push';
export async function keys(db){
  const read=async()=>JSON.parse((await db.prepare("SELECT value FROM prefs WHERE id='vapid'").first())?.value||'null');
  const existing=await read();
  if(existing)return existing;
  const pair=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
  const priv=await crypto.subtle.exportKey('jwk',pair.privateKey);
  const pub=new Uint8Array(await crypto.subtle.exportKey('raw',pair.publicKey));
  const value={publicKey:btoa(String.fromCharCode(...pub)).replaceAll('+','-').replaceAll('/','_').replaceAll('=',''),privateKey:priv.d};
  await db.prepare("INSERT OR IGNORE INTO prefs VALUES('vapid',?)").bind(JSON.stringify(value)).run();
  return read();
}
export function valid(s){
  const u=new URL(s.endpoint);
  return u.protocol==='https:'&&!u.port&&!u.username&&!u.password&&
    /^(web\.push\.apple\.com|fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|[a-z0-9.-]+\.notify\.windows\.com)$/.test(u.hostname)&&
    /^[\w-]{87}$/.test(s.keys?.p256dh)&&/^[\w-]{22}$/.test(s.keys?.auth);
}
export async function notify(db,text,origin,env,only){
  const devices=only?[only]:(await db.prepare('SELECT value FROM devices LIMIT 8').all()).results.map(r=>JSON.parse(r.value));
  const results=[];
  for(const sub of devices){
    try{
      if(!valid(sub))continue;
      const payload=await buildPushPayload({data:text,options:{ttl:900}},sub,{...await keys(db),subject:origin});
      const res=await fetch(sub.endpoint,{...payload,redirect:'error',signal:AbortSignal.timeout(6000)});
      if([404,410].includes(res.status))await db.prepare('DELETE FROM devices WHERE id=?').bind(sub.endpoint).run();
      results.push(res.ok);
    }catch{results.push(false)}
  }
  if(!only){
    const channels=[];
    if(env.DISCORD_WEBHOOK)channels.push([env.DISCORD_WEBHOOK,{content:text,allowed_mentions:{parse:[]}}]);
    if(env.TELEGRAM_TOKEN&&env.TELEGRAM_CHAT)channels.push(['https://api.telegram.org/bot'+env.TELEGRAM_TOKEN+'/sendMessage',{chat_id:env.TELEGRAM_CHAT,text}]);
    if(env.RESEND_API_KEY&&env.MAIL_FROM&&env.MAIL_TO)channels.push(['https://api.resend.com/emails',{from:env.MAIL_FROM,to:[env.MAIL_TO],subject:'UnderTag alert',text},{Authorization:'Bearer '+env.RESEND_API_KEY}]);
    for(const [url,body,headers] of channels){
      try{results.push((await fetch(url,{method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(6000)})).ok)}catch{results.push(false)}
    }
  }
  return {sent:results.filter(Boolean).length,failed:results.filter(v=>!v).length};
}
