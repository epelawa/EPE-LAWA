# Phase 1 batch 8 — bounded mobile HTTP and uncertain writes

Continuation on `arena/01710698-epe-lawa`, based on merged main `dd98e669` (PR
#471). Batches are delivery slices inside the same **two phases**, not additional
phases. No automatic merge, production database write, provider mutation, manual
deployment, APK/AAB compilation or store submission is authorized by this report.

## 1. Merged-base verification

Inspected GitHub results for `dd98e669`:

- CI `52140145233`: success, including verify and CodeQL analysis.
- Browser smoke `52140145192`: success.
- Mobile quality `52140145220`: success.
- Read-only Production audit `52140145216`: success.

Those runs initially were still executing and were checked again after local
verification. They certify that revision's workflows, not this new branch.
A separate EAS production-build check was visible in progress; it was not
initiated, cancelled or certified by this continuation. No native release build
was started here.

## 2. Reproduced HTTP defects

Four actual-helper tests failed before implementation (after correcting the
Expo module mock path so native-only source was not executed in Node):

1. Headers could arrive but a successful JSON body could hang forever after
   `siteFetch` cleared its timer.
2. A native fetch promise ignoring abort could keep the caller waiting forever.
3. An already-aborted request still invoked the transport.
4. A POST transport failure automatically retried and could repeat a write whose
   response was lost. Photo-upload callers explicitly requested these retries.

The existing docs claimed idempotent-only retries, but the helper did not enforce
that method restriction or validate/cap retry counts.

## 3. Implemented repairs

### Attempt and retry bounds

- JSON headers and body parsing now share one per-attempt deadline. Error bodies
  (429/5xx) are covered as well as successful bodies.
- The helper stops waiting even if native fetch/body reading ignores abort. The
  transport's AbortSignal is also aborted; this is **not** proof the server stopped
  processing an already-dispatched request.
- Timeouts default to 15 seconds; invalid/nonpositive inputs use that default;
  valid values are capped at 120 seconds. GET extra attempts are finite integers
  capped at two, with 600/1200 ms backoff. Thus a default three-attempt GET is at
  most about 46.8 seconds; the largest allowed three-attempt setting is about
  361.8 seconds. Ordinary calls still default to zero extra attempts.
- Only GET can retry automatically. POST and DELETE do not retry even if a caller
  supplies a retry count. Removed the misleading retry options from support,
  listing and store photo uploads and push registration.
- Pre-cancelled requests never dispatch. Cancellation during backoff ends the
  wait without another fetch. Timers/listeners are cleaned up, including handling
  late native completion/rejection after the caller's wait has ended.

### Uncertain write outcomes

- A dispatched write with an unconfirmed transport/timeout/cancellation result
  raises `AppError.code = outcome_unknown`. It is not reported as proof that the
  write failed or succeeded.
- The shared query retry classifier refuses `outcome_unknown` and `aborted`, so it
  cannot reintroduce those retries above this HTTP helper.
- Error copy asks the person to refresh/check before trying again.
- `adminAction` no longer changes an attempted website action into a supposedly
  successful queued action when its response is lost. Explicit **pre-dispatch**
  offline queuing is preserved, not declared duplicate-free.

### Streaming and unchanged boundaries

- Raw streaming calls retain caller cancellation after the connect deadline ends.
  The map assistant now releases its reader and HTTP cancellation link on normal
  completion, refusal and stream failure. It does not replay a question on error.
- The configured canonical origin, app header, `credentials:omit`, explicit
  Authorization precedence, JSON request encoding and 4xx response contract are
  retained. Empty/malformed JSON retains the null-data response contract; a
  transport failure is not converted into empty success. Malformed response
  recovery and higher-level manual retry behavior still warrant client review.
- No server authorization, password lookup, database migration, chat encryption,
  rate-limit bypass or credential material was changed or added.

## 4. Executed verification

Node 22.22.3 / pnpm 10.34.9. Frozen install passed with no lockfile change.

| Check | Completed result |
|---|---|
| Failing-before helper regressions | Four failed on the original module after mock setup; four passed after repair |
| Focused HTTP / admin boundary / map-stream tests | 45 passed (32 + 10 + 3) |
| `pnpm typecheck` | 6/6 tasks passed; final repeat included five unchanged cached tasks |
| `pnpm build` | main/admin 2/2 passed |
| `pnpm test` after web builds | Node 1,141 passed / 1 skipped / 0 failed; Vitest 94 files / 522 passed |
| Offline Android JS/Hermes export | Passed; 47 assets and one 9.6 MB Hermes bundle, all in ignored cache |
| Expo offline bundled compatibility check | Passed; existing worklets exclusion and offline limitations unchanged |
| Credential-guard Python tests | 8 passed |
| Tracked-file credential scanner | Zero finding locations, not a comprehensive absence guarantee |
| `pnpm audit --audit-level=high` | No known vulnerabilities reported |
| `git diff --check` | Clean |

The Android command was `EXPO_OFFLINE=1 EXPO_NO_TELEMETRY=1 pnpm exec expo export
--platform android --output-dir ../../../.cache/phase1-batch8/android-export`.
This compiles the application's JavaScript/Hermes bundle and assets only. It is
not an APK/AAB, native compilation, signed app, EAS release or installation test.

Tests use synthetic transport/native boundaries, fake clocks, no real accounts,
no real provider requests and no production writes. Local logs/export artifacts
remain ignored under `.cache/phase1-batch8/`. Generated main `next-env.d.ts` was
restored. No new local browser UI run is claimed for these native changes. The
new PR's remote browser/security/mobile checks must be read independently.

## 5. Important remaining queue findings — not closed by this batch

Source audit of `src/features/admin/offline-queue.ts` and `api.ts` identified
separate unfinished work:

- A persisted queue's local item id is not sent as a durable end-to-end
  idempotency key. Append-style member messages/support replies cannot be called
  duplicate-free merely because the local sender is sequential.
- The queued website-action sender and direct Supabase RPC fallback still keep
  or add entries after network errors. A response can be lost after a commit;
  those paths need durable server idempotency or an explicit uncertain/review
  state before claiming safe replay.
- `cleanQueue` currently validates only limited owner/time fields, not complete
  kind/name/args allowlists, finite/nonfuture timestamps or payload byte bounds.
- Queue capacity currently slices off old entries, and the storage helper swallows
  persistence failures. A “saved on this phone” claim needs confirmed persistence
  and an honest full/unavailable state, plus review/discard controls.

These are source-audit findings, not an exploit or production duplicate-write
reproduction. RLS and server capability checks remain authoritative. No historical
queued entry was replayed, purged or migrated in this batch. A focused queue
protocol/UI and isolated database test slice is the next reliability priority;
this batch must not check off the whole safe-queue requirement.

## 6. Production prerequisites and two-phase progress

The last inspected production metadata reported diagnostic-v2 and atomic
storage-opener RPCs absent. This batch did not requery member data, apply those
migrations, reconcile the migration ledger or drain storage workers. Their last
verified missing-prerequisite state remains a rollout blocker until independently
verified resolved; storage drain/duplicate-job review precede the atomic opener.

Phase 1 still includes incident/provider closure, safe separate content/backup
purges, native Supabase dependency/permission inventory, real device/outage tests,
rendered accessibility/UI, SEO and language-aware Ably work, Redis/Fluid evidence
and independent failover. Phase 2's managed experiences/engagement/release scope
is unchanged and not claimed started or completed by this batch. No public
availability, performance-cost or app-store release claim follows from these
local tests.
