# Phase 1 batch 6 — bounded native snapshots and deployment inputs

Continuation of draft PR #471 on `arena/153b9447-epe-lawa`, following commit
`3e54ff07`. Phase 1 and Phase 2 remain incomplete. This batch does not authorize
merge, production writes, provider-setting changes or a native/store build.

## PR check follow-up

The previously pending browser smoke run `51901365723` finished successfully
(15m7s). At `3e54ff07`, GitHub reported CI verify, CodeQL analysis/comparison,
browser smoke and the read-only production audit passed. Supabase Preview was
skipped and the Vercel deployment status was still pending. These results belong
to that commit, not automatically to this batch's next commit.

Read-only Vercel deployment listing shows the latest deployment is still
`dpl_62KTurrv3cXJn86HXZ9UyxsJB86W`, production revision `ff876c01`, READY.
There was no deployment of this branch in the recent listing. The repository
explicitly disables automatic `arena/*` and `vibe/*` deployments in
`frontend/apps/main/vercel.json`. The ignored-build script also skips ordinary
previews. This is consistent with no branch preview, not evidence of a failed
application build or proof of the provider's pending-status root cause. Neither
control was removed and no preview/production deployment was requested.

The production audit checks the existing live site, not deployment of this PR.
Old-asset retention, historical directory-overflow root cause and historical
HIBP CodeQL semantic review remain distinct open items.

## 1. Native offline snapshot limit repaired

### Reproduced defects

Three executable tests against the existing `offline-cache.ts` failed before the
fix (after resolving the test runner's native-module mock paths):

1. A single query larger than the 2,500,000-byte limit was still written because
   the eviction loop stopped at one remaining query.
2. JavaScript string length counted UTF-16 code units, not UTF-8 disk bytes.
   A synthetic accented-text snapshot used 2,600,332 bytes and passed the old
   length guard.
3. Restore hydrated an already over-budget snapshot without checking file size.

### Changes

- Added native-independent `offline-snapshot.ts` with a portable UTF-8 byte
  counter (no Node Buffer or new native polyfill in the application).
- Budget includes the exact JSON envelope, query serialization and commas.
- Eligible reads are considered newest first without mutating query-cache order.
  A read that cannot fit is skipped; smaller older public reads can still fit.
- If no current read fits, remove the old public snapshot rather than writing an
  oversized file or retaining an unrelated old copy.
- Reject existing over-budget snapshot files before reading/parsing/hydrating.
- Existing successful/public/plain-JSON selection, GPS-query exclusion, build
  identity check, seven-day age rule, no-mutation persistence and five-second
  write throttling remain in place. No new persisted roots were added.
- Saved stories, private chat storage, authentication and reader preferences
  were not changed or cleared by this batch.

Ten executed tests cover the real save/restore module with mocked native I/O
(3) and pure budget/Unicode/order/metadata/limit boundaries (7). They do not
constitute device filesystem, restart, low-memory or outage-drill certification.
Individual query serialization can still allocate a large transient string;
this is a durable-file cap, not a complete peak-memory bound. Broader snapshot
clear-vs-background-write races and restoration stress remain audit work.

## 2. Deployment build-skip input repair

The shared deployment helper introduced in batch 5 was included in Turbo's hash,
but not in `vercel-ignore-build.sh`. A helper-only change could therefore be
skipped before Turbo was even run. Added `frontend/deployment-id.ts` and the
patches directory to website-relevant inputs. Patch-only changes are treated
conservatively as build relevant, including patches currently used by mobile.

An isolated temporary Git fixture executes the actual shell script against
helper-only, patch-only, website-only, mobile-only and docs-only commits. The
first three request builds (exit 1 in Vercel's ignored-build convention); the
latter two skip (exit 0). Existing preview and unknown-base behaviors remain.
The fixture is removed after the test; the real repository/branch is not altered.

## Executed verification

Node 22.22.3 and pnpm 10.34.9; frozen install succeeded without lockfile changes.

| Check | Completed result |
|---|---|
| Targeted snapshot Vitest tests | 2 files / 10 passed |
| Targeted build-skip/mobile contracts | 21 passed |
| `pnpm typecheck` | 6 / 6 tasks passed |
| `NEXT_DEPLOYMENT_ID=phase1-batch6-verification pnpm build` | main/admin 2 / 2 passed; not a native build |
| Full `pnpm test` after builds, with the same deployment ID | Node 1,133 passed / 1 skipped / 0 failed; Vitest 91 files / 477 passed |
| `EXPO_OFFLINE=1 pnpm exec expo config --type public` | Passed; output kept only in ignored local logs |
| `EXPO_OFFLINE=1 pnpm exec expo install --check` | Passed against bundled compatibility data; existing worklets exclusion and offline limitations reported |
| Credential-guard Python tests | 8 passed |
| Tracked-file credential guard | 0 finding locations; not a comprehensive absence guarantee |
| `pnpm audit --audit-level=high` | No known vulnerabilities reported |
| `git diff --check` | Clean |

Initial full-suite execution before either production web build completed with
four foundation HTTP-fetch failures (Node 1,129 passed / 4 failed / 1 skipped);
Vitest was not reached. The command exceeded its original tool wait, continued
running, and its final failed result was inspected before any rerun. After both
required Next production builds, the complete suite passed as above. No tests,
assertions or gates were disabled. An initial typecheck attempt also needed the
pnpm Corepack shim enabled so Turbo could find its package-manager binary;
the subsequent six-task run completed successfully.

Ignored logs: `.cache/phase1-batch6/`. Generated main `next-env.d.ts` restored
rather than committed. No rendered UI or new browser test was needed for these
nonvisual changes; the previous browser pass is identified separately above.
New GitHub checks must be read from the new commit before any merge decision.

## Production and remaining scope

The prior read-only production query confirmed the diagnostic-v2 and atomic
storage-job RPCs are absent. No migration has been applied in this continuation.
Those paths remain fail-closed; the migration ledger discrepancy still needs
reviewed reconciliation, and storage-worker drain/duplicate-job review must
precede the atomic-opener rollout. See batch 5 and the delivery tracker.

Provider incident closure, safe owner-only content/backup purges, Redis/public
read integration, independent failover, live asset retention, native API/device
verification, rendered accessibility/UI, SEO, language-aware Ably responses and
all other unchecked Phase 1 work remain open. Phase 2 is unchanged and unstarted
by this batch. Draft PR #471 remains the review vehicle, not a release approval.
