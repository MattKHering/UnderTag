// Minimum request intervals and conservative retry timing. No provider block bypass.
export function retryAfterSeconds(value,now=Date.now()){
  if(!value)return 0;
  if(/^\d+$/.test(value)){const n=Number(value);return Number.isSafeInteger(n)?n:0;}
  const t=Date.parse(value);
  return Number.isFinite(t)?Math.max(0,Math.ceil((t-now)/1000)):0;
}
export function httpError(response,now=Date.now()){
  const seconds=retryAfterSeconds(response.headers.get('Retry-After'),now);
  return Error('HTTP '+response.status+(seconds?' · Retry after '+seconds+'s':''));
}
export function waitSeconds(interval,error){
  if(!error)return interval;
  const status=Number(/^HTTP (\d{3})/.exec(error)?.[1]);
  const hint=Number(/· Retry after (\d+)s$/.exec(error)?.[1])||0;
  // Respect Retry-After, avoid repeated attempts against blocked sources, and
  // slow down transient format/network errors rather than request every 5 min.
  return Math.max(interval,hint,status===403||status===401?3600:status===429?1800:900);
}
export function isDue(h,now){
  return !String(h.state).endsWith('needed')&&now-(h.checked||0)>=waitSeconds(h.interval,h.error);
}
