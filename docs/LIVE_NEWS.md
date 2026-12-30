# Live News: how to go live

You can go live from the website (Admin → Live studio) or from the app (Account →
Switch to admin → Live studio). People watch on **epelawa.com/live** and in the app.
The same page also runs the **breaking news line** that scrolls along the top of
every page and the app's home screen.

You only need a phone or a laptop with a camera. No other app or equipment.

## Going live

1. **Prepare.** Give the show a title. You can add a short summary and change how
   long it may run before it stops by itself (90 minutes unless you change it).
2. **Start camera.** Your phone or laptop asks for the camera and microphone.
   The back camera is used unless you switch it (on the website). In the app it is
   always the back camera. You see your picture, but nobody else does yet.
3. **Go live.** Viewers see you within a second or two. Tick "Send an alert" to tell
   everyone with alerts turned on.
4. **Pause** shows viewers "We'll be right back" with a dark screen and no sound.
   **Resume** carries on.
5. **End** stops the show.

**Keep the page or the app open while you are live.** If you switch to another app
or lock the phone, the camera stops. If the internet drops, it reconnects by itself.

## Display controls

The website viewer and staff monitor offer **Portrait fullscreen**, **Landscape
fullscreen**, **Rotate** (90° at a time) and **Exit fullscreen**. Changing the view
keeps the running video attached. Browsers that cannot lock screen orientation
ask you to rotate the device manually. iPhone's native player may own fullscreen
and orientation instead. The native camera-viewer and studio pages have equivalent
controls; real-device compatibility still requires release testing.

## Live-only — no recordings or past shows

The current implementation removes the recording switch, recorded-media library,
upload/replay publishing and Past Shows buttons. New broadcasts do not opt into
recording, including requests from stale clients. Past-show bookmarks return to
Live; they no longer load a recorded-media player.

**Deployment/purge gate:** these are repository changes, not proof they are live.
Migration `20270206092000_live_only_no_recordings.sql` withdraws existing public
recordings and blocks public database reads, but has not been applied in this
session. Provider-hosted media and existing phone downloads have **not** been
physically deleted. Inventory/approve the provider purge and verify it against
private recording identifiers before removing that inventory. Do not blindly
replay historical migrations. See `platform-upgrade/PHASE1_BATCH9_REPORT.md`.

## Things to know

- Nothing plays until a viewer taps Watch, so nobody spends data by accident.
- The number of viewers is not shown.
- If a show runs past its time limit, it ends by itself, even if nobody pressed End and
  the phone or laptop was left on. The website checks every minute and switches the
  camera link off.

## Breaking news line

Write a headline (up to 200 characters). You can add a link to a page on
epelawa.com, choose a label (Breaking, Update or Live) and say how long it stays up.
Remove lines one at a time or clear them all. When it is empty, the line is hidden.

---

## For whoever sets up the website

Live video uses Cloudflare Stream. In Vercel (admin and main projects, Production) set:

| Name | Value |
| --- | --- |
| `CLOUDFLARE_STREAM_CUSTOMER_SUBDOMAIN` | `customer-XXXXXXXX.cloudflarestream.com` |
| `CLOUDFLARE_STREAM_API_TOKEN` | a token with Stream: Edit (only if `CLOUDFLARE_API_TOKEN` lacks it) |
| `CLOUDFLARE_STREAM_ACCOUNT_ID` | only if different from `R2_ACCOUNT_ID` |

Then redeploy. The camera sends video with WebRTC (WHIP); viewers play it with
WebRTC (WHEP). The live-only studio does not record its own copy; input recording is
configured off when a future authorized broadcast prepares/reuses an input. Tables: `live_broadcasts`, `live_broadcast_likes`,
`news_ticker`, `live_recordings` (see `backend/supabase/migrations`).

### Viewing minutes and automatic playback (repository update, batch 10)

Cloudflare charges aggregate video **delivered to viewers**, not just time spent
broadcasting. For example, ten viewers watching 100 minutes use 1,000 delivered
minutes. Staff Viewer view is another viewer; mute does not stop delivery.

Home in the updated app is discovery-only: open Live and then tap Watch. Website
hidden tabs release the player immediately; app background/blur and broadcast
pause/end release playback. Use **Stop video** to release an embedded player,
not just its internal Pause control (it may buffer). WHEP pause releases its
connection and requires explicit Resume. Old installed versions need an update.

See [the batch 10 report](platform-upgrade/PHASE1_BATCH10_REPORT.md) for evidence,
invoice-analysis limits and rollout gates. No Cloudflare input setting, old media
purge or production deployment was performed by this repository update.
