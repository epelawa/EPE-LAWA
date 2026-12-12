# Performance audit — rendering, caching, polling, APIs, database, jobs, proxy

Companion to `PERFORMANCE_BASELINE.md`. **Fixed** means changed on this branch, **OK** means
audited with no change needed, **Risk** means left as is with the reason given.

## 1. Rendering and caching

Production route table (build log of `dpl_4cahu7otrTz4rWcWomhUuLoU4aBx`):

- **ISR**: `/` (was 1 min, **now 5 min**), `/radio` and `/radio/programmes` 1 min, `/live` 30 s,
  `/events` and the news sitemap 5 min, static pages 1 h.
- **SSG + revalidate**: `news/[slug]` 600 s, `business-directory/[slug]` 900 s, `stores/[slug]` 300 s,
  tourism and who-is-who `[slug]` 3,600 s.
- **Dynamic**: `/news`, author pages, `/business-directory`, `/tourism`, `/who-is-who`,
  `/itan-ilu-mi`, `/stores`, `/search`, `/feed.xml`, member, dashboard, auth, admin, `/api/*`.

On-demand invalidation already exists: admin writes call `refreshPublic(kind)`, which calls
`revalidatePath` for the affected pages, and `"/"` is in the list for news, breaking, business,
events, ads, radio and live.

### Homepage freshness per section

| Section | Source | Updated by | Needs the timer? |
|---|---|---|---|
| Top stories, latest | `published_articles` | publish → `refreshPublic("news")` | No |
| Breaking ticker | breaking rows | publish → refresh; expiry handled in the browser (`HomeBreakingTicker`) | No |
| "Just in" | `/api/live/home` (client poll, 60 s, visible tabs only) | — | No (client) |
| Businesses, sponsors | directory, Ads desk | `refreshPublic("business"/"ads")` | No |
| Stores | stores made in the Android app | no server hook | **Yes** |
| Tourism | `tourism_places` | admin save → refresh | No |
| Events (upcoming window) | `events` filtered by `starts_at ≥ now-12h` | admin save → refresh | Window only |
| Poll | `site_polls` + vote totals | votes return fresh totals to the voter's card | Totals only |

**Fixed**: the timer is now a backstop for the stores, the events window and poll totals, so
5 minutes is enough. Worst-case rebuilds go from 1,440 to 288 a day. `/radio` stays at 60 s because
"on air now" is the reason the page exists.

**Risk (left)**: in-app (RSC) navigations to the dynamic list pages are not CDN-cached. RSC responses
vary by the client's router state, so a shared cache key would be unsafe. Making these pages static
would need their `searchParams` handling reworked, and the task rules forbid rebuilds.

## 2. Client polling

| Component | Interval | Hidden tab | Cleanup | Dedupe | Verdict |
|---|---|---|---|---|---|
| `lib/live-home-feed.ts` | 60 s | paused | yes | one shared timer for all listeners | OK |
| `live-news-bar.tsx` | 60 s tick + 3 min resync | paused | yes | — | OK |
| `notification-live-refresh.tsx` (dashboard, signed-in) | 60 s → `router.refresh()` only on change | paused | yes | `checking` flag | OK |
| `home-live-pill.tsx` | `router.refresh()` only when new items are pending and the user is not typing | paused | yes | — | OK |
| `app/connectivity.tsx` | refresh once after recovery | — | yes | — | OK |
| `push-onboarding.tsx` | 4 s local retry (no network) | — | yes | — | OK |
| `visit-ping.tsx` / `article-view-ping.tsx` | once per session / view | — | — | sessionStorage | OK |
| `site-link.tsx` | `prefetch={false}` | — | — | — | OK |

## 3. API routes

| Route | Class | Cache |
|---|---|---|
| `/api/media/thumb` | public image | **Fixed**: every answer cacheable (below); skips the proxy |
| `/api/live/home` | public JSON poll | `s-maxage=15, stale-while-revalidate=30`; **now skips the proxy** |
| `/api/live/now` | public JSON poll | `s-maxage=10`; **now skips the proxy** |
| `/news/[slug]/cover` | public image | cached; **now skips the proxy** |
| `/api/search` | public JSON | `public, max-age=60, s-maxage=300, stale-while-revalidate=600` |
| `/api/map/popular` | public JSON | 1 h |
| `/api/analytics/visit`, `/api/news/view`, `/api/business-directory/track` | write | no-store (correct: writes) |
| `/api/push/*`, `/api/ai/tick`, `/api/live/sweep` | scheduled jobs | no-store |
| member, dashboard, mobile APIs | private | no-store, never publicly cached |

### `/api/media/thumb` (fixed)

- Success: `public, max-age=604800, s-maxage=2592000, stale-while-revalidate=86400`. The key names
  an immutable object.
- Original already smaller, SVG/GIF, oversized, undecodable, or 404/410: 302 to the original with
  `public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400`. Before the fix this 302
  had **no Cache-Control**.
- Upstream 5xx or exception: 302 with `public, max-age=60, s-maxage=60`, so an R2 hiccup is retried
  within a minute.
- Encoder effort 6 → 4 (`THUMBNAIL_WEBP_EFFORT`). The upload pipeline already used 4. The admin
  storage desk's one-off recompression keeps 6.
- The cache key is the full URL (`key`, `w`, `q`); width and quality stay limited to the allowed sets.
- The Android URL and parameters are unchanged.

## 4. Supabase efficiency

No query change was needed for these fixes. The homepage readers already use explicit column lists
and limits. The scheduled jobs read through RPCs and indexed columns. No index was added, because
none was proven to help: there is no slow-query evidence for these paths.

## 5. Scheduled jobs

- `push_radio_tick` → `/api/push/scheduled`: queues in Postgres and calls Vercel only when a send is
  due. The route claims rows atomically (`push_scheduled_claim`), so repeat calls send nothing extra.
  A failed audience lookup goes back to `pending` for 30 minutes and is then marked failed.
  Bounded, idempotent, with a timeout (`DB_JOB_FETCH_TIMEOUT_MS`). **OK.**
- `/api/ai/tick`: a nonce RPC authorises the call. Passes cannot overlap (a running pass in the last
  6 min blocks a new start), stuck runs are failed after 10 min, the deadline is checked per job, and
  the pass exits at once while autopilot is off. **OK.** The cadence is a product setting owned by
  the AI Scheduler page, so it was not changed.
- `/api/live/sweep`: secret-protected, backoff via `ingest_off_next_at`. Not called in the last 24 h. **OK.**
- **Fixed**: one privacy-safe timing line per push delivery and per AI pass (`lib/perf-log.ts`).

## 6. Proxy

`proxy.ts` builds the CSP nonce header and checks the maintenance gate (10 s cache, 4 s RPC timeout).
Locally it costs only 0.01–0.06 ms CPU per run (`scripts/perf/proxy-bench.ts`). On Vercel, though,
it runs **before** the CDN cache, so every matched request is an invocation even when the CDN
already holds the response.

**Fixed**: the four public, GET-only, CDN-cached image and JSON endpoints above no longer match.
They return no HTML (so no CSP is needed) and need no maintenance gate. Pages, private and write
APIs, feeds, `.ics`, robots and sitemaps still pass through. `tests/perf-proxy-matcher.test.mjs`
checks this with Next's own matcher function.
