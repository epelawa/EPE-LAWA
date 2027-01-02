# Two-phase delivery tracker

## Current status after PR #477

- [PR #475](https://github.com/epelawa/EPE-LAWA/pull/475) is **MERGED** at
  `6773598f5dca4096afe02603103a6bb8f8b33e7d`. New work continues from `main`
  through a new task branch and pull request; earlier `arena/` branches are historical.
- [PR #476](https://github.com/epelawa/EPE-LAWA/pull/476) is **MERGED** at
  `c5d01e81099827a2c6edef346fd0e6c58414ba3e`. Its Vercel check was left pending
  at merge time and is not deployment evidence.
- [PR #474](https://github.com/epelawa/EPE-LAWA/pull/474) is **MERGED** at
  `b897e508740bc2fe58d5b82dc34de38740b2ad79`, following PRs #470–#472.
- Merged source includes [U1–U11](URGENT_IMPLEMENTATION.md),
  [queue safety](PHASE1_QUEUE_SAFETY.md),
  [snapshot/recovery](PHASE1_SNAPSHOT_RECOVERY.md) and
  [atomic decision receipts/language-scoped answers](PHASE1_DECISION_RECEIPTS_LANGUAGE.md).
  All 11 queued database decisions have the receipt path; migration/real-device
  acceptance and external email exactly-once delivery are not established.
- Tested PR head `37adec5`: **1923 tests passed / 1 skipped**, six typechecks,
  both web/admin builds and Android JS export. PR CI/security/mobile/audit and
  **102 public + 6 staff browser tests passed**. Vercel preview remained pending
  under the disabled arena-preview policy, not a passed preview.
- On merged main `b897e50`, CI `53220171210`, mobile `53220171211` and browser
  `53220171215` passed. **[Production audit 53220171203 failed](https://github.com/epelawa/EPE-LAWA/actions/runs/53220171203)**.
  Its retrieved log records 3 failed, 3 flaky, 2 skipped and 235 passed, with
  cached Next.js chunk 404s; deployment skew is suspected but not proven.
  Diagnosis, repair/rerun and live smoke checks remain open.
- **Neither Phase 1 nor Phase 2 is complete.** Historically, at the saved read-only audit,
  eleven then-current repo migration files had version prefixes newer than the production
  ledger head and required individual reconciliation; no destructive/native rollout
  is established.
  The current [remaining-work list](REMAINING_WORK.md) separates unfinished source
  from provider, production and physical-device gates. Historical entries below
  retain their original evidence and must not be read as fresh status checks.

**Current reconciliation:** `arena/40e225f9-epe-lawa`, base `4cb8e6d` (merged
PR #477). Tour progress/CoachTour integration, web read-state sync, admin Live
icons/fullscreen End confirmation and admin Sentry are now merged source.
Current-main CI `53253998747`, browser `53253998773` and mobile `53253998820`
passed; **production audit `53253998800` failed**, latest cause not diagnosed.
Sixteen current SQL files are newer than the last saved live ledger head.
Android signed APK/AAB build `53243224981` passed on #476 merge `c5d01e8`;
GitHub artifact upload is not proof of installation or Play publication.

**Confirmed map rename:** [the individual request ledger](REQUEST_RECONCILIATION.md)
records the owner-confirmed **Ably** display name. Current source uses Ably across
web/mobile labels and copy while preserving legacy routes/data and leaving the
unrelated Ably realtime integration unchanged. Also retain individual account
self-delete, metric reset, cleanup schedule and startup/loading/overlay acceptance items.
The current source includes a web guided-tour player with local and signed-in
progress; browser/device interruption, account-scope and rollout acceptance remain.

**Current consolidated remaining list and recommended order:**
[REMAINING_WORK.md](REMAINING_WORK.md). The planning additions include
release-by-release What's New upkeep and Itan Ilu Mi PDF upload/view/download,
followed by optional staff-reviewed extraction. New urgent scope is recorded in
[URGENT_OPERATIONS.md](URGENT_OPERATIONS.md): idle request/compute attribution,
ticker permission failures, website Sentry, measured Redis caching, unified admin
operations and diagnostics-led website/app recovery. The attachment was inspected
and production grants were queried read-only; no permissions were changed.
No application implementation or production change is authorized merely by
updating this list.

**Urgent UI source delivered; reference/device acceptance pending:** U7 in
[URGENT_OPERATIONS.md](URGENT_OPERATIONS.md#u7--reference-led-mobile-bottom-navigation)
records the screenshot-led floating bottom pill, per-tab active colours, smooth
scrolling instead of pulling, working More/customization and compact sizing when
fewer tabs are chosen. This is not completed by the historical highlight repair;
the new source is recorded in [URGENT_IMPLEMENTATION.md](URGENT_IMPLEMENTATION.md);
reference review and real-device acceptance remain pending.

**Combined urgent batch now requested:** U1–U11 in
[URGENT_OPERATIONS.md](URGENT_OPERATIONS.md). New U8 covers admin-uploaded push
images and user-side rendering/fallback; U9 covers five-hour genuinely-unused-image
expiry and safe object/metadata cleanup. U10 promotes first-delivery What's New;
U11 promotes Itan original PDF upload/view/explicit download (Stage A). Managed
release-history source was merged in PR #476; PR #477 merged tour progress
and admin Live/Sentry source, while PDF extraction/OCR remains later. See
[URGENT_IMPLEMENTATION.md](URGENT_IMPLEMENTATION.md) for coverage and tests.
Acceptance/activation items remain unchecked: source delivery is not
production/destructive-release approval.

**Separately completed source change:** Weather-page explanatory/model/download/
provider copy was removed; Maps and the Home weather card were not changed.
Location controls and saved-forecast/refresh-failure notices remain. Weather tests
passed (19 across 2 files), mobile typecheck passed and diff checks passed. See
[REMAINING_WORK.md](REMAINING_WORK.md)
for the remaining rollout and missing-heading caveat. Native build/device verification and
release-note eligibility remain pending; this is not a deployed-app claim.

The owner approved implementation of the following two phases. This tracker is
not a declaration that either phase is complete. Standing merge authorization requires verified checks; store builds and
production data deletion remain separately gated. Never delete production data
merely to test a control.

## Phase 1 — security, repairs, reliability and foundation

- [ ] Close the credential incident where provider/GitHub permissions permit;
      retain evidence and explicit external blockers.
- [ ] Verify merged CI, diagnose failures, preserve security/lockfile gates.
      PR #474 and main CI/browser/mobile passed; post-merge production audit
      failed and needs diagnosis/rerun. Recheck every new code head.
- [x] Remove Eagle FM from runtime website/mobile/relay and current product copy
      (repository implementation; installed apps/hosted relay need rollout).
- [x] Version-only member-facing app footer; internal build IDs retained
      (repository implementation; requires an approved future app build).
- [ ] Diagnose website chunk failures and chat device initialization timeouts.
- [ ] Durable clearing of old problem reports without suppressing new incidents.
      Batch-2 protocol/migration tested locally; rollout/legacy-client limits remain.
- [x] Audit screenshot source layout and implement full-aspect geometry/named exports.
      Native device/export visual verification remains outstanding.
- [ ] Audit weather location/provider/freshness; improve accuracy honestly.
- [x] Remove the requested Weather-page technical copy in the working branch;
      19 weather tests and mobile typecheck passed. Native rollout pending.
- [ ] U7: reference-led floating bottom navigation, smooth scrolling, per-tab active
      colours, working More/customization and compact sizing for fewer tabs;
      source delivered in U7; real-device/reference acceptance remains pending.
- [x] Repair discontinuous bottom-navigation highlight in repository. Stable animated
      coordinates and interruption cleanup; native motion/accessibility verification pending.
- [ ] Audit unused-file cleanup; owner-only separate all-content/all-backup R2
      deletion workflows with explicit scope and audit/progress/failure safeguards.
- [x] Weekly database backup schedule and updated labels/docs in repository; existing
      on-demand/safety backups and restore verification preserved. Takes effect on main.
- [x] Confirmation-dialog user deletion rather than typing an email; permissions
      and protected-account rules preserved (repository implementation tested;
      authenticated real-browser/mobile verification and rollout pending).
- [ ] Expand offline support, automatic data saving, bounded retries, safe queues,
      state restoration and stress/regression testing.
- [ ] Storage/download controls, redacted reporting and undo where appropriate;
      the current source adds a mobile connection/sync panel with safe retry and
      session-only confirmation time. Reuse existing implementations and verify
      device synchronization before adding systems.
- [ ] Measure and reduce Vercel Fluid cost; real Redis public-read integration and
      independent CDN/secondary-origin failover require provider access and budget.
- [ ] Audit native Supabase API dependencies; no privileged credentials in clients.
- [ ] Rendered web/admin/mobile UI/accessibility audit and shared-pattern fixes.
- [ ] SEO/crawlability/structured data/sitelink eligibility and accurate AI discovery;
      no guaranteed ranking or search-result layout.
- [ ] Privacy-preserving breached-password enforcement using supported auth controls.
- [ ] Finish language-aware Ably acceptance: versioned English/Pidgin/Yorùbá
      cache scopes, explicit language choices and direction preservation are
      implemented/tested ([evidence](PHASE1_DECISION_RECEIPTS_LANGUAGE.md));
      static prompts, voice/language quality and broader context review remain.
- [ ] Executed verification, honest limitations and reviewable PR.

## Phase 2 — managed experiences, engagement and release

- Managed announcements/video source is merged in PR #476 with secure
  embeds, targeting, scheduling and dismissal. Replay, privacy-conscious analytics,
  provider acceptance and activation remain open; no automatic billable playback.
- Keep What's New current with each meaningful verified release using the existing
  notes immediately. Managed history, categories/media and platform/version
  matching source is merged in PR #476; actual release approval, read-state
  acceptance and rollout remain. Do not advertise merged-but-unavailable features.
- Itan Ilu Mi PDF support: Stage A staff upload, reader viewing and explicit device
  download of the original; Stage B optional extraction into an editable,
  staff-reviewed draft. Scanned documents/OCR and imperfect layouts need separate
  review; no automatic publishing or promise to extract everything exactly.
- Extend existing tours: editable safe content, optional video, completion/replay;
  restrained contextual help and gesture guidance with user controls.
- Extend existing admin/media workflows and homepage featured-content management.
- Discovery/search/events/notifications/profiles/preferences improvements.
- Optional private birthday settings/consented greetings and controlled check-ins
  have web/mobile source, private preferences, bounded claims and token unsubscribe.
  Production migration, provider/cron activation and device acceptance remain open;
  50 shared attempts/day is at most 350/week, not an unlimited weekly guarantee.
- Operational health dashboard; supported Play update flow, not silent arbitrary
  installation/relaunch; platform-appropriate iOS handling.
- Final UI polish, isolated migration/RLS tests, real-device/browser/accessibility,
  outage/recovery/security/performance checks, explicit release approval.

## Execution notes

### Initial audit

- Source still includes Eagle station constants, selectors, home/promotional copy
  and an independent `infra/radio-relay` service. Those all need removal together.
- Member account footer explicitly appends a build number and labels iOS Android.
- Database backup workflow schedules daily; changing chat backups is unrelated.
- Branded screenshots deliberately crop to fixed template ratios using `cover`
  and infer source dimensions from the window rather than captured image pixels.
  Export names come directly from the view-shot temp file.
- Data Saver already exists and automatically enables on cellular by default;
  extend/audit it rather than introduce a second preference engine.

Results and remaining blockers will be appended with executed checks, not presumed
completion. Historical audit documents remain historical evidence, not live claims.

### Batch 1 — implemented and locally checked

- Main CI `51833037929` and mobile quality `51833037953` at base `07602b84`
  reported success when inspected. This is baseline evidence, not this PR’s CI.
- Chunk errors now offer an explicit full-document reload with an unsaved-work
  warning. Ordinary errors keep reset(). No automatic reload or storage clearing.
  Historical asset-retention/deployment-skew cause is not proven or fully fixed.
- Radio source removal covers web/mobile home/promo/player constants and relay
  configuration; unknown/removed station selections do not interrupt web playback.
- Screenshot audit and exact validation/rollout limits:
  [PHASE1_BATCH1_REPORT.md](PHASE1_BATCH1_REPORT.md).
- Full rendered UI audit, native device verification, production key/privacy
  remediation, chat initialization, durable error clearing, destructive controls,
  weather/navigation and the rest of Phase 1 are not marked complete.

### Batch 2 — diagnostic delivery, chat recovery, deletion confirmation, navigation

See [PHASE1_BATCH2_REPORT.md](PHASE1_BATCH2_REPORT.md) for the audit, exact checks,
new migration, rollout order and remaining limits. Website error delivery requires
`20270206090000_error_report_delivery.sql` before deploying the route. Timestamped
old deliveries cannot undo a clear; new event IDs/occurrences can be reported.
Legacy installed binaries lack the timestamp protocol and cannot be distinguished
retroactively. Chat now accepts late setup success on a live screen and coalesces
screen retries; it does not change encryption or prove the historical timeout's
root cause. No production deletion/migration or native/store build was performed.

Next source audits identified missing-weather-values becoming zero, download time
being presented as weather freshness, and existing unused-storage jobs that must
remain separate from the requested owner-only content/backup purges. Those repairs,
all other unchecked Phase 1 items and the complete Phase 2 remain outstanding.

### Batch 3 — weather integrity, directory sizing, storage prerequisites

See [PHASE1_BATCH3_REPORT.md](PHASE1_BATCH3_REPORT.md) for exact audit findings,
executed tests and limitations. Weather now preserves missing values, distinguishes
model/download times, advances saved-age labels, validates/rounds optional GPS and
excludes GPS queries from disk snapshots. Native/live-provider verification remains.
Directory sizing has a failing-before/passing-after long-sponsor browser regression;
5/5 local directory tests passed. Prior live-audit overflow is not yet reverified.
Storage jobs now use an atomic service-only RPC and reject incomplete inventories;
apply `20270206091000_atomic_storage_job_open.sql` after draining workers and before
deploying the opener. Owner-only content/backup purges and writer/backup fencing
remain unfinished. Full tests: Node 1,128 pass/1 skip; Vitest 423 pass, then additional
clock lifecycle check passed in its 4-test file; typecheck 6/6, builds 2/2. No production
migration/deletion/deployment, native/store build or merge. All unchecked items and
Phase 2 remain active; batches are not additional phases.

### Next batch audit — breached-password coverage

Read-only provider configuration confirms `password_hibp_enabled` is false. The
connected auth-update tool does not expose that setting; no provider setting was
changed. The custom signup flow stages a password hash and later applies it via
its existing service-only RPC, so a provider toggle alone would not cover all
signup paths. Work planned: bounded server-side padded range checks before new
signup attempts and web/mobile resets/changes, no password/full digest sent to the
breach service, no request/password logging, field-specific explanations that a
list match is not proof this account was breached, and explicit unavailable state
rather than silently treating an outage as a clean result. Provider-wide direct
Auth API coverage and live service validation remain separate release blockers.

### Batch 4 — breached-password application coverage

See [PHASE1_BATCH4_REPORT.md](PHASE1_BATCH4_REPORT.md). Bounded, padded server-side
range checks now gate new passwords on web/mobile signup, reset, staff invitation
and change flows, with no password/full digest sent to the lookup provider. Reset
codes/links are not spent on listed/unavailable refusal. Thirty new targeted tests
pass; final full suite Node 1,128 pass/1 skip and Vitest 454 pass; typecheck 6/6 and
web/admin builds 2/2. Provider-wide direct Auth enforcement remains off and requires
a supported provider setting/entitlement review; live endpoint/client validation
and pre-rollout pending challenge expiry are unresolved. No production setting,
migration/deletion/deployment, native/store build, plan change or merge. All other
unchecked Phase 1 items and Phase 2 remain active.


### Batch 5 — CI / chunk / offline guardrails delivered for review

- PR #470 is merged; no blanket approval to merge this continuation or start a
  native/store build. Current branch and base are above.
- Earlier PR CI run `51848788126` failed in Test; raw log download is blocked by
  the sandbox's outbound-host limit. Main run `51898186953` at `ff876c01` passed
  verify and CodeQL analysis. Do not claim the unknown earlier test cause fixed.
- CodeQL check annotation `160297199401` identifies the HIBP protocol's SHA-1 as
  insufficient password hashing. It is not password storage. Security alert API
  access returns 403. No suppression, scanner exclusion or alert dismissal is
  authorized or performed; semantic false-positive review remains outstanding.
- Production run `51898187023`: 236 pass, 2 skip, 1 fail, 4 flaky. Real chunk
  404/MIME errors on contact/corrections and intermittent directory overflow were
  recorded; keep the assertions. Vercel shows merged revision promoted through
  its existing Git integration. No deployment was started by this continuation.
- Current work: durable CI failure evidence; explicit supported deployment IDs,
  conservative cache isolation, and redacted failed-static-asset diagnostics.
  Asset retention/provider skew support and live confirmation remain separate.
- Offline audit: explicitly saved web stories currently wait for unbounded
  network rejection before fallback and can reappear after a prior online 404.
  Add bounded fallback and authoritative-removal handling with executed tests.
- Remaining Phase 1 (including separate safe purges/Redis/failover/native checks)
  and Phase 2 remain active. Batches are not additional phases.

Batch 5 implementation and local verification are now recorded in
[PHASE1_BATCH5_REPORT.md](PHASE1_BATCH5_REPORT.md). A real local schema flake was
reproduced and its timestamp-dependent fixtures isolated; production clear
semantics remain unchanged. Final full tests: Node 1,132 pass/1 skip; Vitest
467 pass; typecheck 6/6; builds 2/2. Three extra schema runs each passed 70/1 skip;
32 local versioned script HTTP checks and the Chromium offline-story scenario
passed. Dependency audit reported no known vulnerabilities. CodeQL's protocol
finding still requires authorized semantic review (alert API 403), and live
asset-retention/directory confirmation is outstanding. No checks were suppressed.

**Live rollout blocker:** a read-only database query now confirms both required
error-delivery and atomic-storage RPCs are absent while Vercel reports the merged
revision promoted. Those paths fail closed until the reviewed migrations are
reconciled/applied in the documented order, including draining storage workers.
No production migration/write or new native/store build was triggered here.


### Batch 6 — mobile snapshot bounds and deployment inputs

See [PHASE1_BATCH6_REPORT.md](PHASE1_BATCH6_REPORT.md). The prior commit's browser
smoke `51901365723` is now confirmed passed; CI/CodeQL/production audit also
passed at `3e54ff07`. Vercel remains pending with no recent branch deployment;
automatic `arena/*` previews are explicitly disabled by existing configuration.
No provider check was overridden or deployment triggered.

Three failing-before save/restore regressions reproduced native snapshots over
the stated limit. Writes now enforce 2,500,000 UTF-8 bytes including JSON framing,
skip oversized reads while keeping smaller eligible reads, and reject oversized
files before restore. No personal/GPS/mutation persistence was added. A missing
shared deployment-helper/patch input was added to Vercel's build-skip script,
with actual isolated-Git shell behavior tested. Final local Node 1,133 pass /
1 skip; Vitest 91 files / 477 pass; typecheck 6/6; web/admin builds 2/2; Expo
public config and offline bundled compatibility checks pass. Native device/build,
peak-memory/clear-write race stress and all broader unchecked scope remain open.
Missing production RPCs/ledger reconciliation remain a live blocker; no production
migration/write, native/store build or merge was performed.


### Batch 7 — staff browser failure / production-mode smoke harness

See [PHASE1_BATCH7_REPORT.md](PHASE1_BATCH7_REPORT.md). Browser run `51960645061`
at `c0ffa552` finished with public 90 pass and staff 4 pass/1 fail: the confirmed
comment-edit success notice did not appear in time. The original isolated test
passed locally, but the full original staff suite reproduced upstream loss during
the development-server route sweep (3 pass/2 fail). The exact CI mechanism is not
claimed proven; raw logs remain inaccessible, while check annotations were read.

Staff smoke now builds/serves the production app using only the existing local
synthetic environment, rejects production env files, propagates child failures,
and removes development proxy replay/HMR handling. All original assertions
remain; cancellation/no-RPC and action-response/redirect checks were added.
Final local staff browser 5/5; harness/proxy Node 8/8; full Node 1,141 pass/1 skip;
Vitest 91 files/477 pass; typecheck 6/6; standard main/admin builds 2/2. New remote
checks must be read from the next commit. No production/application authorization
change, provider mutation, native/store build or merge was performed. All other
unchecked Phase 1 scope, production migration prerequisites and Phase 2 remain.


Batch-7 post-push: at `c3ed6ac4`, browser `52084477517` passed (90 public + 5 staff),
along with CI verify, Mobile quality and Production audit. A new CodeQL high
alert on TLS validation bypass in the proxy unit test was addressed by trusting
only its generated CA and asserting the untrusted connection fails. Final full
suite after that correction remains Node 1,141 pass/1 skip and Vitest 477 pass;
the follow-up commit needs its own remote CodeQL/check verification. No exclusion
or dismissal was used; historical HIBP semantic review remains separate.

The first TLS follow-up cleared the bypass finding but CodeQL comparison flagged
CA file data in request options. Trust is now explicitly scoped to a private
HTTPS Agent (no file-based application request data), retaining no-CA rejection.
Targeted 8/8 and full 1,141 Node + 477 Vitest pass again; the new remote security
comparison remains required. No scanner exclusion or production TLS change.


### Batch 8 — bounded mobile transport and uncertain writes

See [PHASE1_BATCH8_REPORT.md](PHASE1_BATCH8_REPORT.md). PR #471 was merged with
explicit approval as `dd98e669`; its main CI, browser, mobile quality and production
audit subsequently passed. No blanket merge or production-write authorization
was inferred for this continuation.

Four native HTTP regressions failed before repair. JSON body/header waits now
share an attempt deadline; uncooperative native promises cannot keep the caller
waiting forever. Only GET can retry (two extra attempts maximum); writes do not
automatically repeat, and an unconfirmed dispatched write has an explicit
uncertain-result error. Shared query retry and the website admin-action fallback
do not silently requeue it. Streaming cancellation links/readers are released.
Existing origin, credentials omission and server authorization remain unchanged.

Executed: 45 focused tests; full Node 1,141 pass/1 skip/0 fail; Vitest 94 files /
522 pass; typecheck 6/6; main/admin builds 2/2; offline Android JS/Hermes export
and bundled Expo compatibility pass. JS export is not a native binary or release.
The report identifies remaining queue replay/idempotency, validation/capacity and
persistence-confirmation gaps: **safe queues are not complete**. Production RPC/
ledger prerequisites remain unresolved by this work. All other unchecked Phase 1
items and all Phase 2 scope remain active; no production mutation/release/merge.


### Batch 9 — owner-requested live-only video and direct map tools

[PHASE1_BATCH9_REPORT.md](PHASE1_BATCH9_REPORT.md) supersedes earlier recording,
replay and map starter-card requirements. Live preparation is recording-off;
recording upload/publishing and recorded-media surfaces are retired on web/native.
Old bookmarks redirect. Staff/viewer share portrait/landscape fullscreen and 90°
rotation; native inline video pages have equivalent controls with explicit support
fallbacks. Actual native orientation/live-stream sessions remain device gates.

The map starts without prefilled question lists. Direct point/coordinate selection,
explicit route destinations, local named saved places, coordinate sharing, map
fullscreen and route clearing make the website usable without an assistant call.
Nearby services are behind a tool; legitimate conversation history is not erased.

Verified: Node 1,143 pass/1 skip; Vitest 98 files/557 pass; typecheck 6/6; builds 2/2;
offline Android JS/Hermes export; 35 focused new tests and 2 isolated database/source
contracts. Targeted rendered checks passed for map tools (five widths), the 320px
composer, and staff/viewer fullscreen/rotation (each with five-width overflow checks).
The full local browser suite was not rerun. An audited Expo CLI dependency was
updated to its patched version; final audit reported no known vulnerabilities.

**Existing recording deletion is not complete on production.** The tested migration
withdraws public media and retains private provider-cleanup identifiers; it is
unapplied. Provider files, copied media URLs and old device downloads were not
purged. No production mutation, app binary/release, deployment or merge occurred.
Broader Phase 1 and all Phase 2 gates remain open.

## Phase 1 batch 10 — viewing minutes and public-support spam

See [PHASE1_BATCH10_REPORT.md](PHASE1_BATCH10_REPORT.md). Repository fixes remove
native Home autoplay, release hidden/paused WHEP delivery and pending negotiations,
and bind Watch intent to the broadcast. Public enquiry/open/recovery actions now
require server-verified Turnstile, cap recipients across networks and avoid the
duplicate acknowledgement. Authenticated native support has a tested forward
migration for serialized ticket limits and bounded replies; it is **not applied**.

Local evidence: Node 1,145 pass/1 skip/0 fail; Vitest 104 files/607 pass;
typecheck 6/6; web/admin build 2/2; Android offline JS/Hermes export passed.
Turnstile keys/canonical hostname, external widget/mail checks, migration approval,
remote CI/security review and approved web/native rollout remain gates. No exact
invoice usage attribution, production deployment/provider change or native
release is claimed. The prior CodeQL regex findings have source fixes pending a
new remote result. Both phases remain incomplete.
