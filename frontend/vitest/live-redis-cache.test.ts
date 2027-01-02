import {beforeEach,afterEach,test,expect,vi} from 'vitest';
const clean={state:'ok' as const,broadcast:null,ticker:[]};
let store:Map<string,string>;
function emulate(){
 return vi.fn(async (_url:unknown,init:RequestInit)=>{
  const a=JSON.parse(init.body as string) as (string|number)[];
  let result:unknown=null;
  if(a[0]==='GET')result=store.get(String(a[1]))??null;
  else{
   const code=String(a[1]),n=Number(a[2]),keys=a.slice(3,3+n).map(String),args=a.slice(3+n).map(String);
   if(code.includes('-- live-read')){
    const value=store.get(keys[0])??'';const locked=store.has(keys[2]);
    if(!value&&!locked)store.set(keys[2],args[0]);
    result=[store.get(keys[1])??'',value,!value&&!locked?1:0];
   }else if(code.includes('-- live-write')){
    if((store.get(keys[1])??'')===args[0]&&store.get(keys[2])===args[1]){store.set(keys[0],args[2]);store.delete(keys[2]);result=1;}else result=0;
   }else if(code.includes('-- live-release')){if(store.get(keys[0])===args[0])store.delete(keys[0]);result=1;}
   else if(code.includes('-- live-invalidate')){store.set(keys[1],args[0]);store.delete(keys[0]);store.delete(keys[2]);result=1;}
  }
  return new Response(JSON.stringify({result}));
 });
}
beforeEach(()=>{store=new Map();vi.resetModules();vi.stubEnv('UPSTASH_REDIS_REST_URL','https://fixture.upstash.io');vi.stubEnv('UPSTASH_REDIS_REST_TOKEN','synthetic');vi.stubEnv('PERF_LOG','off');vi.stubGlobal('fetch',emulate());});
afterEach(()=>{vi.unstubAllGlobals();vi.unstubAllEnvs();});
test('parallel public reads load origin once and reuse only the public projection',async()=>{
 const {cachedLiveSnapshot}=await import('../apps/main/lib/live-snapshot-cache');
 const load=vi.fn(async()=>({...clean,private:'secret'}));
 const values=await Promise.all(Array.from({length:20},()=>cachedLiveSnapshot(load)));
 expect(load).toHaveBeenCalledTimes(1);expect(JSON.stringify(values)).not.toContain('secret');
 expect(await cachedLiveSnapshot(load)).toEqual(clean);expect(load).toHaveBeenCalledTimes(1);
});
test('invalidation from a different worker fences a slow old writer',async()=>{
 const first=await import('../apps/main/lib/live-snapshot-cache');
 let complete!:(x:typeof clean)=>void;const load=vi.fn(()=>new Promise<typeof clean>(r=>{complete=r;}));
 const pending=first.cachedLiveSnapshot(load);await vi.waitFor(()=>expect(load).toHaveBeenCalledOnce());
 vi.resetModules();const second=await import('../apps/main/lib/live-snapshot-cache');
 expect(await second.invalidateLiveSnapshot()).toBe(true);complete(clean);await pending;
 expect(store.has(first.LIVE_CACHE_KEY)).toBe(false);
 const fresh=vi.fn(async()=>clean);await second.cachedLiveSnapshot(fresh);expect(fresh).toHaveBeenCalledOnce();
});
test('another worker waits for the leader instead of stampeding the database',async()=>{
 const first=await import('../apps/main/lib/live-snapshot-cache');let complete!:(x:typeof clean)=>void;
 const load=vi.fn(()=>new Promise<typeof clean>(r=>{complete=r;}));const waiting=first.cachedLiveSnapshot(load);
 await vi.waitFor(()=>expect(load).toHaveBeenCalledOnce());vi.resetModules();const second=await import('../apps/main/lib/live-snapshot-cache');
 const other=vi.fn(async()=>clean);const follower=second.cachedLiveSnapshot(other);complete(clean);await waiting;
 expect(await follower).toEqual(clean);expect(other).not.toHaveBeenCalled();
});
test('Redis outages fall back locally and failed/partial snapshots are never written',async()=>{
 vi.stubGlobal('fetch',vi.fn().mockRejectedValue(new Error('down')));
 const {cachedLiveSnapshot}=await import('../apps/main/lib/live-snapshot-cache');
 const load=vi.fn(async()=>clean);expect(await cachedLiveSnapshot(load)).toEqual(clean);expect(load).toHaveBeenCalledOnce();
 vi.stubGlobal('fetch',emulate());const bad=vi.fn(async()=>({...clean,state:'error' as const}));
 expect((await cachedLiveSnapshot(bad)).state).toBe('error');expect(store.size).toBe(0);
});
test('expired ticker and timed-out broadcasts are removed even on a Redis hit',async()=>{
 const {LIVE_CACHE_KEY,cachedLiveSnapshot}=await import('../apps/main/lib/live-snapshot-cache');
 store.set(LIVE_CACHE_KEY,JSON.stringify({at:Date.now(),data:{...clean,ticker:[{id:'1',text:'Expired',tone:'breaking',url:null,expiresAt:'2020-01-01T00:00Z'}],broadcast:{id:'live',title:'Live',summary:null,status:'live',iframe:null,hls:null,whep:null,likes:0,startedAt:'2020-01-01T00:00Z',maxMinutes:30},private:'secret'}}));
 const load=vi.fn(async()=>clean);expect(await cachedLiveSnapshot(load)).toEqual(clean);expect(load).not.toHaveBeenCalled();
});
