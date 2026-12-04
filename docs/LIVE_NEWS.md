# Live News (Cloudflare Stream) — setup and use

Staff go live from **Admin → Live News** (`/admin/live`). Viewers watch on
**epelawa.com/live** and in the Android app (home screen LIVE card → Live
screen). The same page runs the **breaking ticker** that scrolls TV-style at the
top of every website page and on the app's home screen.

## 1. One-time setup (about 5 minutes)

1. **Cloudflare dashboard → Stream.** Turn Stream on for the same account that
   holds the R2 buckets. On the free trial / starter bundle you get a fixed
   number of minutes stored and delivered each month — the design below keeps
   use low.
2. **Find your customer subdomain.** Stream → any video or live input → the
   embed/HLS URL looks like `https://customer-XXXXXXXX.cloudflarestream.com/...`.
   Copy `customer-XXXXXXXX.cloudflarestream.com`.
3. **API token permission.** Cloudflare → My Profile → API Tokens → edit the
   token already used as `CLOUDFLARE_API_TOKEN` and add **Account → Stream →
   Edit**. (Or create a separate token and set `CLOUDFLARE_STREAM_API_TOKEN`.)
4. **Vercel → admin project → Environment Variables** (Production):

   | Name | Value | Required |
   | --- | --- | --- |
   | `CLOUDFLARE_STREAM_CUSTOMER_SUBDOMAIN` | `customer-XXXXXXXX.cloudflarestream.com` | yes |
   | `CLOUDFLARE_STREAM_API_TOKEN` | token with Stream:Edit | only if not reusing `CLOUDFLARE_API_TOKEN` |
   | `CLOUDFLARE_STREAM_ACCOUNT_ID` | account id | only if different from `R2_ACCOUNT_ID` |
   | `CLOUDFLARE_STREAM_LIVE_INPUT_UID` | an existing live input id | optional — pin one input |

   Redeploy the admin. The yellow "not connected" notice on the Live News page
   disappears when the server sees the configuration.

Nothing secret is stored in the database or sent to browsers/phones: the
stream key is fetched from Cloudflare only when a staff member presses
"Show encoder settings".

## 2. Going live

1. **Prepare a broadcast** — title, optional summary, automatic cut-off
   (default 90 minutes), and "keep a recording" (off by default). This
   switches ingest on so your encoder can connect; viewers still see nothing.
2. **Show encoder settings** and paste the RTMPS URL + stream key into OBS,
   Streamlabs, Larix Broadcaster (phone) or vMix. These never change — the same
   live input is reused for every broadcast.
3. Start streaming in the encoder and reload the desk until it shows
   "Encoder connected". (Discard switches ingest off again if you change your mind.)
4. Press **Go live** (optionally tick "Send a push alert"). Viewers see the
   LIVE badge within a second — the change is pushed over Supabase Realtime.
5. **Pause** shows viewers a "We'll be right back" card and unloads their
   players (no minutes delivered). **Resume** brings them back.
6. **End broadcast** switches ingest off at Cloudflare and deletes this
   broadcast's recording unless you chose to keep it (recordings kept from
   earlier broadcasts are never touched). If Cloudflare does not confirm, the
   desk says so; use **Switch off ingest** under Recent broadcasts to retry.

## 3. How it stays inside the free minutes

- **One live input, reused.** Created only the first time it's needed.
- **Ingest disabled when off air.** A forgotten encoder can't keep streaming.
- **Recordings deleted on End** unless kept; a 30-day auto-delete is the
  backstop.
- **Hard cut-off.** Past the max length, viewers' apps and the website treat
  the broadcast as ended even if nobody presses End.
- **Click-to-watch.** Video never autoplays; it loads only when someone taps
  Watch, stops when the app goes to the background and after 2 minutes in a
  hidden browser tab.
- **No polling.** Status, likes and the ticker arrive via the Realtime topic
  `live-news`; the site-wide strip reads an edge-cached `/api/live/now` once per
  page view.

## 4. Breaking ticker

Add a headline (max 200 characters), an optional link on epelawa.com
(e.g. `/news/your-story` — the app opens articles and forum threads natively),
a label (Breaking / Update / Live) and how long it shows. Remove lines one by
one or clear the whole ticker. When it's empty, the strip is hidden.

## 5. Data model

Migrations `20261216090000_live_news.sql` and `20261216091000_live_news_audit.sql`:

- `live_broadcasts` — one row per broadcast; only one can be live/paused at a time.
- `live_broadcast_likes` — one like per phone/account per broadcast (`live_like` RPC).
- `news_ticker` — ticker lines with optional expiry.
- Triggers send Realtime events and write `audit_events` (`live.*`, `ticker.*`),
  visible on Admin → Logs. Writes require the `article.publish` capability.
