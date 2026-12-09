import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { newsMediaKey } from "../apps/admin/lib/news-media-key.ts";

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
const mobile = (path) => read(`frontend/apps/mobile/${path}`);
const BASE = "https://pub-8739f54a4b9c4f21ab49e996ac4314a2.r2.dev";

test("news clean-up only ever removes our own uploaded news pictures", () => {
  assert.equal(newsMediaKey(`${BASE}/media/covers/2026/12/ab12-lawal.webp`, BASE), "media/covers/2026/12/ab12-lawal.webp");
  assert.equal(newsMediaKey(`${BASE}/media/covers/2026/12/a%20b.webp`, `${BASE}/`), "media/covers/2026/12/a b.webp");
  // Outside pictures, other folders and tricks are never touched.
  assert.equal(newsMediaKey("https://upload.wikimedia.org/x/LASU.jpg", BASE), null);
  assert.equal(newsMediaKey(`${BASE}/media/submissions/logo.webp`, BASE), null);
  assert.equal(newsMediaKey(`${BASE}/media/covers/../submissions/logo.webp`, BASE), null);
  assert.equal(newsMediaKey(`${BASE}/media/covers/%2E%2E/x.webp`, BASE), null);
  assert.equal(newsMediaKey(`http://pub-8739f54a4b9c4f21ab49e996ac4314a2.r2.dev/media/covers/x.webp`, BASE), null);
  assert.equal(newsMediaKey(`${BASE}/media/covers/x.webp`, undefined), null);
});

test("news retention: monthly job, admin switch, picture queue (migration 20270129090000)", () => {
  const sql = read("backend/supabase/migrations/20270129090000_news_retention.sql");
  assert.match(sql, /date_trunc\('month', now\(\) at time zone 'Africa\/Lagos'\)/, "only the current WAT month is kept");
  assert.match(sql, /cron\.schedule\('epe-news-retention', '10 23 \* \* \*'/);
  assert.match(sql, /where not exists \(select 1 from public\.article_versions v where v\.cover_url = u\)/, "a picture still used is never queued");
  assert.match(sql, /'news\.retention', '\{"enabled": true\}'/);
  assert.match(sql, /staff_news_retention_set[\s\S]*?staff_full_admin\(\)/);
  assert.match(sql, /media_delete_queue_take[\s\S]*?service_role/);
  const route = read("frontend/apps/main/app/api/cron/news-retention/route.ts");
  assert.match(route, /news_retention_consume/);
  assert.match(route, /drainNewsMedia/);
  assert.match(read("frontend/apps/admin/lib/danger.ts"), /drainNewsMedia\(\)/, "Delete all news also removes pictures");
  assert.match(read("frontend/apps/main/lib/mobile-admin.ts"), /"news\.cleanup"/);
  assert.match(mobile("app/admin/newsroom.tsx"), /<NewsCleanup /);
  assert.match(mobile("src/features/admin/news-cleanup.tsx"), /staff_news_retention_status/);
});

test("section swipes are on for every phone once (v3 prefs keep tabs and haptics choices)", () => {
  const store = mobile("src/features/gestures/store.ts");
  assert.match(store, /const FILE = "gesture-prefs\.v3"/);
  assert.match(store, /v2 && typeof v2\.subTabs === "boolean"/);
  assert.doesNotMatch(store, /v2\.sections/);
});
