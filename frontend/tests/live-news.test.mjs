import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanTicker, isOverdue, onAirFor, tickerRoute, toBroadcast } from "../apps/mobile/src/features/live/core.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const read = (p) => readFileSync(root + p, "utf8");

const row = { id: "b1", title: "Ojude Oba", summary: null, status: "live", playback_hls: "https://customer-abc.cloudflarestream.com/0123/manifest/video.m3u8", likes: 3, started_at: new Date(Date.now() - 10 * 60_000).toISOString(), max_minutes: 90 };

test("live core: overdue broadcasts read as ended; unsafe playback URLs dropped", () => {
  assert.equal(toBroadcast(row).status, "live");
  assert.equal(toBroadcast({ ...row, max_minutes: 5 }).status, "ended");
  assert.equal(toBroadcast({ ...row, playback_hls: "https://evil.example/x.m3u8" }).hls, null);
  assert.equal(toBroadcast({ ...row, status: "ready" }), null);
  assert.equal(toBroadcast(null), null);
  assert.equal(isOverdue(null, 5), false);
  assert.match(onAirFor(new Date(Date.now() - 75 * 60_000).toISOString()), /^1 h 15 min$/);
});

test("live core: ticker rows are cleaned and links map to app routes", () => {
  const lines = cleanTicker([{ id: "1", text: " Road closed ", url: "/news/road-closed", tone: "breaking" }, { id: "2", text: "", tone: "update" }, { id: "3", text: "x", url: "https://evil", tone: "weird" }, null]);
  assert.deepEqual(lines.map((l) => l.id), ["1", "3"]);
  assert.equal(lines[0].text, "Road closed");
  assert.equal(lines[1].url, null);
  assert.equal(lines[1].tone, "breaking");
  assert.equal(tickerRoute("/news/road-closed"), "/article/road-closed");
  assert.equal(tickerRoute("/forum/thread/hello"), "/thread/hello");
  assert.equal(tickerRoute("/live"), "/live");
  assert.equal(tickerRoute("/about"), null);
});

test("live news is realtime-driven and frugal with Cloudflare minutes", () => {
  const migration = read("backend/supabase/migrations/20261216090000_live_news.sql");
  assert.match(migration, /realtime\.send\(/);
  assert.match(migration, /live_broadcasts_one_on_air/);
  assert.doesNotMatch(migration, /stream_key|streamKey/, "ingest keys are never stored");
  const lib = read("frontend/apps/admin/lib/cloudflare-stream.ts");
  assert.match(lib, /import "server-only"/);
  assert.match(lib, /state: "unconfigured"/);
  assert.match(lib, /setInputEnabled/);
  const actions = read("frontend/apps/admin/app/(protected)/live/actions.ts");
  assert.match(actions, /shutDownInput\(db, row\.cf_input_uid, id, row\.created_at\)/, "End switches ingest off");
  assert.match(actions, /deleteRecordings/);
  const mobile = read("frontend/apps/mobile/src/features/live/live.ts");
  assert.match(mobile, /refetchInterval: false/);
  assert.match(mobile, /\.channel\(LIVE_TOPIC\)/);
  const screen = read("frontend/apps/mobile/app/live.tsx");
  assert.match(screen, /setWatching\(false\)/, "the stream is released in the background");
  const web = read("frontend/apps/main/app/live/live-viewer.tsx");
  assert.match(web, /HIDDEN_UNLOAD_MS/);
  assert.doesNotMatch(web, /setInterval\([^)]*fetch/);
  const bar = read("frontend/apps/main/components/live-news-bar.tsx");
  assert.doesNotMatch(bar, /setInterval/);
  assert.match(read("frontend/apps/main/lib/csp.ts"), /https:\/\/\*\.cloudflarestream\.com/);
});

test("live news hardening from review", () => {
  const actions = read("frontend/apps/admin/app/(protected)/live/actions.ts");
  // Go live is never announced unless Cloudflare confirms ingest is on.
  assert.match(actions, /!\(await setInputEnabled\(row\.cf_input_uid, true\)\)\) return await finish\("cloudflare"\)/);
  // A late End cleanup never switches off an input a newer broadcast is using, and a failed shutdown is retryable.
  assert.match(actions, /if \(await inputInUse\(db, uid, id, since\)\) return true;/);
  assert.match(actions, /if \(off && \(await inputInUse\(db, uid, id, since\)\)\) await setInputEnabled\(uid, true\);/, "re-check after disable closes the race");
  assert.match(actions, /status\.in\.\(live,paused\),and\(status\.eq\.ready,created_at\.gt\./, "stale drafts never pin ingest on");
  // createBroadcast inserts before enabling, and drops old drafts only after Cloudflare said yes.
  const create = actions.slice(actions.indexOf("export async function createBroadcast"), actions.indexOf("type LoadedRow"));
  assert.ok(create.indexOf(".insert(") < create.indexOf("setInputEnabled(input.uid, true)"));
  assert.ok(create.indexOf("setInputEnabled(input.uid, true)") < create.indexOf('.eq("status", "ready").neq("id", newId)'));
  // Discard switches ingest off before removing the row, and keeps it on failure.
  assert.match(actions, /return await finish\("discard-ingest-on"\)/);
  assert.match(actions, /export async function switchOffIngest/);
  assert.match(actions, /finish\(off \? "ended" : "ingest-on"\)/);
  const lib = read("frontend/apps/admin/lib/cloudflare-stream.ts");
  // deleteRecordingAfterDays sits beside recording (Cloudflare's shape), and only one broadcast's window is deleted.
  assert.match(lib, /\},\n  deleteRecordingAfterDays: 30,/);
  assert.match(lib, /created < after \|\| created > before/);
  assert.match(lib, /if \(!Number\.isFinite\(before\) \|\| before < after\) return 0;/);
  assert.match(actions, /recordingWindowStart\(db, row\)/);
  // The edge-cached snapshot is read anonymously and only shows active, unexpired ticker lines.
  const snapshot = read("frontend/apps/main/lib/live-news.ts");
  assert.doesNotMatch(snapshot, /import \{ createClient \} from "\.\/supabase"/, "never the cookie (session) client");
  assert.match(snapshot, /persistSession: false/);
  assert.match(snapshot, /\.eq\("active", true\)/);
  // Failed reads are not "nothing on air"; reconnects reconcile.
  const web = read("frontend/apps/main/app/live/live-viewer.tsx");
  assert.match(web, /if \(error\) \{ setNote\("Connection trouble/);
  assert.match(web, /state === "SUBSCRIBED"\) \{ void refetch\(\); void refetchTicker\(\); \}/);
  const bar = read("frontend/apps/main/components/live-news-bar.tsx");
  assert.match(bar, /if \(!showing\) return;/, "idle pages open no realtime socket");
  assert.match(bar, /BUCKET_MS/);
  assert.match(bar, /seq === issued\.current/, "out-of-order responses never restore a stale badge");
  assert.match(bar, /if \(state === "SUBSCRIBED"\) refresh\(\);/);
  assert.match(web, /if \(seq !== readSeq\.current\) return;/);
  const mobile = read("frontend/apps/mobile/src/features/live/live.ts");
  assert.match(mobile, /subscribers === 0/, "the shared channel is reference-counted");
  assert.match(mobile, /throw live\.reason/);
  assert.match(mobile, /connectedOnce \|\| Date\.now\(\) - updatedAt > FRESH_ON_CONNECT_MS/);
  assert.match(read("frontend/apps/mobile/app/live.tsx"), /useFocusEffect\(useCallback\(\(\) => \(\) => setWatching\(false\), \[\]\)\)/);
  assert.match(read("frontend/apps/mobile/app/emergency.tsx"), /maxAge: LAST_FIX_MAX_AGE_MS/);
  const audit = read("backend/supabase/migrations/20261216092000_live_news_audit_strict.sql");
  assert.doesNotMatch(audit, /exception when others/, "audit rows commit with the change or not at all");
});
