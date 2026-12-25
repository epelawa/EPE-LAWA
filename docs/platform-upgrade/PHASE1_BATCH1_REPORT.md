# Phase 1 — batch 1 implementation and verification

Scope: initial repairs on `arena/f2c16d2e-epe-lawa`, based on main `07602b84`.
This is not completion of Phase 1. The approved two-phase scope is retained in
[DELIVERY_TRACKER.md](DELIVERY_TRACKER.md).

## What changed

### Radio removal

Removed Eagle FM's website constant, playback option, station typing, error/fallback
link and homepage/get-the-app/radio metadata mentions. Removed its mobile station,
bitrate entry, home copy and low-data relay service. Radio Lagos and Guts remain.
Mobile restoration already checks saved IDs against the catalogue, so an obsolete
saved selection is ignored and a fresh launch retains Radio Lagos. Both selectors
reject unknown IDs. Web store behavior is tested with an actual fake audio element.

Historical audit snapshots are annotated rather than rewritten to pretend the
station never existed. Historical Git commits/old app binaries naturally remain.
No production database data or remotely running relay was modified. No matching
station reference was found in backend source during the source search; live
settings/content were not queried in this batch.

### Version label

The member Account footer now says `EPE LAWA · Version <installed version>` without
an Android-only label or build suffix. Internal build IDs, update detection and the
technical admin app-update page remain unchanged. Existing long-press signing
fingerprint diagnostics remain available on Android.

### Weekly database backups

The automatic database backup workflow now schedules Sunday 01:00 UTC / 02:00 Lagos
instead of daily. Manual backup and pre-restore safety snapshot paths are retained.
The Sunday 02:30 UTC restore drill remains unchanged. Owner documentation and
website/native admin wording describe weekly/on-demand copies. Existing retention
is unchanged (do not confuse database backups with member chat-backup preferences).

This change takes effect when merged to the default branch; it does not alter the
currently active schedule from an unmerged branch. Weekly scheduled recovery copies
can be approximately seven days old, and Actions scheduling itself is not an exact
availability guarantee.

### Screenshot source audit and repair

Observed causes in the old source:

1. `captureScreen` output was assigned the current window dimensions, which need
   not equal captured pixels (system UI, density, orientation).
2. Phone screenshots were capped at a 2.05 height/width ratio; other templates
   forced 4:5 or 16:9 crops using `resizeMode="cover"`.
3. The image occupied only 72% of a narrow preview and sat in a non-scrolling stage.
4. The capture temp filename was passed straight to save/share.

Implementation:

- Decode source dimensions through `Image.getSize`; validate before preview.
- Preserve the complete source ratio for every look. Existing template styles
  select colors/bezel, not a destructive crop. Full preview images use `contain`.
- Use more of the available width and a vertically scrolling stage for tall
  content instead of clipping it to the remaining editor height.
- Explicit proportional 1080px-wide export based on measured frame bounds; refuse
  unexpectedly excessive allocation rather than force a malformed capture.
- Await loaded screenshot/logo and guard export synchronously against repeated
  taps. Existing saved/share errors remain dismissible/retryable.
- Copy the export to `EpeLawa_YYYY-MM-DD_HH-mm-ss-SSS.png` before save/share.
  Local save time and monotonic per-session milliseconds avoid rapid collisions.
- Release view-shot source/export temporaries. Successful share copies remain in
  disposable app cache so Android receiving apps can read after the chooser
  returns; saved/failed-export copies are cleaned up.

Limits: no real device capture/export was executed. The mathematical aspect ratio
and source wiring are tested; visual output, offscreen native capture, actual
Android file-manager names, iOS library behavior and share-provider lifetimes still
need device verification. Photo libraries/receiving apps may rename assets. This
work does not guarantee the system screenshot callback captures a past animation
frame exactly; it retains the existing fresh-screen-capture behavior.

### Website chunk-error recovery

The reported error names a missing/failed JavaScript asset. The exact historical
cause is not proven: stale deployment assets, caching, interrupted network and
other causes still need production evidence. Both page/root error boundaries now
recognize common Webpack/browser dynamic-import failures and offer **Reload page**
with a connection/unsaved-work warning. The click fetches a fresh document rather
than merely resetting a boundary that can continue requesting a failed chunk.

No automatic reload, session/cache deletion, hidden network retry or error
suppression was introduced. Ordinary data/runtime errors still call reset(). This
is recovery improvement, not independent-CDN availability or a guarantee that the
asset succeeds when the origin is unreachable.

## Executed checks

- Frozen-lockfile dependency installation: passed; manifests/lockfile unchanged.
- Typecheck: **6/6 tasks successful**, including native TypeScript.
- Main/admin web builds: **2/2 tasks successful**. No Expo/EAS/native build.
- Full `pnpm test` after web builds: Node **1,123 total; 1,122 passed; 1 skipped;
  0 failed**. Vitest **80 files, 392 passed**.
- Focused radio/phase1/page-recovery Node tests: **30 passed** (included in total).
- Focused radio store Vitest: **10 passed** (included in total).
- Python credential guard tests: **8 passed**; current tracked-file guard clean.
- Dependency audit: **No known vulnerabilities found** at execution time.
- An initial full suite run caught an old assertion requiring `reset()` directly;
  updated it to verify the explicit classifier/retry path plus unsaved-work warning,
  then the entire suite passed. The earlier targeted radio run similarly caught
  the old Eagle metadata assertion; it now checks retained station metadata.
- Build-generated `next-env.d.ts` path churn was restored, not committed.

Logs are under ignored `.cache/phase1/`. No browser/device/production failure drill
or complete cross-platform visual audit is claimed. Remote PR checks must still
be reviewed independently before merging.

## Rollout and external blockers

- Website changes reach production only after review/merge/deployment.
- Weekly Actions schedule changes on main; existing automatic/safety backup access
  is preserved. No backup was deleted or production restore attempted.
- If the low-data relay is deployed, its operator must stop/remove the old Eagle
  service using its existing deployment configuration and deploy the revised
  two-station configuration. Changing Compose source does not stop an existing
  container automatically. Inspect orphaned service scope before any cleanup.
- Mobile changes require a future explicitly approved build/install. Old installed
  apps are not modified remotely by this PR. No store build is authorized here.
- GitHub repository privacy/Google Cloud credential remediation still require the
  access and provider actions recorded in SECURITY_INCIDENT.md; not resolved here.
- No destructive R2/user action, production migration, external provisioning,
  automatic merge or claim of outage independence.
