import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const root = new URL('../../', import.meta.url);
const read = (path) => readFile(new URL(path, root), 'utf8');

test('site visits are recorded once per browser per day with no personal identifier', async () => {
  const [migration, route, ping, layout, viewPing, key] = await Promise.all([
    read('backend/supabase/migrations/20261203170000_site_visitor_analytics.sql'),
    read('frontend/apps/main/app/api/analytics/visit/route.ts'),
    read('frontend/apps/main/components/visit-ping.tsx'),
    read('frontend/apps/main/app/layout.tsx'),
    read('frontend/apps/main/components/article-view-ping.tsx'),
    read('frontend/apps/main/lib/visitor-key.ts'),
  ]);

  assert.match(migration, /create table if not exists public\.site_visits/);
  assert.match(migration, /constraint site_visits_one_per_visitor_day unique \(visitor_key, visited_on\)/, 'one row per browser per UTC day');
  assert.match(migration, /constraint site_visits_visitor_key_format check \(visitor_key ~ '\^\[a-f0-9\]\{32\}\$'\)/, 'only random browser keys, never raw identifiers');
  assert.match(migration, /alter table public\.site_visits enable row level security;/);
  assert.doesNotMatch(migration, /create policy/, 'no direct table reads; aggregates only');
  assert.match(migration, /function public\.record_site_visit\(p_visitor_key text\)/);
  assert.match(migration, /on conflict \(visitor_key, visited_on\) do nothing/);
  assert.match(migration, /revoke all on function public\.record_site_visit\(text\) from public, anon, authenticated/);
  assert.match(migration, /grant execute on function public\.record_site_visit\(text\) to anon, authenticated/);

  assert.match(route, /record_site_visit/);
  assert.match(route, /\^\[a-f0-9\]\{32\}\$/, 'the route validates the key shape before the database sees it');
  assert.match(route, /error: |console\.error/);

  assert.match(ping, /epe-lawa:visit-counted/, 'the beacon counts at most once per browser session');
  assert.match(ping, /sessionStorage/);
  assert.match(ping, /keepalive: true/);
  assert.match(ping, /\/api\/analytics\/visit/);
  assert.match(layout, /<VisitPing \/>/, 'the beacon is mounted once for the whole public site');

  assert.match(key, /epe-lawa:viewer-key/, 'the visit counter reuses the read counter browser key');
  assert.match(key, /crypto\.randomUUID\(\)/, 'the key is random, not derived from anything personal');
  assert.match(viewPing, /from "\.\.\/lib\/visitor-key"/, 'the read counter shares the same key module');
  assert.doesNotMatch(viewPing, /localStorage/, 'the key generation lives in one place only');
});

test('the admin analytics page reports unique visitors without identifying anyone', async () => {
  const [migration, page] = await Promise.all([
    read('backend/supabase/migrations/20261203170000_site_visitor_analytics.sql'),
    read('frontend/apps/admin/app/(protected)/analytics/page.tsx'),
  ]);

  assert.match(migration, /function public\.staff_analytics_visitors\(p_days integer default 30\)/);
  assert.match(migration, /function public\.staff_analytics_visitor_total\(p_days integer default 30\)/);
  assert.match(migration, /count\(distinct v\.visitor_key\)::bigint/, 'deduplicated in the database');
  assert.match(migration, /public\.has_capability\('article\.publish'\)/, 'the aggregate is capability-gated like its siblings');
  assert.match(migration, /raise exception using errcode = '42501', message = 'analytics_forbidden'/);
  assert.match(migration, /revoke all on function public\.staff_analytics_visitors\(integer\) from public, anon, authenticated/);
  assert.match(migration, /revoke all on function public\.staff_analytics_visitor_total\(integer\) from public, anon, authenticated/);

  assert.match(page, /staff_analytics_visitors/);
  assert.match(page, /staff_analytics_visitor_total/);
  assert.match(page, /unique_visitors/);
  assert.match(page, /Unique visitors/);
  assert.match(page, /never by IP address or account/, 'the panel states the privacy contract');
});
