# Performance baseline — Vercel compute (before optimisation)

Measured 2026-12-12 on production project `epe-lawa` (Vercel Hobby, Fluid compute, region `cdg1`)
and Supabase project `igqmybuiovaxqmrteebd`. All reads were read-only. No synthetic traffic or
writes were sent to production.

## What could not be measured

**Vercel usage numbers (Active CPU, invocations per route, GB-hours) were not available.** The Vercel
connector in this session exposes projects, deployments and build events. It has no usage,
observability or runtime-log endpoints, and the dashboard was not reachable from the sandbox.
**This document therefore has no Vercel CPU figure per route.** The ranking below comes from what
*was* measurable:

- the production route table, from the build log of deployment `dpl_4cahu7otrTz4rWcWomhUuLoU4aBx`;
- database-side evidence of what calls Vercel: `cron.job_run_details`, `net._http_response`, `ai_runs`;
- real traffic volume (`site_visits`);
- local CPU measurements of the hot code paths. Local CPU is **not** Vercel Active CPU; it only
  ranks the code paths against each other.

## Traffic

Unique visitors per day, 29 Nov – 12 Dec: 23, 68, 70, 44, 13, 39, 40, 26, 19, 31, 7, 12, 4, 2.
There are 2 web-push devices. Human traffic is very low, so any steady compute comes from machines
(schedulers, app image requests, crawlers) or from per-view work that is not cached.

## Scheduled work that reaches Vercel

| Source | Frequency | Reaches Vercel? | Measured cost |
|---|---|---|---|
| pg_cron `radio-push` / `member-push` / `live-auto-end` | every minute | **Only when work is due** (pg_net call made only if a send is queued) | 13–19 ms in Postgres per run; `net._http_response` ≈ 4 Vercel calls/hour, all HTTP 202 |
| pg_cron `ai-autopilot` → `/api/ai/tick` | every 15 min | Yes, but the pass exits at once while autopilot is off | Postgres 95 ms. With autopilot **on**, each news check is ~7.5 s wall, 48/day (`ai_runs`: 216 news "skipped" runs in 7 days, avg 7 s, max 10 s) |
| pg_cron `ops-usage`, `self-heal` | hourly / twice per hour | No (database only) | 0.8 s / 1.7 s in Postgres |
| Vercel Cron | — | none configured | — |
| GitHub schedules | db-backup, restore-drill | No (not Vercel) | — |

The news check never calls a model on its skip path. It fetches the RSS feeds of the configured
outlets, reads `ai_news_seen` (72 h, ≤500 rows), checks hashes and logs "No new Epe Division story
in 24 reports from 2 outlets." Most of its 7.5 s is network wait, which Fluid does not bill as Active CPU.
At 13:45 UTC on 12 Dec autopilot was off and the last check was at 12:00 UTC. The check only runs
while the owner has autopilot switched on.

## Ranked suspects (cause → evidence)

| # | Endpoint | Rendering | Why it costs compute | Evidence |
|---|---|---|---|---|
| 1 | `GET /api/media/thumb` | function (sharp resize) | Every avatar, store logo and product tile in the Android app goes through it. When the original was already smaller, the fallback **302 had no Cache-Control**, so the CDN kept nothing and every view re-downloaded, decoded and re-encoded the picture just to redirect. The encode used WebP effort 6. | Local bench (below); `storage_compressed` median 13 KB (small inputs → frequent "not smaller") |
| 2 | `/api/ai/tick` news check | function + `after()` | ~7.5 s wall per check every 30 min while autopilot is on | `ai_runs` (table above) |
| 3 | Proxy (`proxy.ts`) | runs on every matched request, **before** the CDN cache | CDN-cached JSON polls and thumbnails still cost one invocation each | Matcher covered `/api/live/*`, `/api/media/thumb`, `/news/*/cover` |
| 4 | `/` homepage ISR | ISR 60 s | Up to 1,440 background rebuilds/day, each reading ~10 data sources | Build route table; ~30 ms CPU per render locally |
| 5 | Dynamic list pages on in-app navigation | dynamic | RSC navigations bypass the list-page CDN header | `lib/cdn-cache.ts` (deliberate: RSC responses vary by router state) |
| 6 | Tracking POSTs (`/api/analytics/visit`, `/api/news/view`, `/api/business-directory/track`) | function, no-store | One write per session or article view; necessary and uncacheable | Client code: once per session/view |

## Local measurements of the hot paths (before)

Machine: sandbox, 2 vCPU, Node 22.22.3. Data: `docs/performance/data/`.

**Thumbnail encode** (`thumb-before-after.json`): 9 site photos → 47 stored variants × 3 calls (141 cases).
At effort 6: **135.3 ms CPU per call**. Flat logos took 1,325–2,008 ms each. 18/141 cases ended in
the "not smaller" fallback, which before the fix was the uncached redirect.

**Thumbnail route under load** (`thumb-load-before.json`, real handler, R2 stubbed with real photos):

| Concurrency | req/s | p50 ms | p95 ms | CPU ms / request |
|---|---|---|---|---|
| 1 | 5.5 | 45 | 1,852 | 185.6 |
| 10 | 9.9 | 435 | 2,987 | 189.6 |
| 50 | 10.2 | 4,109 | 5,544 | 187.2 |
| 100 | 10.9 | 8,319 | 9,737 | 179.0 |

In a 600-view trace (17 distinct pictures, Zipf popularity) replayed through a CDN model that
honours `s-maxage`, the function ran **134 times (122 of them uncached fallbacks), 6.1 s CPU in total**.

**Pages and polls** (`http-load-before.json`, local `next start` with the Supabase stub): `/` ~30 ms
CPU per render, `/news` ~23 ms, `/radio` ~22 ms, `/api/live/home` ~3 ms, `/api/live/now` ~2 ms.
Locally these pages render on demand. In production `/` and `/radio` are ISR, so these numbers are
per rebuild or per cache miss, not per view.
