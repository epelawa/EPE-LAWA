import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";

const layout = readFileSync(new URL("../apps/main/app/layout.tsx", import.meta.url), "utf8");
const liveHome = readFileSync(new URL("../apps/main/app/api/live/home/route.ts", import.meta.url), "utf8");
const liveQueues = readFileSync(new URL("../apps/main/app/api/live/queues/route.ts", import.meta.url), "utf8");
const feed = readFileSync(new URL("../apps/main/app/feed.xml/route.ts", import.meta.url), "utf8");
const sitemap = readFileSync(new URL("../apps/main/app/sitemap.ts", import.meta.url), "utf8");
const robots = readFileSync(new URL("../apps/main/app/robots.ts", import.meta.url), "utf8");
const visitPing = readFileSync(new URL("../apps/main/components/visit-ping.tsx", import.meta.url), "utf8");
const homePill = readFileSync(new URL("../apps/main/components/home-live-pill.tsx", import.meta.url), "utf8");
const migration = readFileSync(new URL("../../backend/supabase/migrations/20261209110000_ai_tick_15_minute_schedule.sql", import.meta.url), "utf8");
const mainConfig = readFileSync(new URL("../apps/main/next.config.ts", import.meta.url), "utf8");
const adminConfig = readFileSync(new URL("../apps/admin/next.config.ts", import.meta.url), "utf8");

const EXCLUDED = ["typescript", "@swc/**", "@next/swc*", "@electric-sql/pglite", "playwright*", "@esbuild/**", "@turbo/**"];

test("the AI heartbeat runs every 15 minutes, not every 5", () => {
  assert.match(migration, /cron\.schedule\('epe-ai-autopilot-tick', '\*\/15 \* \* \* \*', 'select public\.ai_tick_dispatch\(\)'\)/);
  assert.match(migration, /cron\.unschedule\('epe-ai-autopilot-tick'\)/);
  assert.doesNotMatch(migration, /\*\/5 \* \* \* \*/);
});

test("the public live feed is edge-cached instead of per-request functions; private queues stay uncached", () => {
  assert.match(liveHome, /s-maxage=15, stale-while-revalidate=30/);
  assert.match(liveHome, /Public data only, no personal data/);
  assert.match(liveQueues, /no-store/, "admin queue counts must never be shared edge-cached");
});

test("crawlers are pointed away from the staff workspace, APIs and auth", () => {
  assert.match(robots, /disallow: \["\/admin", "\/api\/", "\/login", "\/auth", "\/dashboard"\]/);
});

test("the sitemap is ISR-cached, the feed keeps its edge cache, and the layout no longer hard-blocks per-page caching", () => {
  assert.match(feed, /s-maxage=300/, "the RSS feed must stay edge-cached, not per-request");
  assert.match(sitemap, /export const revalidate = 3600;/);
  assert.doesNotMatch(layout, /force-dynamic/);
});

test("function bundles leave build-time and test-only packages out of the trace", () => {
  for (const config of [mainConfig, adminConfig]) {
    assert.match(config, /outputFileTracingExcludes/);
    for (const pattern of EXCLUDED) assert.match(config, new RegExp(pattern.replace(/[*]/g, "\\*")), pattern);
  }
});

test("browser load stays cheap: analytics once per session, live polling only in visible tabs", () => {
  assert.match(visitPing, /sessionStorage\.getItem\(COUNTED_SESSION\)/);
  assert.match(homePill, /visibilityState !== "visible"[\s\S]{0,120}return/);
});
