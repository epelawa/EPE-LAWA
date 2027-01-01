/** Coarse labels only. Never log paths containing member ids, query strings,
 * search terms, IP addresses or complete user agents. Labels are hints, not identity. */
export function trafficLabels(path: string, headers: Pick<Headers,'get'>) {
  const family = path.startsWith('/admin') ? 'admin' : path.startsWith('/api/push/') ? 'push_job' : path.startsWith('/api/cron/') ? 'cron' : path.startsWith('/api/mobile/') ? 'mobile_api' : path.startsWith('/api/') ? 'api' : path.startsWith('/_next/') ? 'asset' : 'page';
  const ua=headers.get('user-agent')??'';
  const caller=/playwright|headlesschrome/i.test(ua)?'automation_hint':/bot|crawler|spider/i.test(ua)?'crawler_hint':headers.get('x-epelawa-app')==='mobile'?'mobile_hint':'unknown';
  return {family,caller};
}
/** Also used by public API routes intentionally excluded from the proxy. */
export function attributePublicTraffic(family:'live_snapshot'|'home_news',request?:Request){
 if(process.env.TRAFFIC_ATTRIBUTION_ENABLED!=='1')return;
 const caller=request?trafficLabels('/',request.headers).caller:'unknown';
 console.info(JSON.stringify({traffic:1,family,caller}));
}
