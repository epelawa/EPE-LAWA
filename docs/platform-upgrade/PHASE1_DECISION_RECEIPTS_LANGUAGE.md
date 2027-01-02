# Phase 1 — durable decision receipts and language-scoped answers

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

Date: 2026-11-26. Working branch `arena/7d478f83-epe-lawa`, PR #474.
This is verified source delivery, not a declaration that overall Phase 1 is done.

## Durable idempotency for saved staff decisions

Forward migration `20270209090000_staff_queue_receipts.sql` adds a restricted
receipt ledger and two authenticated RPCs. It is **not applied to production**.

- `staff_queue_execute` accepts only the eleven reviewed queueable RPC names,
  including `support.reply`. It uses static calls to the existing permission-checked
  functions, not caller-controlled SQL or a service-role client.
- Caller account + saved operation ID is the receipt identity. A standard
  SHA-256 digest of canonical JSONB binds that identity to the original payload;
  neither decision text nor support contact details are duplicated in the ledger.
  A changed payload/action with the same ID is refused. Support replays return a
  saved marker instead of a second copy of the contact-bearing first result.
- The original database change and receipt commit/roll back together. Per-actor
  transaction locking serializes same-ID execution and admission. Committed
  repeats return the existing receipt rather than repeating notifications,
  moderation, support messages or audit writes in those functions.
- Verified active staff status, password-change state and current action
  capability are rechecked before execution **and replay**. Original functions
  retain their own checks. No direct ledger access is granted to anon,
  authenticated or service-role API callers; RLS is enabled.
- Inputs are bounded to 32 KiB, scalar fields and a fixed argument allowlist.
  Invalid IDs/extra fields and null-recipient member broadcasts are refused.
  New receipts are capped at 500 per account per rolling 24 hours; existing
  receipts remain available at capacity. A reviewed retention policy must keep
  a non-replayable tombstone or reject expired IDs before deleting receipts.
  No automatic receipt deletion is introduced.
- Mobile saved decisions send the existing durable ID through this wrapper.
  Missing RPC/migration responses leave never-dispatched work queued; there is
  **no fallback to an unreceipted write**. Existing uncertain items are still
  never automatically resent. A read-only **Check server receipt** control
  keeps the reminder and distinguishes confirmed completion from no receipt.
  No receipt is not proof of failure (legacy or in-flight work may have none).
- Queued support replies carry the same identity through the existing bearer/
  capability-checked route. A receipt replay does not attempt another email.
  The first email attempt uses an operation-bound provider idempotency key.
  Database completion does **not** prove email delivery: a crash between commit
  and mail can leave a saved reply without an email. This is deliberately not an
  exactly-once external side-effect/outbox or general online-write protocol.

### Rollout and rollback boundary

Review/apply the forward migration in an isolated deployment first, verify the
real functions/roles and multi-connection concurrency, then approve production
migration before releasing the native client. Without the migration, queued
work remains on the phone and explains why it cannot dispatch. Normal legacy
online support replies keep their current RPC. Never roll back by dropping the
ledger and allowing IDs to execute again. Restoring an older database backup
can also roll back receipts; reconcile post-backup operations before resuming
writes. No migration, production mutation or email test was performed here.

## Language-aware map/Ably cache repair

- Shared cache identities now include a versioned `en`/`pcm`/`yo` scope within
  the existing 160-character budget. Destination/area and A-to-B direction
  semantics remain intact; old language-unscoped entries do not match.
- Reply language must match the requested scope before shared replay. Invalid,
  future or expired shared-cache timestamps cannot be accepted as fresh.
- Valid optional request language is honored; unsupported values are rejected.
  Explicit user instructions such as “reply in Pidgin” persist through short
  follow-ups. Assistant messages cannot select the user's language. Local
  place-name diacritics alone no longer switch an English question to Yorùbá.
- Web offline matching and mobile remembered answers require the same language.
  Web history now retains the reply language; unlabelled legacy replies are
  not silently assumed to be English. Mobile lookup uses the conversation's
  selected language, not merely the short last question.
- This does not certify generated translation quality or translate every static
  location/error/voice prompt. Model/language review, additional supported
  languages, voice selection and broader offline context/privacy auditing remain
  open. No geocoding/provider/model requests were sent by the added tests.

## Verification

- `pnpm typecheck`: six tasks passed.
- `NODE_OPTIONS=--max-old-space-size=1536 pnpm build`: both web/admin builds passed.
- `pnpm test`: **1923 passed, 1 skipped** (Node 1154 passed/1 skipped; Vitest 769
  passed across 114 files). Source contracts now verify identity/language
  propagation rather than the old signatures. The initial full run overlapped
  a Next build and had foundation-server connection failures; focused foundation
  checks and the entire test command then passed without a competing build.
- Five executable PGlite receipt tests cover every reviewed signature, committed
  replay, rollback of action and receipt, account isolation, current permission
  revocation, direct-table denial, unknown actions, argument/size bounds,
  broadcast exclusion, compact/private receipt storage and admission capacity.
  These use isolated synthetic guard/action fixtures, not production data or
  proof of real multi-connection/native/provider acceptance.
- Focused runtime/helper/language tests verify stable operation transport,
  migration-unavailable preservation, no resend/dismiss on receipt lookup,
  language selection/partitioning and mobile cross-language exclusion.
- Offline Android export: **9.6 MB Hermes bundle**, not an installed-device test.
- Eight credential-guard unit tests passed; tracked-file scan reported zero
  finding locations. Historical exposure remains open, not cleared by this scan.
- Diff/whitespace review performed before commit. New-head GitHub CI/browser
  checks remain mandatory; old-head passes are not new-head evidence.

## Phase 1 remains open — do not relabel these as completed

1. Credential-provider restrictions/rotation/usage/alert/history-access closure;
   merge authority does not supply Google/Firebase administration or rewrite
   other branches. See `SECURITY_INCIDENT.md`.
2. Real deployment-skew/static-asset retention, legacy chat initialization/report
   clearing, native offline process-death/attachment/low-storage stress, broader
   storage/download and connection/sync controls.
3. Separate owner-only all-content/all-backup deletion inventory, fencing,
   durable progress/failure/audit and recovery controls; do not conflate the
   existing phrase-gated deletes or unused-image worker with completion.
4. Authorized restore exercise/weekly backup operation, measured Vercel billing,
   Redis runtime evidence and independently exercised origin/CDN failover.
5. Provider-wide direct-auth/breached-password coverage, semantic security and
   mail-budget audit; provider playback/hotlink restrictions.
6. Native API/permission and weather/provider accuracy audit; actual-device
   navigation/maps/Live orientation, screenshots, visual/accessibility review;
   remaining SEO/crawlability and language quality work.

Merge authorization is standing, but merging tested code does not apply
migrations, activate destructive workers or prove these acceptance gates.
Phase 2 is not started by this repair.
