# Daily usage and capacity estimate (free plans)

Checked 2026-12-13. **Every figure below is an estimate** built from measured inputs (listed under
"What is measured") and stated assumptions. Neither the Vercel nor the Supabase connector exposes
billing usage, so nothing here is read from a billing dashboard. Check the real numbers in Vercel →
Usage and Supabase → Usage before making a plan decision. Accuracy is roughly ±50 %. Treat the
user counts as orders of magnitude, not promises.

## Plans in use and their monthly allowances

| Service | Plan | Allowance per month | Allowance per day (÷30) |
|---|---|---|---|
| Vercel (`cdg1`) | Hobby | 1,000,000 CDN requests · 1,000,000 function invocations · 4 h Active CPU · 360 GB-h memory · 100 GB Fast Data Transfer · 10 GB Fast Origin Transfer | 33,300 requests · 33,300 invocations · 480 s CPU · 12 GB-h · 3.3 GB · 333 MB |
| Supabase | Free | 500 MB database · 5 GB egress (+5 GB cached) · 50,000 auth MAU · 200 concurrent Realtime connections · 2 M Realtime messages · 1 GB storage | 166 MB egress · 66,000 messages |
| Cloudflare R2 | Free | 10 GB stored · 1 M Class A (writes) · 10 M Class B (reads) · egress free | 33,000 writes · 333,000 reads |

Hobby has no overage billing. A team that goes over a limit can be **paused for 30 days**, so the
Hobby columns below are hard ceilings, not soft ones. Sources: vercel.com/docs/plans/hobby,
supabase.com/docs/guides/platform/billing-on-supabase, developers.cloudflare.com/r2/pricing.

## What is measured

- **Real traffic** (`site_visits`, one row per visitor per day, 2026-11-29 → 12-13): 3 to 70
  unique web visitors a day, **about 30 on average**. 4 accounts, 5 app devices.
- **Database:** 56.2 MB of 500 MB. The largest table is the pg_cron run history at 9.7 MB
  (50,688 rows in 17 days, about 0.57 MB a day, never purged). There are about 5,000 cron runs a
  day, with 0 failures in 24 h. DB connection use is 15 %.
- **Database → website calls** (pg_net): 22–25 a day.
- **Static assets:** a first homepage visit loads 18 JS/CSS files totalling **313 KB gzip**. The
  homepage HTML is about 129 KB gzip with no data loaded, so real pages are larger. Measured on a
  local production build.
- **Link prefetching is off site-wide** (`components/site-link.tsx`), so links don't trigger
  extra page requests.
- **Local CPU per request** (`LOAD_TEST_REPORT.md`): homepage render 30–34 ms, `/api/live/home`
  2.0–2.5 ms, `/api/live/now` 1.5–1.8 ms, thumbnail encode about 43 ms. This is sandbox CPU, not
  Vercel Active CPU, so a ×1.5 safety factor is applied below.
- **CDN caching** (in code): homepage ISR 300 s, news 600 s, `/api/live/home` s-maxage 15
  (+30 s stale), `/api/live/now` s-maxage 10, thumbnails 30 days.

## Assumptions (change these and the table changes)

- **A web visitor** views 3 pages in about 5 minutes. Half are first-time visitors with an empty
  browser cache.
- **CDN requests per visitor:** first page = 1 document + 18 JS/CSS + about 3 fonts/icons + about
  8 thumbnails. Each later page = 1 page request + about 1 JS chunk + about 5 thumbnails. Add
  about 10 API calls. **About 45 requests per visitor on average** (55 first-time, 35 returning).
- **Function invocations per visitor:** the proxy runs on 3 page requests, plus 1 visit ping
  (once per browser session) and about 1 article-view ping, for **5 that grow with traffic**. Add
  about 8 live-status reads (`/api/live/home` and `/api/live/now`). Those 8 are CDN-cached, so
  across all visitors they **cap at about 14,400 a day** however busy the site gets.
- **Fixed daily load, even with no visitors:** about 1,000 invocations and about 45 s of CPU. This
  covers ISR rebuilds, the AI autopilot (every 15 min), database callbacks and thumbnail misses.
- **Data transferred:** about 0.9 MB per web visitor.
- **Supabase egress:** about 3 KB per web visitor (pages read Supabase only when they rebuild),
  plus about 25–75 MB a day of fixed load (ISR rebuilds, live reads, cron). An **app user** is
  assumed to use about 0.5 MB a day. That figure is **not measured** and is the least certain
  number here.
- **Realtime:** each open web tab with a sponsor slot holds 1 connection. Peak concurrent
  connections ≈ daily visitors ÷ 100 (5-minute visits, busiest hour about 3× the average).

## Estimated daily use, by web visitors per day (% of the Hobby/Free daily allowance)

| Resource (daily allowance) | Now (~30) | 100 | 500 | 1,000 | 3,000 | 10,000 | 50,000 |
|---|---|---|---|---|---|---|---|
| **Vercel CDN requests** (33,300) | 2.4 k (7 %) | 5.5 k (17 %) | 23.5 k (71 %) | **46 k (138 %)** | 136 k (408 %) | 451 k | 2.25 M |
| **Vercel function invocations** (33,300) | 1.4 k (4 %) | 2.3 k (7 %) | 7.5 k (23 %) | 14 k (42 %) | **30.4 k (91 %)** | 65 k (196 %) | 265 k |
| **Vercel Active CPU** (480 s) | 47 s (10 %) | 50 s (10 %) | 72 s (15 %) | 98 s (20 %) | 168 s (35 %) | 350 s (73 %) | 1,390 s (290 %) |
| **Vercel Fast Data Transfer** (3.3 GB) | 27 MB (1 %) | 90 MB (3 %) | 450 MB (14 %) | 0.9 GB (27 %) | 2.7 GB (81 %) | 9 GB (270 %) | 45 GB |
| **Vercel Fast Origin Transfer** (333 MB) | ~31 MB (9 %) | ~35 MB (11 %) | ~90 MB (27 %) | ~146 MB (44 %) | ~170 MB (51 %) | ~183 MB (55 %) | ~263 MB (79 %) |
| **Supabase egress, web only** (166 MB) | ~25 MB (15 %) | ~30 MB (18 %) | ~55 MB (33 %) | ~78 MB (47 %) | ~84 MB (51 %) | ~105 MB (63 %) | ~225 MB (135 %) |
| **Supabase Realtime peak connections** (200) | ~1 | ~1 | ~5 | ~10 | ~30 | ~100 (50 %) | ~500 (250 %) |
| **Supabase DB growth per day** (500 MB total) | ~0.6 MB | ~0.6 MB | ~0.8 MB | ~1 MB | ~1.6 MB | ~4 MB | ~18 MB |
| **R2 Class B reads** (333 k) | <1 k | <1 k | ~1 k | ~2 k | ~4 k | ~10 k | ~40 k |

**Bold** marks the first column where a resource reaches or passes its allowance.

## What the free plans can handle

| Limit reached first | Approximate ceiling | What happens there |
|---|---|---|
| Vercel Hobby **CDN requests** (1 M a month) | **~700 web visitors a day**, sustained for a month | The Hobby team can be paused. This is the first real ceiling. |
| Vercel Hobby **function invocations** (1 M a month) | ~3,000 a day | Same pause risk. |
| Vercel Hobby **Fast Data Transfer** (100 GB a month) | ~3,700 a day | Same pause risk. |
| Supabase **egress**, app users (5 GB a month) | ~200–250 daily **app** users with modest web traffic (0.5 MB per app user is assumed, not measured) | Grace period, then Fair Use restrictions. |
| Vercel Hobby **Active CPU** (4 h a month) | ~15,000 a day | Functions stop until the period resets. |
| Supabase **Realtime** connections (200 at once) | ~20,000 web visitors a day | New tabs don't get live updates (pages still load). |
| Supabase **DB size** (500 MB) | ~2 years at today's growth; ~4 months at 10,000 visitors a day | Read-only at 95 % of the 2 GB disk. |

**Short answer:** today's ~30 visitors a day use **under 10 %** of every free allowance. The first
limit is Vercel Hobby **CDN requests at roughly 700 daily web visitors**, sustained over a month.
Short spikes are fine because the limit is monthly.

**Beyond that:** Vercel Pro ($20 a month credit, then usage-based pricing: $0.60 per million
invocations, Active CPU from $0.128 an hour) removes the pause risk. At 10,000 visitors a day the
estimated compute is about **2 M invocations (~$1.20) + 3 h CPU (~$0.40) a month**, inside the
credit. At 50,000 a day it is about **8 M invocations (~$4.80) + 12 h CPU (~$1.50)**, plus CDN.
Supabase Pro ($25) lifts egress to 250 GB and Realtime to 500 connections, which is what app
growth and 50,000 a day would need.

## Cost of the public page refresh (this change)

Each store or listing change sends 1 database → website call: 1 invocation, about 2–5 ms CPU and
under 1 KB. The pages it marks stale (homepage, store and directory pages) rebuild once each on
their next visit, about 30 ms CPU each. Today that is about 0–30 changes a day, under 0.5 % of any
allowance. The worst case, with writes nonstop around the clock, is capped at 1 immediate call per
change and at most 1 per area every 20 seconds, which is at most about 8,600 small calls a day. It
adds no cron job and no cron history rows.

## Worth doing before growth (not done here)

1. **Trim the pg_cron run history** (`cron.job_run_details`, about 0.57 MB a day, never purged).
   Keep about 14 days. This is the largest single source of database growth today.
2. **Watch Vercel → Usage → CDN Requests** monthly. If it trends toward 1 M, move to Pro before a
   Hobby pause.
3. **Measure app data per user** (Supabase → Usage → Egress once app users exist) to replace the
   0.5 MB assumption.
