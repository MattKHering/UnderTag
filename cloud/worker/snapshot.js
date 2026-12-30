// Public projection deliberately excludes all personal tables and offer annotations.
export async function snapshot(db,env={}){
  const [offers,history,scans,exposure]=await db.batch([
    "SELECT value,first,active FROM offers WHERE source!='My stores' ORDER BY first DESC,id",
    "SELECT h.* FROM history h JOIN (SELECT id FROM offers WHERE source!='My stores' ORDER BY first DESC,id) o ON h.id=o.id ORDER BY stamp",
    "SELECT * FROM scans WHERE source!='My stores'",
    "SELECT uid,early,front FROM exposure"
  ].map(sql=>db.prepare(sql)));
  return {rows:offers.results.map(({value,...rest})=>({...JSON.parse(value),...rest})),
    history:history.results,scans:scans.results,exposure:exposure.results,
    partnerSources:(env.PARTNER_SOURCES||[]).map(({source,interval})=>({source,interval})),
    enabled:['WOOT_API_KEY','STORE_FEED_URL'].filter(k=>env[k])};
}
