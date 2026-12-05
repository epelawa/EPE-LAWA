# Live News: how to go live

You can go live from the website (Admin → Live studio) or from the app (Account →
Switch to admin → Live studio). People watch on **epelawa.com/live** and in the app.
The same page also runs the **breaking news line** that scrolls along the top of
every page and the app's home screen.

You only need a phone or a laptop with a camera. No other app or equipment.

## Going live

1. **Prepare.** Give the show a title. You can add a short summary and change how
   long it may run before it stops by itself (90 minutes unless you change it).
   Leave "Keep a recording" ticked if you want people to watch it again later.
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

## After the show

Your phone or laptop keeps its own recording of the show. Press **Upload to
recordings**. If the internet drops, the upload carries on when it comes back.
On the website you can also press **Save to this device**.

Then open **Recordings** and choose **Publish replay**. It then shows under "Watch
again" on the Live page and in the app.

Recordings are kept for 30 days and then deleted. You can delete one sooner. Deleting
a recording also takes down its replay.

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
WebRTC (WHEP). Cloudflare does not record camera shows, which is why the studio
records its own copy. Tables: `live_broadcasts`, `live_broadcast_likes`,
`news_ticker`, `live_recordings` (see `backend/supabase/migrations`).
