# Phase 1 — batch 2 implementation and verification

Branch: `arena/f2c16d2e-epe-lawa`; continuing PR [470](https://github.com/epelawa/EPE-LAWA/pull/470).
This is another incremental batch, **not completion of Phase 1 or Phase 2**.
The full approved scope remains in [DELIVERY_TRACKER.md](DELIVERY_TRACKER.md).

## Implemented

### Durable diagnostic delivery and clearing

Audit found that mobile persisted the occurrence timestamp (`at`) but stripped it
from the request. The server therefore knew arrival time only. Physical deletion
could be undone by an offline queue or a retry whose response was lost.

- Mobile now sends the original occurrence time and a random, per-event UUID.
  Existing saved reports receive a UUID before delivery; it is saved for reuse.
  There is no account or installation identifier in the UUID.
- Queue loading is shared, persistence writes are serialized, and concurrent
  flushes cannot send the same batch in parallel. The previous unbounded once-per-
  start suppression set is now a bounded 200-key, five-minute cooldown, so a new
  recurring incident can be reported without restarting. New reports arriving during an
  upload are not removed with the uploaded batch. The existing 20-report queue,
  10-report batch, redaction, development exclusion and bounded request remain.
- Both website error boundaries attach occurrence time and an event UUID when
  the browser supports `crypto.randomUUID()`.
- `/api/errors` validates metadata and uses `app_error_record_v2`. It deliberately
  returns a retriable failure if the migration is missing; it never silently
  falls back to the old, non-durable write path. Body size/rate limits remain.
- Forward-only migration `20270206090000_error_report_delivery.sql` adds private
  delivery receipts and global/per-fingerprint clearing boundaries. Clearing and
  recording share a transaction advisory lock, preventing read/insert interleaving
  with a clear. New occurrences after the boundary can still be recorded.
- Retried event IDs are counted once. Occurrences older than 60 days are ignored;
  future timestamps are bounded to receipt time. Private receipts and boundaries
  expire after 61 days through the existing purge job.
- Client roles cannot write diagnostic records or access the new private tables.
  Clearing still requires audit/admin capability; a null authorization result
  explicitly denies access. Legacy six-argument server callers remain compatible.

**Rollout and limits:** apply the migration before deploying the new route; deploy
updated clients afterward. No production migration was applied here. Old installed
binaries omit occurrence metadata, so the server cannot distinguish their delayed
old reports from new occurrences. Historical clears before this migration have no
boundary to reconstruct. Incorrect device clocks can also misclassify an occurrence;
client timestamps are not trusted security evidence. Persistence is best effort
under device storage failure. Do not promise universal historical clearing until
client rollout and these limits are addressed. The new protocol fixes timestamped
delivery/retry resurrection; it cannot retroactively add metadata to old requests.

### Chat setup recovery without encryption changes

The screen previously wrapped `ensureDevice()` in a 30-second promise deadline.
That deadline did not cancel the underlying setup. If it finished later, the screen
had already discarded its result and stayed failed until another explicit attempt.
A first setup creates a batch of prekeys and performs storage/network operations;
that can legitimately outlast the screen's wait on a slower device.

- A small tested pending-task utility reports the UI deadline but still delivers
  eventual success/error to a live observer. Leaving the screen or changing its
  identity detaches the observer and clears its timer.
- Chat-screen setup requests are coalesced per user while pending. Retry/reopen
  attaches to the existing task instead of adding duplicate screen registrations.
  Failure removes the shared task so a subsequent attempt can retry.
- The 30-second deadline, explicit Retry, pending-device approval and message-load
  watchdog remain. Success after the deadline clears the device error on-screen.
- No cryptographic algorithm, prekey count, key material, identity verification,
  approval policy, session ordering, vault format, or encryption fallback changed.

**Limit:** this repairs a demonstrable UI recovery failure, not a proven cause of
the historical Android 1.7.0 report. Other callers retain their existing deadlines;
no underlying storage/network operation is falsely described as cancelled. Native
slow-device/offline/reconnect/background testing is still required. A truly stuck
shared task is not force-restarted in parallel with key/session mutations.

### Member deletion uses a dialog, not email typing

- Web owner controls use the existing branded `ConfirmSubmit` dialog, naming the
  target and warning that account deletion is permanent. Only confirmed form
  submissions call the existing RPC.
- Mobile owner controls use the existing destructive `confirmDialog`, name the
  target, and guard repeated taps through a ref as well as busy state.
- The selected email is still supplied internally to `admin_member_delete` for
  target consistency. Owner authorization, password-change gate, self/primary-owner
  protection, record reassignment/anonymization and durable audit are unchanged.
- Errors no longer refer to an email the owner supposedly typed. The unrelated
  AI assistant's existing destructive-action safeguards have not been relaxed.

No actual member account was deleted outside isolated database fixtures.

### Bottom-navigation highlight continuity

Audit found that the highlight's position was a newly selected sum of tab widths
and its width switched directly to the newly selected tab's `Animated.Value`.
That changes the displayed frame immediately before the width animation starts,
so it is not a continuous slide.

The highlight now keeps its own stable animated left/width values. They animate
with the tab widths in the same 250 ms transition. Interrupted transitions stop
before the next one starts; cancelled reduced-motion callbacks cannot apply an
old selection. Reduced motion still fades instead of sliding, and initial layout/
item-set changes reset safely. Brand colors, labels, hit targets and navigation
order are unchanged. Real-device visual/frame-rate verification is outstanding;
source/behavior contracts are not a substitute for it.

## Executed checks

- Workspace typecheck: **6/6 tasks passed**, including mobile/admin/main.
- Main/admin production builds: **2/2 passed**. No native/store/EAS build.
- Final full test run: **Node 1,127 passed, 1 skipped, 0 failed (1,128 total)**;
  **Vitest 83 files / 403 tests passed**.
- The real migration chain ran against embedded PostgreSQL/PGlite: schema suite
  **69 passed, 1 skipped**. New behavior tests cover deduplication, single/global
  boundaries, never-before-uploaded old reports, new occurrences, expiry, clock
  bounding and denied access. Existing migration shims remain documented in the
  schema suite; this is not a live Supabase concurrency/cron test.
- Actual mobile reporter executed with native I/O replaced at the boundary:
  original time/UUID survives retries; partial acknowledgments retain only retries;
  reports arriving during upload survive. Pending-task timers and identity
  separation are exercised. A jsdom dialog test covers open/cancel/confirm, and
  server-action tests cover unconfirmed/refused/success paths.
- Credential-guard Python tests: **8 passed**.
- Tracked credential scanner: zero finding locations when checked; not a claim
  that the prior exposed provider key has been rotated or history purged.
- `git diff --check` passed. Build-generated `next-env.d.ts` changes are excluded.

Initial new test harness issues (missing jsdom dialog methods and an unresolved
Next cache mock) were corrected; the final full run above is green. An earlier
full run exceeded the command tool's foreground timeout but continued to finish;
its result is superseded by the clean final run with sufficient timeout.

At the preceding batch-1 commit `f85eee6`, GitHub reported CI verify, CodeQL,
mobile quality, browser smoke and production audit passed; Supabase Preview and
CodeRabbit were skipped, and Vercel was pending. Those statuses do **not** certify
this new commit. New pushed-commit checks must be reviewed separately.

## Next audit findings retained for remaining Phase 1 work

- Weather: the home card uses a fixed Epe-town point and a 15-minute cache; the
  full page uses selected town/permission-based rounded location and a 30-minute
  cache. Several absent provider fields currently become zero, and `fetchedAt`
  means download time, not provider observation time. Preserve missing values as
  unavailable, expose observation/age/location honestly, and validate response
  alignment. Live Open-Meteo measurements/coordinate provenance have not been
  externally verified in this restricted network environment.
- Storage: existing unused-file checks deliberately keep files younger than a day
  and exclude backups. `storage-jobs.ts`, `storage-plan.ts`, the admin Storage page
  and mobile `admin/storage.tsx` need the separate owner-only all-content versus
  all-backup workflows, upload/backup race handling and isolated destructive tests.
  No R2 production listing or deletion was performed.
- Remaining security/provider access, Redis/failover/Fluid baseline, breached
  passwords, offline/storage/sync, Ably language handling, SEO and rendered audits
  remain open in the tracker. Phase 2 has not been silently started or marked done.

## Release restrictions

No automatic merge, provider rotation/history rewrite, production diagnostic
clear/deletion, production migration, R2 deletion, native build or store release
was performed. Review and approved rollout/device verification are still needed.
