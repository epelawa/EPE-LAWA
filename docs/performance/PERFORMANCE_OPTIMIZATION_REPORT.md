# Performance optimisation report — Vercel Active CPU

Branch `arena/b4e7b98a-epe-lawa`, PR #431 (targets `main`; **not merged, not deployed**).
See `PERFORMANCE_BASELINE.md` (before), `PERFORMANCE_AUDIT.md` (findings), `LOAD_TEST_REPORT.md` (numbers).

## Root causes (ranked by evidence)

1. **The thumbnail resizer re-did work the CDN could have kept.** Its "original is already smaller"
   302 had no `Cache-Control`, so every view of a small avatar or logo re-downloaded, decoded and
   re-encoded it. Small stored pictures are common (median compressed object 13 KB), and the Android
   app requests a thumbnail for every avatar, store logo and product tile.
2. **The thumbnail encode was expensive**: WebP effort 6, 135 ms CPU per call locally on site photos,
   1.3–2 s on flat logos.
3. **The proxy ran in front of CDN-cached polls and images**, and on Vercel it runs before the cache,
   so every request started a function.
4. **The homepage rebuilt on a 60 s timer** although every staff change already rebuilds it on demand.
5. The AI news check (~7.5 s wall, mostly network wait, every 30 min) runs only while the owner keeps
   autopilot on. It was left alone because it is a product setting.

## Changes (one commit per phase)

| Commit | Files | Change |
|---|---|---|
| `perf(thumb)` | `app/api/media/thumb/route.ts`, `lib/thumb-cache.ts`, `packages/image-optimizer/src/optimize.ts`, `lib/perf-log.ts`, `scripts/perf/thumb-*.ts`, tests | Every answer is cacheable (success 30 d at the CDN; fallback redirect 7 d; transient errors 60 s). Thumbnails encode at effort 4. Adds a timing line. |
| `perf(proxy)` | `proxy.ts`, `tests/perf-proxy-matcher.test.mjs`, `scripts/perf/proxy-bench.ts` | `/api/media/thumb`, `/api/live/now`, `/api/live/home` and `/news/<slug>/cover` skip the proxy. |
| `perf(home)` | `app/page.tsx`, `tests/sponsor-carousel.test.mjs` | Homepage ISR backstop 60 s → 300 s. |
| `perf(observability)` | `app/api/push/scheduled/route.ts`, `app/api/ai/tick/route.ts`, `.env.example`, tests | One timing line per push delivery and per AI pass. `PERF_LOG=off` silences them. |
| `docs(perf)` | `docs/performance/*` | These reports plus the raw data. |

## Before / after (local measurements, not Vercel billing)

| Measure | Before | After |
|---|---|---|
| Thumbnail encode CPU per call (141 cases) | 135.3 ms | 43.2 ms (−68%; bytes +6.2%) |
| Thumbnail route CPU per CDN miss | ~180–190 ms | ~37–42 ms |
| Thumbnail route throughput, 10 clients | 9.9 req/s | 52.5 req/s |
| 600-view trace through CDN model: function runs | 134 | 17 |
| 600-view trace: CPU | 6.1 s | 0.8 s |
| `/api/live/home` CPU per request | 2.7–3.1 ms | 2.0–2.5 ms |
| Homepage timer rebuilds per day (maximum) | 1,440 | 288 |
| Page render CPU (`/`, `/news`, `/radio`) | unchanged | unchanged |

**Not measured: Vercel Active CPU, invocation counts and GB-hours, before and after.** The connector
has no usage endpoints. Confirm the effect in the Vercel dashboard after deploying (see "What to watch").

## Safety

- No functionality, design, copy or brand changed. No dependency upgrades. No new infrastructure.
- No database change and no migration. No RLS or auth check touched.
- Only public, non-personal responses gained cache headers. Private routes stay no-store.
- The proxy skip list holds four GET-only public routes. All write, private and HTML routes still
  run the CSP and maintenance gate. A test enforces this with Next's own matcher.
- Timing lines carry only fixed words and numbers plus Vercel's request id: never keys, URLs, user
  ids, IPs, tokens or content (tested).
- Android API contracts are unchanged (the thumbnail URL and parameters are the same).

### Rollback

Each phase is its own commit, so `git revert <sha>` undoes one without touching the others.
`PERF_LOG=off` silences the timing lines without a deploy of new code. A bad thumbnail can be purged
in Vercel (Project → Caches → Purge CDN cache). Cached redirects expire within 7 days at most, and
transient errors within 60 s.

## Remaining risks

- RSC navigations to dynamic list pages are not CDN-cached. Making them static means reworking how
  they read `searchParams`; deferred because the task forbids rebuilds.
- The AI news check's frequency is set on the AI Scheduler page. While autopilot is on it costs about
  48 short invocations a day, mostly network wait.
- Crawler traffic was not measurable without Vercel logs.
- Cached fallback redirects mean a replaced original under the **same key** could be served from the
  old redirect for up to 7 days. Uploads use new keys, so this does not happen in normal use.

## What to watch in Vercel after deploying

1. Usage → Fluid Active CPU, total and per function: expect `/api/media/thumb` to fall the most.
2. Usage → Function invocations: expect fewer for the proxy, `/api/live/*` and `/api/media/thumb`.
3. Observability → Edge requests → cache hit ratio for `/api/media/thumb` (target: mostly HIT).
4. Runtime logs: filter `"perf":1`. Watch resize `ms` and `outcome`, and AI-tick `idle` vs `jobs_n`.
5. ISR → homepage revalidations: should be at most about 288 a day, plus publish-triggered rebuilds.
