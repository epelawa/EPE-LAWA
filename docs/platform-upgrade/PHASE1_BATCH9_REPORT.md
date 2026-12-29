# Phase 1 batch 9 — live-only video and direct map tools

Implemented on `arena/01710698-epe-lawa`, continuing draft PR #472 after batch 8
(`96ca3f7`). This is repository delivery, not a production deployment or an app
release. The owner's latest requests supersede the former recording/replay and
starter-question UI requirements.

## Live is live-only

- Removed the recording switch on the website and native prepare forms.
- Server creation ignores stale/forged recording opt-ins. Both studios normalize
  even an existing `record:true` broadcast to recording disabled. The native
  WebView also refuses the old recording-on command.
- New/reused Cloudflare camera inputs request recording mode `off`; live WHEP
  playback remains the camera path. The code was changed, not a live input setting.
- Removed recording upload/library UI and replay/past-show publishing. Compatibility
  upload/publish actions return a disabled result rather than creating media.
- Removed Watch Again and Past Shows from Live, the native home quick link,
  Account, and the native admin dashboard. Old native recording bookmarks redirect
  to Live (admin redirects retain AdminGate and route error boundaries).
- Compatibility replay components return null; replay/download data functions
  return no media and do not query the old library. Removed startup hydration of
  the retired recorded-show player/downloads feature.

### Existing recordings — explicitly not a completed production purge

Migration `20270206092000_live_only_no_recordings.sql` sets recording defaults and
existing broadcast flags off, unpublishes all old replay/audio rows, clears public
playback URLs, removes the public-read policy, and adds a restrictive staff-only
read boundary. An isolated PGlite test verifies existing-media withdrawal and
anonymous/member denial while preserving private cleanup identifiers.

**This migration has not been applied to production. No provider video or device
file was deleted.** Previously downloaded files and previously copied provider
URLs cannot be recalled by hiding a button. Permanent removal needs a separately
approved, inventoried provider purge, reconciled to the retained `video_uid`s,
plus a decision about installed-app downloads. Do not delete the database inventory
before verifying provider deletion. Broader historical migration-ledger
reconciliation remains a prerequisite, not permission to replay migrations.

## Fullscreen, portrait/landscape and rotation

- Website staff monitor and viewer use the same `LiveVideoFrame` component.
- Explicit Portrait fullscreen, Landscape fullscreen, Rotate (90° steps) and Exit
  fullscreen controls. Size changes retain the same video/player instance; they
  do not intentionally restart capture or playback.
- Screen orientation locking is attempted only following a fullscreen user action;
  unsupported/denied locks produce honest manual-rotation guidance. Video layout
  and in-view rotation still work. Orientation locks are released on exit/unmount.
- iPhone native-video fullscreen fallback is supported where available; it uses
  the device's native rotation controls rather than pretending to lock orientation.
- Native camera-viewer and staff-studio inline pages share equivalent controls,
  permit WebView fullscreen, and rotate the existing video without changing tracks.
- Camera/microphone authorization, pause/stop logic, server capability checks,
  credentials boundaries and opt-in visitor playback remain intact.

Browser controls were tested with local synthetic data, not an actual Cloudflare
show. Native inline controls and script syntax were tested in jsdom; Android JS
export passed. Real phones, hardware orientation and an actual live-broadcast
session remain release verification requirements. No universal orientation-lock
support, latency guarantee or native-device pass is claimed.

## Map — clean start and direct interaction

- Removed web/native starter-question lists and the long “cool things” list. No
  default conversation messages or recent-question cards are inserted on arrival.
  Real history remains available only on explicit history access; useful nearby
  categories are behind an explicit tool instead of filling the welcome screen.
- Click/tap the web map to select a point, or select a real answer pin. A dropped
  point is labelled as selected/unverified, not an invented street address.
- Coordinate form provides keyboard-accessible point selection without an AI
  request or an automatic location permission request.
- Explicit Route here chooses the destination. An explicit destination wins over
  the first AI-listed place, and stays the arrival point even without GPS when
  another answer pin provides the starting point. Selecting a point alone does
  not make it a new route destination.
- Browser-local saved places: name, save, recall, remove (maximum 20), validated
  coordinates/bounded storage parsing, duplicate detection, and honest full/storage
  failure states. Saved places are not uploaded to an account.
- Copy coordinate map links or open the selected location in Google Maps. Sharing
  includes the selected coordinates only, not a conversation or current position.
- Map fullscreen, route clearing and fullscreen pin actions; existing GPS, map
  layers, follow mode, road-route fallback and assistant remain available.
- Driving routes are estimates, not live traffic or guaranteed access. No fabricated
  POIs/fares/reviews, paid map keys, new third-party credentials, offline map-tile
  guarantee or new road/transport data were introduced.

An existing 320px browser regression caught tools crowding the conversation.
Tools were moved behind the header's Map tools control; the unchanged
latest-answer/composer test then passed. Storage remains browser-local and is
not an encrypted store or a durable cross-device backup.

## Security dependency maintenance

The dependency audit initially found two high-severity advisories in Expo CLI's
`node-forge@1.4.4`. A scoped `@expo/cli>node-forge:1.5.0` override updates the
established dependency and its resolved certificate-helper dependency. The
lockfile change is bounded; no custom cryptography/certificate logic, vulnerability
research, bypass or suppression was introduced. Frozen install and Android export
were repeated; the final audit reported no known vulnerabilities.

## Completed checks

| Check | Result |
|---|---|
| Focused new Vitest contracts | 35 pass: video frame 8, map tools 5, map helpers 19, native inline display 3 |
| Isolated migration + live-only source boundaries | 2 pass |
| Full `pnpm test` after final web builds/tooling update | Node 1,143 pass / 1 skip / 0 fail; Vitest 98 files / 557 pass |
| `pnpm typecheck` | 6/6 pass |
| `pnpm build` | 2/2 pass; final repeat reused one unchanged cached build |
| Android offline JS/Hermes export after dependency update | Pass, 9.6 MB Hermes bundle; not APK/AAB/native compilation |
| Public map direct-tool browser checks | 5 pass at 320/375/768/1024/1440px, including desktop map fullscreen |
| Existing 320px composer browser regression | Pass after moving tools behind explicit header control |
| Viewer Live browser fullscreen/rotation | Pass; five-width overflow sweep, local fixture, provider network blocked |
| Staff Live browser fullscreen/rotation | Pass with production-build HTTPS fixture; five-width overflow sweep, no camera acquisition |
| Credential-guard Python suite | 8 pass |
| Tracked credential scanner | Zero finding locations (not proof of secret absence) |
| Final dependency audit | No known vulnerabilities reported |

Browser entries above were targeted runs, not a complete local browser suite.
No live playback, native binary, store upload, production write, provider purge,
manual deployment or merge was performed. Cache/export/log artifacts stay ignored
under `.cache/live-map/`; generated `next-env.d.ts` is restored before delivery.

PR #472's earlier batch-8 head had passing CI, Browser, Mobile and Production-audit
checks (runs `52142514889`, `52142514894`, `52142514950`, `52142514912`). Those results
are not substitutes for checks on the new head. Phase 1's incident, safe-queue,
rollout, native-device and failover gates, and the broader Phase 2 scope, remain
incomplete.
