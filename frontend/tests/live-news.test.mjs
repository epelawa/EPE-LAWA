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
  assert.match(actions, /setInputEnabled\(row\.cf_input_uid, false\)/, "End switches ingest off");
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
