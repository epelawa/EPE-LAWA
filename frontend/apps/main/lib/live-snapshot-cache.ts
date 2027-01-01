import 'server-only';
import type { LiveSnapshot, LiveBroadcast, TickerLine } from './live-news-shared';
import { activeTickerLines, liveOverdue } from './live-news-shared';
import { perfLog } from './perf-log';

// Fixed public projection only. Lua fences publication against cross-worker
// invalidation and coalesces origin reads across workers. Never cache sessions.
export const LIVE_CACHE_KEY = 'epl:public:live:v2';
const EPOCH = `${LIVE_CACHE_KEY}:epoch`, LOCK = `${LIVE_CACHE_KEY}:lock`;
const TTL = 15;
const READ = `-- live-read
local epoch=redis.call('GET',KEYS[2]) or ''
local data=redis.call('GET',KEYS[1]) or ''
local lock=0
if data=='' then lock=redis.call('SET',KEYS[3],ARGV[1],'NX','EX',10) and 1 or 0 end
return {epoch,data,lock}`;
const WRITE = `-- live-write
if (redis.call('GET',KEYS[2]) or '')==ARGV[1] and redis.call('GET',KEYS[3])==ARGV[2] then
redis.call('SET',KEYS[1],ARGV[3],'EX',ARGV[4]);redis.call('DEL',KEYS[3]);return 1 end
return 0`;
const RELEASE = `-- live-release
if redis.call('GET',KEYS[1])==ARGV[1] then return redis.call('DEL',KEYS[1]) end return 0`;
const INVALIDATE = `-- live-invalidate
redis.call('SET',KEYS[2],ARGV[1]);redis.call('DEL',KEYS[1],KEYS[3]);return 1`;
let pending: Promise<LiveSnapshot> | null = null;
let generation = 0;
export function redisConfigured(): boolean { return Boolean(redisConfig()); }
function redisConfig() {
  try {
    const url = new URL(process.env.UPSTASH_REDIS_REST_URL || '');
    const token = process.env.UPSTASH_REDIS_REST_TOKEN;
    if (url.protocol !== 'https:' || !url.hostname.endsWith('.upstash.io') || url.username || url.password || url.pathname !== '/' || url.search || url.hash || !token) return null;
    return { url: url.origin, token };
  } catch { return null; }
}
async function command(args: (string | number)[]): Promise<unknown> {
  const config = redisConfig();
  if (!config) throw new Error('cache_not_configured');
  const response = await fetch(config.url, {
    method: 'POST', headers: { Authorization: `Bearer ${config.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(args), cache: 'no-store', signal: AbortSignal.timeout(800),
  });
  if (!response.ok) throw new Error('cache_unavailable');
  const text = await response.text();
  if (text.length > 50_000) throw new Error('cache_response_limit');
  const body = JSON.parse(text);
  if (!body || body.error) throw new Error('cache_unavailable');
  return body.result;
}
const nullableText = (x: unknown, max: number): x is string | null => x === null || (typeof x === 'string' && x.length <= max);
const date = (x: unknown): x is string | null => x === null || (typeof x === 'string' && Number.isFinite(Date.parse(x)));
/** Reconstruct instead of spreading objects: extra database/private fields can
 * never leave this module, even if an accidental writer poisoned Redis. */
function projection(value: unknown): LiveSnapshot | null {
  if (!value || typeof value !== 'object') return null;
  const d = value as LiveSnapshot;
  if (d.state !== 'ok' || !Array.isArray(d.ticker) || d.ticker.length > 8) return null;
  const ticker: TickerLine[] = [];
  for (const l of d.ticker) {
    if (!l || typeof l.id !== 'string' || l.id.length > 100 || typeof l.text !== 'string' || l.text.length > 2000 || !nullableText(l.url,2048) || !['breaking','update','live'].includes(l.tone) || !(l.expiresAt === undefined || date(l.expiresAt))) return null;
    ticker.push({ id:l.id,text:l.text,url:l.url,tone:l.tone,expiresAt:l.expiresAt ?? null });
  }
  let broadcast: LiveBroadcast | null = null;
  const b = d.broadcast;
  if (b !== null) {
    if (!b || typeof b.id !== 'string' || b.id.length > 100 || typeof b.title !== 'string' || b.title.length > 1000 || !nullableText(b.summary,5000) || !['live','paused'].includes(b.status) || !nullableText(b.iframe,2048) || !nullableText(b.hls,2048) || !nullableText(b.whep,2048) || !Number.isFinite(b.likes) || b.likes < 0 || !date(b.startedAt) || !Number.isFinite(b.maxMinutes) || b.maxMinutes <= 0) return null;
    broadcast = {id:b.id,title:b.title,summary:b.summary,status:b.status,iframe:b.iframe,hls:b.hls,whep:b.whep,likes:b.likes,startedAt:b.startedAt,maxMinutes:b.maxMinutes};
    if (liveOverdue(broadcast.startedAt,broadcast.maxMinutes)) broadcast = null;
  }
  return { state:'ok',ticker:activeTickerLines(ticker),broadcast };
}
function snapshot(value: unknown): LiveSnapshot | null {
  if (typeof value !== 'string' || value.length > 40_000) return null;
  try {
    const envelope = JSON.parse(value);
    if (!Number.isFinite(envelope.at) || Date.now()-envelope.at < 0 || Date.now()-envelope.at > TTL*1000) return null;
    return projection(envelope.data);
  } catch { return null; }
}
export async function invalidateLiveSnapshot(): Promise<boolean> {
  generation += 1; pending = null;
  if (!redisConfigured()) return true;
  try { await command(['EVAL',INVALIDATE,3,LIVE_CACHE_KEY,EPOCH,LOCK,crypto.randomUUID()]);return true; } catch { return false; }
}
export async function cachedLiveSnapshot(load: () => Promise<LiveSnapshot>): Promise<LiveSnapshot> {
  if (pending) return pending;
  const current = generation;
  const task = (async () => {
    const start = performance.now();
    const token = crypto.randomUUID();
    let epoch = '', ownsLock = false, hit = false;
    const configured = redisConfigured();
    try {
      if (configured) {
        const result = await command(['EVAL',READ,3,LIVE_CACHE_KEY,EPOCH,LOCK,token]);
        if (!Array.isArray(result) || result.length !== 3 || typeof result[0] !== 'string') throw new Error('cache_shape');
        epoch = result[0]; ownsLock = result[2] === 1;
        const cached = snapshot(result[1]);
        if (cached) { hit = true; return cached; }
        if (!ownsLock && result[1] === '') {
          // Bounded wait for the leader; do not send every waiting worker to
          // the database. An honest retryable read error beats a stampede.
          await new Promise(resolve => setTimeout(resolve,180));
          const cached = snapshot(await command(['GET',LIVE_CACHE_KEY]));
          return cached ?? {state:'error',broadcast:null,ticker:[]};
        }
      }
    } catch { /* Redis outage: one origin read per local in-flight group. */ }
    finally { perfLog({route:'/api/live',op:'redis',ms:performance.now()-start,outcome:hit?'ok':'fallback',category:hit?'hit':configured?'miss_or_unavailable':'disabled'}); }
    try {
      const raw = await load();
      const data = projection(raw) ?? {state:'error' as const,broadcast:null,ticker:[]};
      if (configured && ownsLock && data.state === 'ok' && current === generation) {
        try { await command(['EVAL',WRITE,3,LIVE_CACHE_KEY,EPOCH,LOCK,epoch,token,JSON.stringify({at:Date.now(),data}),TTL]); } catch { /* origin read remains useful */ }
      }
      return data;
    } finally {
      if (ownsLock) try { await command(['EVAL',RELEASE,1,LOCK,token]); } catch { /* expiring lease */ }
    }
  })();
  pending = task;
  try { return await task; } finally { if (pending === task) pending = null; }
}
