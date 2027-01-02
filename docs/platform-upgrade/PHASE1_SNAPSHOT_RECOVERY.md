# Phase 1 — public offline snapshots and scoped recovery

> **Status update after PR #474/#475:** both PRs are merged; new work continues from
> `main` through a new task branch/PR. The original branch/test/awaiting-check
> statements below describe delivery-time evidence. Final PR head `37adec5` passed
> its executable CI/security/mobile/audit and public 102/staff 6 browser checks.
> Main CI/mobile/browser passed on `b897e50`, but production audit
> [53220171203](https://github.com/epelawa/EPE-LAWA/actions/runs/53220171203) failed;
> its retrieved log shows cached Next.js chunk 404s, so deployment skew is suspected
> but not proven. At the 2027-01-02 read-only audit, eleven repo migration files had
> version prefixes newer than the production ledger head and required reconciliation.
> See [the current checklist](REMAINING_WORK.md). Neither phase is complete.

Date: 2026-11-26. Branch: `arena/7d478f83-epe-lawa`, PR #474.
This completes a source-level snapshot/recovery repair unit, not overall Phase 1,
production activation, a native release or physical-device acceptance.

## Findings repaired

- A broad `square` root admitted personal `['square', 'blocks', userId]` data
  into the otherwise public JSON snapshot. Snapshot keys now use a reviewed
  shape allowlist. All Square/thread/account keys, unknown shapes and GPS
  coordinates are excluded. Static-town forecasts must match the configured
  town ID **and** coordinates. Public query data remains plain-JSON only.
- Old v1/v2 snapshots are removed on restoration; the narrower format uses v3.
  That cleanup is confined to explicitly named snapshot files, never a directory
  sweep. Cleanup errors are not represented as successful cleanup.
- Timer and background saves could overlap. Writes/deletes now share a serial
  barrier. Background events coalesce rather than forming an unbounded backlog.
  Saves use a bounded pending file then overwrite/move to the committed file;
  create/write/move errors propagate to the snapshot coordinator. This is not a
  claim of OS-level fsync or transactional native durability.
- Clear invalidates queued operations synchronously, waits for a dispatched save,
  then deletes committed/pending/legacy snapshots. Retained in-memory queries
  cannot be saved again until a successful non-manual fetch refreshes them.
  Manual `setQueryData`/optimistic changes do not lift that restriction. Clear
  marks public reads stale **without** immediately refetching them.
- Launch's 2.5-second deadline now revokes restoration. Timeout, unmount or clear
  prevents late hydration; a slow abandoned read does not hold the writer barrier
  or prevent a later clear/save. This cancels the effect, not the native OS read.
- Restoration checks finite/fresh timestamps and build identity. Query age is
  independently checked, so repeatedly saving an old read cannot renew it for
  another seven days. The 2.5 MB UTF-8 bound is checked before disk parsing and
  before writing. Invalid snapshots are ignored, not hydrated.
- Disk-controlled hashes, errors, metadata, fetch metadata/promises and mutations
  are never restored. Cache identity is derived from the reviewed query key;
  restored reads are stale, idle and eligible for normal refresh. Newer live data
  is retained by TanStack hydration.
- Recovery previously cleared the whole QueryClient and restarted the runtime,
  potentially discarding mutation tracking and unrelated component state. It
  now resets only reviewed public reads **in place**, never restarts the app,
  and never sweeps the root cache folder. It refuses cleanup while a tracked
  mutation or staff queue dispatch is pending, deduplicates concurrent requests
  and limits attempts in memory as well as on disk. Private queries and mutation
  tracking remain intact. This does not assert every direct provider write in
  the app is registered with React Query.
- Both error screens settle their loading state and explain pending/incomplete
  recovery. Storage settings report partial cleanup rather than always showing
  a success toast. Image/media deletion errors count as partial cleanup; sign-in,
  saved stories, keys, queues, unsent attachments and preferences are not reset.

## Completed verification

- `pnpm typecheck`: **6/6 tasks passed**; mobile typecheck repeated after final
  implementation edits, passed.
- `NODE_OPTIONS=--max-old-space-size=1536 pnpm build`: **2/2 website/admin builds
  passed**. No framework source changed in this repair.
- `pnpm test`: **1879 passed, 1 skipped**: Node 1149 passed/1 skipped and Vitest
  730 passed across 112 files. Initial source-contract failures from the new
  abort argument and extracted static weather list were updated to verify the
  new contracts; the complete command was rerun successfully.
- Focused snapshot/store/recovery/weather regressions: **67 passed**. They cover
  100 overlapping background events, write/clear/restore races, cancelled reads,
  stale/future/non-finite timestamps, Unicode/oversized payloads, malicious query
  hashes, private keys, native boundary failures, mutation/queue preservation,
  deduplication and the retry guard. Files:
  `offline-snapshot-delivery.test.ts`, `offline-snapshot-storage.test.ts`,
  `mobile-scoped-recovery.test.ts`, `weather.test.ts` under `frontend/vitest`.
- Offline Android export passed: Expo generated a **9.6 MB Hermes bundle**.
  Exports are ignored artifacts, not a distributed build or device test. The
  export preceded only the final catch for an invalidation error in clear;
  final source is covered by the repeated mobile typecheck and full tests.
- `git diff --check`: passed before delivery.

Native boundaries in unit tests use synthetic in-memory files and image mocks.
A JS export or mocked rename does not prove device process-death durability,
file locking, accessibility, startup latency or image-clear behavior.

## Remaining Phase 1 gates

- Real-device Android/iOS cold launch, slow disk/low storage, app death during
  writes/clear, upgrade from legacy snapshots, background stress, offline to
  online reconciliation and unsent-picker/chat attachment preservation.
- Remaining downloads/connection controls, full synchronization/state-restoration
  stress work. The original server-side idempotency source gap was subsequently
  addressed by [durable receipts](PHASE1_DECISION_RECEIPTS_LANGUAGE.md); migration,
  lifecycle, real database concurrency and device acceptance remain open.
- Credential-incident external closure; deployed chunk/chat/report-clear checks;
  separately scoped owner-only deletion; authorized backup restore; measured
  provider cost/Redis/failover; auth/permissions, native APIs, accessibility,
  weather accuracy, SEO and language-aware answers. The canonical checklist is
  [REMAINING_WORK.md](REMAINING_WORK.md).
- GitHub checks must verify this new head. The previous head `703d6a7` passed
  browser public 102/staff 6 and CI/security/mobile/audit checks; its Vercel status
  remained pending with automatic arena previews disabled. Those passes must
  not be relabeled as new-head browser evidence. No production/provider changes,
  migrations, deletion activation, native distribution or Phase 2 work occurred.
