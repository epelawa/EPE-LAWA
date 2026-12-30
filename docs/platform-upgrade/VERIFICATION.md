# Initial containment slice — executed verification

This records the current branch's security/plan slice, not acceptance of the complete platform upgrade.

## Local checks executed

| Check | Result |
|---|---|
| `npx -y pnpm@10.34.9 install --frozen-lockfile` | Passed; no lockfile change needed |
| `npx -y pnpm@10.34.9 typecheck` | 6 successful tasks / 6 |
| `npx -y pnpm@10.34.9 build` | 2 successful tasks / 2: main website and admin. No EAS/Android/iOS build |
| `npx -y pnpm@10.34.9 test` (after web/admin builds) | Node: 1,114 total, 1,113 passed, 1 skipped, 0 failed. Vitest: 80 files, 391 tests passed |
| `python3 -m unittest discover -s scripts/security -p 'test_*.py' -v` | 8 passed, including actual temporary-Git history/worktree/redaction behavior |
| Targeted `node --experimental-strip-types --test frontend/tests/mobile-firebase-config.test.mjs frontend/tests/mobile-recovery-session.test.mjs` | 14 passed (also included in the full Node suite; not additional unique tests) |
| `npx -y pnpm@10.34.9 audit --audit-level=high` | No known vulnerabilities found at execution time |
| Credential guard, tracked working files | 0 finding locations; targeted-pattern scan, not proof of absence of all secrets |
| Credential guard, reachable local history | **1 finding location**: historical Firebase config blob `714da984a626`; exit 1 as expected. No matched value printed. Historical cleanup remains open |
| `git diff --check` | Clean |

The build-generated `frontend/apps/main/next-env.d.ts` path change was restored rather than included as unrelated source churn. Logs remain in ignored `.cache/platform-upgrade/`, not committed. Historical scan results do not include un-fetched remote branches, hidden PR refs, LFS/release artifacts or external logs.

## CI investigation and PR handling

- Latest inspected main CI run `51826919776` and mobile quality run `51826919770` succeeded at base commit `62d992d6`. This does not establish that every historical workflow run is green.
- PR #443's CI verify job `160227024060` and production audit failed at **Install dependencies**. Browser smoke also failed at install; its screenshot-upload failure followed the absence of a running browser test. These are not evidence that Sharp broke rendering.
- `gh pr view 443 --json files` and its patch show only `frontend/packages/image-optimizer/package.json` changed, from Sharp `^0.35.5` to `^0.35.6`; the shared `pnpm-lock.yaml` was not updated.
- Reproduced that exact mismatch in an ignored scratch directory containing copied workspace manifests/lockfile/patches, without changing branches: `pnpm install --frozen-lockfile --ignore-scripts --lockfile-only` exits 1 with `ERR_PNPM_OUTDATED_LOCKFILE`, explicitly naming Sharp's mismatched specifiers.
- Root workspace PR #457 did include the shared lockfile. This supports consolidating the overlapping nested npm entries to one root pnpm-workspace update entry. It does **not** prove every other failed PR has the same cause.
- PRs #443–#465 were closed rather than automatically merged. Some were minor/patch updates, not all major upgrades. Closing was conservative backlog triage, not successful dependency validation or remediation of their failed runs. Further dependency PRs can appear until the changed configuration reaches main.
- No CI gate was disabled. Frozen lockfile, supply-chain settings, application tests, dependency audit and CodeQL remain in place. This slice adds a pre-install credential guard. Major framework/SDK upgrades now require coordinated manual version-update review; dependency security audit remains enabled.

Remote checks for this slice must be read from its PR before merge. No result is presumed from the locally passing checks.

## Explicitly not verified or delivered yet

- Google key restrictions/abuse history/rotation/revocation, repository privacy or historical purge.
- A comprehensive secret scanner, production-log/artifact audit, or a guarantee that every possible credential is absent.
- Browser screenshots/keyboard/screen-reader/320px review or real Android/iOS device tests in this slice.
- Managed announcements/video, managed What's New, editable tour content or additional feature parity: these remain phased backlog items.
- Provisioned Redis, independent CDN/DNS or failover host; no outage simulation or measured RTO/RPO.
- Any deployed production database/schema change or app-store build/submission.

## Phase 1 batch 3

See [PHASE1_BATCH3_REPORT.md](PHASE1_BATCH3_REPORT.md). Final full Node run:
1,128 pass, 1 skip, 0 fail; Vitest: 86 files/423 tests pass, followed by a further
clock-lifecycle test (updated file 4/4 pass). Typecheck 6/6, web/admin builds 2/2,
synthetic directory browser 5/5, credential-guard Python 8/8, tracked scanner zero.
Live/native/concurrency limits and migration-before-deploy orders are explicit in
the report. Phase 1 and Phase 2 remain incomplete.

## Phase 1 batch 4

[PHASE1_BATCH4_REPORT.md](PHASE1_BATCH4_REPORT.md): final Node 1,128 pass/1 skip/0
fail; Vitest 88 files/454 tests pass; typecheck 6/6; web/admin builds 2/2. Thirty new
password-check/action tests pass against synthetic boundaries. HIBP live egress,
provider-wide direct Auth enforcement, actual client/staff-invite flows and pending
legacy signup challenge rollout remain explicit blockers. No production writes.

## Phase 1 batch 5 continuation (base `ff876c01`)

See [PHASE1_BATCH5_REPORT.md](PHASE1_BATCH5_REPORT.md). Final full run: Node 1,132
pass / 1 skip / 0 fail; Vitest 89 files / 467 pass. Typecheck 6/6, builds 2/2;
32 version-tagged local HTTP script requests pass. Isolated Chromium offline-story
scenario 1/1 pass; worker unit cases 13/13. Three repeated embedded schema runs
are each 70 pass / 1 skip. Python guard 8 pass; dependency audit no known findings.
A concrete PGlite timestamp-dependent retention fixture was reproduced/fixed,
without changing any production clear/delivery function. CodeQL HIBP-protocol
semantic review, inaccessible earlier CI log and live asset-retention limits are
explicit, not suppressed. Read-only production query confirms the required
error-delivery and storage-opener migrations are still missing. No production write.


## Phase 1 batch 6

[PHASE1_BATCH6_REPORT.md](PHASE1_BATCH6_REPORT.md): three native snapshot
regressions failed before and passed after the byte-budget repair. Final full
suite after required production web builds: Node 1,133 pass / 1 skip / 0 fail;
Vitest 91 files / 477 pass. Typecheck 6/6; web/admin builds 2/2. Snapshot tests
10/10, targeted Node contracts 21/21. Expo public config and offline bundled
compatibility checks passed (existing worklets exclusion unchanged). Python
guard 8/8; tracked scanner zero; dependency audit no known vulnerabilities.
Report records initial pre-build HTTP failures, test-mock setup failure and
package-manager-shim failure rather than concealing those attempts.

PR #471 at `3e54ff07`: browser smoke `51901365723` now passed, along with CI,
CodeQL and production audit. Vercel pending; existing configuration disables
`arena/*` automatic deployments. Do not carry those earlier results forward as
proof of the next commit's checks or of native/production rollout.


## Phase 1 batch 7

[PHASE1_BATCH7_REPORT.md](PHASE1_BATCH7_REPORT.md): prior browser run `51960645061`
failed in staff confirmation (public 90 pass; staff 4 pass/1 fail). Check
annotations were read; raw logs unavailable. Local original full staff suite
reproduced development upstream loss (3 pass/2 fail), not the identical CI
assertion. Final production-mode staff browser suite 5/5, with existing route,
authorization and action assertions retained and cancellation/response/redirect
checks added. New executable harness/proxy tests 8/8; final full Node 1,141
pass/1 skip/0 fail; Vitest 91 files/477 pass; typecheck 6/6; standard web/admin
builds 2/2. Python guard 8/8, tracked scanner zero, dependency audit no known
vulnerabilities. No public-suite local rerun or actual native/live-client
verification is claimed. New remote checks remain required; no merge/release.


At first batch-7 commit `c3ed6ac4`, remote browser `52084477517` completed
successfully (90 public, 5 staff), and CI verify/Mobile quality/Production audit
passed. CodeQL comparison separately failed for certificate-validation bypass in
the new local proxy test. The follow-up trusts the generated CA with loopback
SANs and asserts no-CA rejection. Final full suite after correction: Node 1,141
pass/1 skip/0 fail, Vitest 91 files/477 pass. This is not an alert suppression or
proof of the follow-up commit's remote checks; see PR #471 for those results.


## Phase 1 batch 8 — continuation from merged `dd98e669`

[PHASE1_BATCH8_REPORT.md](PHASE1_BATCH8_REPORT.md) records four failing-before
native HTTP regressions, 45 passing targeted tests, full Node 1,141 pass/1 skip/
0 fail and Vitest 94 files/522 pass. Typecheck 6/6; main/admin builds 2/2. Offline
Android JS/Hermes export and bundled Expo compatibility passed; neither is an
APK/AAB, installation or real-device runtime test. Python credential guard 8/8;
tracked scanner zero; dependency audit no known vulnerabilities. New remote
checks remain required. Base main CI `52140145233`, Browser `52140145192`, Mobile
`52140145220` and Production audit `52140145216` passed; these are base evidence,
not automatic passes for the new branch. Separate EAS activity was not ours.

The report explicitly retains broader queue idempotency/uncertain replay,
validation, capacity/persistence and device/outage tests as release work. No
production migration, privileged-client credential, native binary/store build
or new merge was performed. Phase 1 and Phase 2 remain incomplete.


## Phase 1 batch 9 — Live and map request

See [PHASE1_BATCH9_REPORT.md](PHASE1_BATCH9_REPORT.md) for exact commands/scope and
limitations. Final local Node: 1,143 passed, 1 skipped, 0 failed. Vitest: 98 files,
557 passed. Typecheck 6/6; main/admin build 2/2; final Android offline JS/Hermes
export after patched Expo CLI dependency passed (not a native binary). New focused
contracts 35 pass; database/source boundaries 2 pass. Targeted Playwright: map
tools 5 widths, existing small-screen composer, visitor Live fullscreen/rotation,
staff Live fullscreen/rotation all passed. The latter two also check five widths;
no real broadcast/camera/provider write was used. Eight Python scanner tests and
zero tracked credential findings; final dependency audit no known vulnerabilities.

An intermediate composer browser failure was fixed without weakening its existing
visibility assertion. Full-suite failures exposed missing error-boundary/gate wrappers
on retired-route redirects; wrappers were restored. Historical feature-presence
assertions were updated to the new owner-requested feature absence, with migration
RLS coverage retained. No production purge, migration or native device pass claimed.

## Phase 1 batch 10

[PHASE1_BATCH10_REPORT.md](PHASE1_BATCH10_REPORT.md): full Node 1,145 pass/1 skip/0
fail; Vitest 104 files/607 tests pass; typecheck 6/6; web/admin production builds
2/2; Android offline JS/Hermes export passed (not a binary/device test). Includes
mocked verification/mail/playback lifecycle and two isolated PGlite native-support
abuse-guard tests. Full invoice/account analytics, production challenge keys and
hostname, real provider verification, migration application, remote security
checks and rollout remain unverified/unperformed. No spam links or real emails
were used. Existing CodeQL regex findings have source remediations, not a presumed
remote pass.

Batch-10 follow-up: patched scoped Expo fingerprint minimatch override to 11.0.25
for GHSA-p9q2-3w37-w9wr; frozen install and zero-known-advisory registry audit
passed. Repeated all 607 unit tests and Android offline Hermes export successfully
after the tooling patch. Default-branch GitHub alerts are not presumed closed.
