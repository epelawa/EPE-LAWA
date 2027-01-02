# Phase 1 — offline admin queue safety boundary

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

## Delivered source

This completes the focused queue-safety repair identified in batch 8; it does
**not** close overall Phase 1, all offline support, or native acceptance.

- Replaced implicit replay with **at-most-once automatic dispatch**: persist an
  `uncertain` marker before attempting a request. A lost response, timeout or
  process interruption cannot turn that attempt back into an automatic resend.
  This is not end-to-end server idempotency or an exactly-once guarantee.
- Online RPC transport failures are no longer appended to the offline queue.
  Only explicitly pre-dispatch offline changes use automatic queuing.
- Serial mutations and single-flight loading/flushing preserve concurrent
  additions and block reconnect storms. Session ownership is checked on add,
  before selecting each dispatch and again at the actual sender boundary.
- Strict allowlists, UUID owner checks, finite timestamps, JSON depth/type/size
  bounds, duplicate-id filtering and a 200-entry limit. Full queues refuse new
  changes instead of slicing off earlier work. Invalid/expired saved records are
  excluded with a notice. Never-attempted changes expire after one day;
  uncertain entries remain for owner reconciliation rather than silent expiry.
- The dedicated v3 store awaits current Expo file operations and propagates
  failure, writes a private temporary document, then replaces the committed
  document. It does not use the preference helper that swallows write failures.
  Unreadable/corrupt/unknown-version storage blocks sending rather than being
  overwritten as an empty queue. Reads/replacements have an 8 MiB budget.
- v2 entries lack dispatch evidence, so valid owned records migrate as uncertain,
  never sendable. v3 takes precedence once persisted. Old v2 storage is retained;
  unowned v1 storage is never imported or sent. No claim of historical replay
  deduplication or cleanup of old private files is made.
- Staff Home distinguishes waiting/uncertain/error states. It provides a bounded
  send action for never-attempted changes, owner-only reconciliation links and
  UUID references, and explicit confirmation before removing a local uncertainty
  reminder. Removing a reminder neither undoes nor resends server work.
- RPC waits are bounded at 25 seconds; session checks at 5 seconds; queued website
  actions retain their bounded HTTP client. A timeout stops waiting, **not** a
  promise that the server cancelled or rolled back the operation. Copy warns
  that server work may still finish; refresh the affected record before deciding
  on any manual action. Network/provider details and message bodies are not toasts.

Existing server capability/RLS checks remain authoritative. No broader action
allowlist, destructive job, provider permission or database migration was added.
Saved queue files remain in the app's private document directory, outside the
image/query/cache-folder recovery controls. No chat encryption/key code changed.

## Verification performed

- Queue core/storage/runtime plus HTTP safety: **64 focused tests passed**.
  Includes 200 concurrent additions and full-capacity refusal, reconnect storms,
  storage read/create/write/move/marker/settlement failures, changed accounts,
  response-loss restart restoration, unavailable action sender, bounded stuck RPC,
  conservative legacy migration, invalid/corrupt data and safe review destinations.
- `pnpm typecheck`: **6/6 workspace tasks passed**.
- `pnpm test`: Node **1149 passed / 1 skipped**, Vitest **679 passed / 110 files**.
- Offline Android JS/Hermes export: passed, 9.6 MB bundle in ignored cache.
  Command: `EXPO_OFFLINE=1 EXPO_NO_TELEMETRY=1 pnpm exec expo export --platform android
  --output-dir ../../../.cache/queue-android-export` from the mobile workspace.
  This is **not** APK/AAB/native compilation, installation or store distribution.
- Standard web/admin production builds and 102 public / 6 staff browser tests
  passed in the preceding browser repair; this queue change is native-only.
- `git diff --check`: passed before commit.

All runtime tests use synthetic accounts, mocked native filesystem/transport and
controlled clocks. There were no real queue replays, member reads/writes, test
emails, provider changes, production migrations or native releases.

## Remaining acceptance / scope boundaries

1. Real Android/iOS interrupted-write/process-death, low-storage and account-switch
   tests, assistive-technology/small-screen review of reconciliation UI, and an
   explicitly approved native release. Mocked rename ordering is not proof of
   platform power-loss durability or filesystem `fsync` semantics.
2. Durable **server-side** idempotency/operation receipts if automatic retry after
   dispatch is desired later. Until then, uncertainty remains manual; do not
   advertise seamless replay, exactly-once delivery, or guaranteed completion.
3. Review/deletion policy for retained legacy private queue documents, and broader
   offline snapshots/downloads/chat outbox/state-restoration stress coverage.
4. Every other Phase 1/2 item in [REMAINING_WORK.md](REMAINING_WORK.md) remains in
   scope. Phase 2 is not declared complete or activated by this repair.

## Browser/preview gate evidence

At browser-repair commit `8a497ea`, GitHub Browser smoke run `53160936585`
**passed** (7m59s), along with CI, CodeQL, mobile quality and production audit.
Checks must rerun on this queue commit; older passes are not current-head passes.

The GitHub Vercel status still reported pending when inspected. Read-only project
and recent preview-deployment metadata were queried. The latest five previews
returned were older unrelated canceled Dependabot builds, not this branch.
`frontend/apps/main/vercel.json` disables automatic `arena/*` deployments;
`scripts/vercel-ignore-build.sh` also skips previews without an explicit preview
request. This is evidence of intentional preview suppression, **not** evidence
of a successful preview or proof of the integration's pending-status cause.
No project/env/domain settings were changed and no deployment was forced.


## Subsequent snapshot/recovery unit

[PHASE1_SNAPSHOT_RECOVERY.md](PHASE1_SNAPSHOT_RECOVERY.md) records the next repair:
reviewed public-key persistence, serialized checked storage, clear/restore race
handling and in-place recovery without mutation-cache clearing or runtime reload.
It advances snapshot stress coverage but does not close native acceptance,
server idempotency, the remaining download/connection controls or overall Phase 1.


## Subsequent durable server-receipt implementation

The earlier statement that this delivery had no server idempotency remains
historical. [PHASE1_DECISION_RECEIPTS_LANGUAGE.md](PHASE1_DECISION_RECEIPTS_LANGUAGE.md)
records the new atomic receipt wrapper for all 11 queued database decisions,
read-only receipt lookup and its **unapplied** migration. Uncertain sends are
still not automatically replayed; no exactly-once email, migration activation,
real multi-connection or physical-device acceptance is claimed.
