# Data usage and Data Saver (EPE LAWA app)

Goal: let people in Epe follow the news, Live News and radio on small data bundles,
and **only ever show savings this phone has actually measured**.

## Measuring (Account › Data usage)

- **Android:** real bytes from the OS per-app counters (`TrafficStats` for EPE LAWA's UID —
  `frontend/apps/mobile/modules/epe-traffic`). The app samples them every 30 seconds while the app is
  open or playing/downloading (no timer when idle), then books each delta to the activity running at the time:
  live video › radio › past-show download › news reading › background. Mobile data vs Wi-Fi comes from NetInfo.
- **Downloads:** exact file bytes from the downloader.
- **iOS / Expo Go:** no per-app counters, so usage is an **estimate** from stream bitrates and file sizes;
  it is labelled "estimate" and never used to compute savings.
- Stored only on the phone (`epelawa-data-usage.v1.json`): 62 days of daily totals and 13 months of monthly totals. **Reset** clears them.

## Savings rule

A saving for an activity is shown only when **this phone** has measured that activity with Data Saver
**off** and **on** for at least 10 minutes (reading) or 5 minutes (radio, live).
The figure is `1 − (MB per hour with Saver) / (MB per hour without)`. Until then the screen says "not measured yet".
Code: `src/features/data/usage-core.ts` (`measuredSaving`, `MIN_RATE_SECONDS`), unit-tested in `frontend/tests/mobile-data.test.mjs`.

## When Data Saver is on

- When the person turns it on (Account › Data usage, or Account › Data saver).
- **By itself on mobile data** (and on hotspots Android marks as metered), unless the person
  turns off "Turn on by itself on mobile data". This is on for everyone at first.
  Code: `effective()` in `src/features/data/saver.ts`; the network type comes from NetInfo.

## What Data Saver changes

| Area | Normal | Data Saver | Trade-off |
|---|---|---|---|
| Pictures | Original upload | `/api/media/thumb` WebP q45 at 320/480/720 px (CDN-cached 30 days; original on any error) | Softer fine detail when zoomed |
| Live video | Adaptive (up to HD) | Lowest rendition only (trimmed HLS playlist) | Lower sharpness |
| Live on Home | Autoplays muted while live | Autoplays muted at the lowest rendition | — |
| Other video | — | Never autoplays | One extra tap |
| Radio | Station stream (128–192 kbit/s MP3) | Our relay, 32 kbit/s mono HE-AAC (`infra/radio-relay`), when configured | Mono, AM-radio-like treble |
| Caching | 2 min freshness, refresh on focus/reconnect | 15 min freshness, no refresh on focus/reconnect | News appears a few minutes later |
| Background | Trending and breaking news refresh every 5 min | No timed refresh | Pull to refresh instead |
| Failed requests | Tried up to 3 more times | Tried once more | Pull to refresh after a bad signal |

## Measured so far

`node_modules/.bin/tsx frontend/apps/main/scripts/measure-data-saver.ts` downloads 15 real EPE LAWA
photos and the resized versions the app would load:

| Width | Before (as stored) | After | Saving |
|---|---|---|---|
| 320 px | 4,651 KB | 109 KB | 97.7% |
| 480 px | 4,651 KB | 218 KB | 95.3% |
| 720 px | 4,651 KB | 443 KB | 90.5% |

Against the raw originals before the upload pipeline (8,162 KB) the savings are 98.7% / 97.3% / 94.4%.

**Not yet measured** (needs a phone and the live services): reading per hour, live video, radio.
Radio 192 → 32 kbit/s is an 83% lower bitrate *by specification*; it is not shown in the app as a saving
until the phone measures it.
