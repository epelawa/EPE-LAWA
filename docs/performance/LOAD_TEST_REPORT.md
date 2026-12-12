# Load test report (local only)

All tests ran in the sandbox (2 vCPU, Node 22.22.3) against a **local** production build
(`next build --webpack` + `next start`), with the repo's Supabase stub
(`frontend/tests/browser-smoke/supabase-stub.mjs`). Nothing was sent to production or to external
services. **Local CPU is not Vercel Active CPU.** Compare these numbers only with each other.
Raw data is in `docs/performance/data/`.

## Thumbnail route (`scripts/perf/thumb-load.ts`)

The real `GET` handler runs in-process. R2 is stubbed with 17 stored pictures built from the site's
own photos (covers, compressed copies, 512/256 avatars, logos). Every request in Part A is a CDN miss,
which is the worst case.

| Concurrency | Before req/s | After req/s | Before p50 / p95 ms | After p50 / p95 ms | Before CPU/req | After CPU/req |
|---|---|---|---|---|---|---|
| 1 | 5.5 | 26.5 | 45 / 1,852 | 19 / 107 | 185.6 ms | 40.4 ms |
| 10 | 9.9 | 52.5 | 435 / 2,987 | 159 / 308 | 189.6 ms | 37.3 ms |
| 50 | 10.2 | 50.1 | 4,109 / 5,544 | 877 / 1,139 | 187.2 ms | 39.4 ms |
| 100 | 10.9 | 47.3 | 8,319 / 9,737 | 1,962 / 2,217 | 179.0 ms | 41.8 ms |

There were no errors at any level. Part B replays 600 views of the 17 pictures (Zipf popularity, one
view every 6 virtual seconds) through a CDN model that honours each response's `s-maxage`:

| | Function runs | of which fallback redirects | CPU total |
|---|---|---|---|
| Before | 134 | 122 | 6,103 ms |
| After | 17 | 5 | 786 ms |

Encoder-only bench (`scripts/perf/thumb-bench.ts`, 141 cases): effort 6 **135.3 ms** → effort 4
**43.2 ms** CPU per call (−68%), output bytes +6.2%. Photos alone: −33% CPU, +6% bytes.

## Pages and polls (`scripts/perf/http-load.mjs`)

200 requests per level (at least 1 per client). Server CPU is read from `/proc` for the `next start`
process tree.

| Path | c | Before req/s | After req/s | Before p95 ms | After p95 ms | Before CPU/req | After CPU/req |
|---|---|---|---|---|---|---|---|
| `/` | 1 | 32.7 | 31.4 | 48 | 44 | 33.6 | 33.6 |
| `/` | 10 | 44.7 | 44.3 | 275 | 277 | 30.6 | 31.7 |
| `/` | 50 | 44.4 | 43.7 | 2,292 | 2,235 | 30.1 | 30.7 |
| `/` | 100 | 46.8 | 43.0 | 4,224 | 4,591 | 28.8 | 31.4 |
| `/news` | 1 / 10 / 50 / 100 | 44 / 61 / 60 / 59 | 41 / 60 / 57 / 53 | 31 / 209 / 1,804 / 3,395 | 33 / 209 / 1,762 / 3,716 | 23.4–23.7 | 23.1–26.7 |
| `/radio` | 1 / 10 / 50 / 100 | 47 / 63 / 56 / 61 | 45 / 62 / 57 / 54 | 27 / 210 / 1,854 / 2,771 | 30 / 213 / 1,647 / 3,631 | 21.6–23.8 | 22.3–25.3 |
| `/api/live/home` | 1 / 10 / 50 / 100 | 343 / 420 / 417 / 413 | 429 / 521 / 516 / 562 | 4 / 44 / 193 / 462 | 4 / 34 / 150 / 270 | 2.7–3.1 | 2.0–2.5 |
| `/api/live/now` | 1 / 10 / 50 / 100 | 426 / 515 / 492 / 528 | 521 / 664 / 654 / 704 | 4 / 34 / 120 / 338 | 2 / 27 / 88 / 144 | 2.1–2.3 | 1.5–1.8 |

There were 0 errors and 0 non-200 responses in either run.

### Reading the results

- **Page rendering CPU is unchanged** (differences are within run-to-run noise). This is expected: no
  fix changes how pages render. In production the homepage gain is in the number of rebuilds (at most
  288/day instead of 1,440), not in CPU per render. Locally every request renders on demand, so this
  test cannot show that gain.
- **The polls got ~20–30% cheaper per request** and faster at high concurrency because they skip the
  proxy. On Vercel the larger gain is that a CDN hit on these routes no longer starts a function at all.
- Page latency at 50–100 concurrent clients is queueing on a 2-vCPU box (~45–60 req/s saturation).
  It is not a production capacity figure: production serves ISR/SSG pages from the CDN.
- This test does **not** show readiness for any particular production traffic level. It shows the
  changed code paths are cheaper and error-free under local concurrency.
