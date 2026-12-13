# PR #431 follow-up review (perf commits 3bcf93b, 30e6434, 6860e3c, 2f91309, 1e10353)

PR #431 (T148 + T149 + the five perf commits) was merged to `main` as `70396ea`. The perf
commits carry no migrations and touch no file that T148, T149 or the Expo bump touch: reverting
them applies cleanly and leaves exactly the T149 tree (`522e31e`). The owner chose to keep `main`
as it is and ship the review fixes below as a follow-up instead of splitting the history.

## Thumbnail resizer — `GET /api/media/thumb`

| Check | Result |
| --- | --- |
| R2 key validation / no arbitrary fetch | OK. `publicMediaUrl` only builds `NEXT_PUBLIC_R2_PUBLIC_BASE_URL/<encoded segments>`; rejects absolute URLs, leading `/`, `\`, empty/`.`/`..` segments, control characters; base must be https without credentials, query or hash. |
| Max source size, MIME | OK. 12 MB by header and by body; `image/*` only, SVG/GIF never decoded; decoder accepts JPEG/PNG/WebP/HEIF, single page, 50 MP pixel cap. |
| Cache-Control | Resized 200: 7 d browser / 30 d CDN. Permanent 302 (gone, not resizable, not decodable, not smaller): 1 d / 7 d. Upstream 5xx/timeout: 60 s. Bad request: 400, 1 h. Only change vs. T147 is that the 302s are now cacheable. |
| Missing objects | 7-day cached 302 to the original is low risk: upload keys are random (`…/<random>-name`, staged `randomUUID()`), and the storage job only replaces an object with a recompressed copy of the same picture. |
| Width/quality isolation | Width and quality are part of the query, so each is its own CDN entry. |
| **Fixed: cache-key amplification** | The CDN keys function responses on the raw query string. `&x=1`, duplicates, empty segments, `w=0x140`/`3.2e2`/`+320` (all `Number(...) === 320`) and `%61`-style re-encodings each forced a fresh fetch + resize. `thumbQueryProblem` (lib/thumb-cache.ts) now refuses any shape no real caller sends. Reserved characters such as `/` may still arrive encoded or not, so a platform re-encoding can never break the app. |
| Private media | Only the public bucket is reachable; no auth, cookies or private keys involved. |
| Android | `thumbUrl` unchanged; a test runs every width × saver/always combination through the new check, including spaces, `!~()` and Yoruba diacritics in keys. Admin storage page URLs also pass. |

## Proxy skip list

`api/media/thumb`, `api/live/now`, `api/live/home`, `news/<slug>/cover` export GET only, read
public data with the anon key (RLS applies), and set their own cache headers. Skipping the proxy
means they bypass the maintenance gate: during maintenance they serve the same published content
the Android app already receives (and app thumbnails, which never carried the app header, now keep
loading). Tests with maintenance on: private APIs, writes and pages still get 503; admin and the
app pass; cross-site writes still 403; the skip list cannot match `/admin/...`, `/api/mobile/admin`
or look-alike paths.

## Homepage ISR (300 s backstop)

On-demand `revalidatePath("/")` already ran for news (publish, unpublish, delete, breaking, tags,
bulk publish, autopilot), business review, events, live/ticker, radio and ads. Fixed: tourism
changes (homepage "Out and about" places) and owner edits of a live listing on the website now
refresh `/` too.

Remaining gap: store changes made in the Android app (open, edit, delete, staff store delete or
suspend) go straight to Supabase RPCs with no server hook, so the homepage "Stores" row can lag up
to 5 minutes (was up to 60 s before the perf change). The store page itself reads live data.

**Closed by migration `20270203090000_public_page_refresh.sql`:** table triggers on stores, products,
businesses and business photos now ask the website (single-use code, `POST /api/public/refresh`) to
mark the homepage, store and directory pages stale within seconds of the change committing,
whoever made it. See `docs/00-master-plan.md`.

## Perf instrumentation

`perfLog` writes `{perf,route,op,ms,outcome,cache?,category?,cid?}`; every string goes through a
fixed `[a-z0-9_.:/-]{1,96}` allowlist, categories are constant words, `cid` is Vercel's own request
id. No keys, URLs, query strings, user ids, IPs or tokens. One `JSON.stringify` + `console.info`
per resize or cron pass; `PERF_LOG=off` disables it.
