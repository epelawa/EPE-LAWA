# Remaining work — canonical checklist after PR #477

Status reconciled against base `4cb8e6d` and GitHub run metadata. Neither overall Phase 1 nor Phase 2 is complete.
This list separates unfinished source work from rollout, provider approval and
real-device acceptance. A merged implementation is not an activated feature.

## Latest repository reconciliation — after PR #477

Active branch: `arena/40e225f9-epe-lawa`, base
`4cb8e6ddcfec70c6fb7fe7d0ff870ec98e16cd1f` (merged PR #477).
PRs #476 and #477 are both merged. Their managed-content, upload, account controls,
tour progress, admin Live icon/End confirmation and admin Sentry source must not
be described as unmerged. Merged source does not establish rollout or full scope.

**Read the [request-by-request reconciliation](REQUEST_RECONCILIATION.md).** It
restores individual requests omitted or obscured by the previous summary,
including the **map name change**, account self-deletion, owner metric reset,
managed-media cleanup and startup/loading/overlay refinements. It distinguishes
recoverable recorded requests from details missing from the available chat history.

- [x] **Ably map rename source:** the owner confirmed **Ably** as the display name.
      Current source uses Ably across web/mobile navigation, headings, entry points,
      accessibility/share/help/tour/admin copy, metadata, release notes and knowledge
      prompts. Existing `/map` and `/map-ai` routes, deep links, stored history and
      preferences, and the unrelated Ably realtime integration are preserved.
      **Still open:** rendered browser/device acceptance and production rollout.
- [ ] **Account and owner-reset acceptance:** #476 added member self-deletion,
      privacy/Play information and owner-only analytics/legacy paid-order reset.
      Reconcile their SQL and verify permissions, scope, protection, retention and
      rollback in isolation. Do not test by deleting real accounts or records;
      do not reintroduce selling/payments.
- [ ] **Startup/dashboard/overlay acceptance:** #476 source changes still require
      cold/warm-start, splash/unlock/loading, navigation, update/notification/tour/
      What's New ordering, accessibility and physical-device review.
- [ ] **Web guided-tour acceptance:** #477 adds native CoachTour progress and managed
      tour integration. The current source adds a web player with start, resume,
      replay, back, next, finish and skip, local progress and signed-in synchronization.
      Browser/device interruption, version-change, missing-target, account-scoped
      progress and rollout checks remain before calling tours finished on both platforms.

Historical #477 local verification is recorded in its PR: six typechecks, two
builds, Node 1170 passed/1 skipped, Vitest 778, browser public 105/staff 6. Not rerun
by this documentation recheck. Current-main CI `53253998747`, browser `53253998773`
and mobile quality `53253998820` passed. **Production audit
[53253998800](https://github.com/epelawa/EPE-LAWA/actions/runs/53253998800) failed**
at the read-only audit step; this latest failure's cause has not been diagnosed.
Earlier failure evidence is not proof of the latest failure's cause.

Android production run
[53243224981](https://github.com/epelawa/EPE-LAWA/actions/runs/53243224981)
passed a signed APK/AAB build and GitHub artifact uploads on #476 merge `c5d01e8`.
That predates #477; it is not evidence of installation, physical-device acceptance
or Google Play publication. The workflow's “Google Play” upload step uses
`actions/upload-artifact`. No new build/deploy or production mutation was initiated
by this recheck.

## Environment and logging audit

The names-only [Vercel environment audit](VERCEL_ENV_AUDIT.md) records the 2027-01-02
metadata comparison. The saved audit found no Sentry keys; admin Sentry source is
now merged in PR #477, but provider setup and redacted ingestion verification remain
owner gates. GitHub Actions variable/secret metadata could not be read because the
integration received `403 Resource not accessible by integration`.

## Current branch, merge and verification

- [PR #475](https://github.com/epelawa/EPE-LAWA/pull/475) is **MERGED** at
  `6773598f5dca4096afe02603103a6bb8f8b33e7d`. Current work stays on
  `arena/40e225f9-epe-lawa`; older delivery branches are historical.
- [PR #476](https://github.com/epelawa/EPE-LAWA/pull/476) is **MERGED** at
  `c5d01e81099827a2c6edef346fd0e6c58414ba3e`. Its Vercel check was left pending
  when it was merged at the owner's request; that is not deployment evidence.
- [PR #474](https://github.com/epelawa/EPE-LAWA/pull/474) is also **MERGED** at
  `b897e508740bc2fe58d5b82dc34de38740b2ad79`. It delivered U1–U11 source, the
  browser-gate repair, queue/snapshot/recovery safety, durable decision receipts
  and language-scoped answer caching. Batches 1–10 were previously merged through
  PRs #470, #471 and #472.
- Tested PR head `37adec57fddd43d3b2c9e20c23e315f3efc8df79`: **1923 local tests
  passed / 1 skipped**, six typechecks, both web/admin builds, Android JS export;
  remote CI/CodeQL/mobile/production audit passed, plus **102 public + 6 staff
  browser tests**. These are completed historical checks, not fresh device tests.
- **Historical post-#474 main:** [CI passed](https://github.com/epelawa/EPE-LAWA/actions/runs/53220171210),
  [mobile passed](https://github.com/epelawa/EPE-LAWA/actions/runs/53220171211),
  [browser smoke passed](https://github.com/epelawa/EPE-LAWA/actions/runs/53220171215).
  **[Production audit failed](https://github.com/epelawa/EPE-LAWA/actions/runs/53220171203)**
  at the read-only audit step. The retrieved log records **3 failed, 3 flaky,
  2 skipped and 235 passed**. Failed routes included `/support` at 1440px and
  `/terms` at 360/390px; errors included cached `404 text/plain` Next.js chunks
  associated with old and new deployment IDs. Deployment skew is suspected, not
  proven. Investigate, repair if necessary and rerun with approval.
- The PR's Vercel preview status remained pending, not passed. Automatic `arena/*`
  previews are disabled by repository policy. Vercel aliases for `epelawa.com` and
  `www.epelawa.com` were separately confirmed to point to the READY `b897e50`
  deployment; the later docs-only deployment was canceled. Live read-only smoke
  checks remain open.
- No production migrations, destructive activation, test emails or native/store
  distribution were performed by this work. Production/provider state has not
  been re-audited merely by editing this checklist. Standing merge authorization
  does not authorize destructive activation, production SQL or native releases.

Evidence: [urgent source/rollout](URGENT_IMPLEMENTATION.md),
[browser harness](BROWSER_GATE_REPAIR.md), [queue safety](PHASE1_QUEUE_SAFETY.md),
[snapshot/recovery](PHASE1_SNAPSHOT_RECOVERY.md),
[decision receipts/languages](PHASE1_DECISION_RECEIPTS_LANGUAGE.md).

## 1. Immediate production and activation gates

- [ ] **Post-merge production audit:** inspect failure evidence, distinguish an
      application defect from deployment/provider/test conditions, fix the
      confirmed cause and obtain stable passing live evidence. The latest current-base
      audit `53253998800` failed; earlier #475 audit passes do not supersede it.
- [ ] **Deployed revision/live smoke:** the earlier saved audit found aliases on
      READY `b897e50`; refresh the actual current deployed SHA/aliases and run
      live read-only smoke checks. That historical result is not current deployment proof. Merge, CI
      builds and disabled preview status do not establish a successful production deployment.
- [ ] **Migration reconciliation:** compare the production ledger with reviewed
      source; test fresh/upgrade paths in an authorized disposable environment.
      Review/apply approved outstanding migrations, not the whole directory.
      Include earlier error delivery, atomic storage jobs, live-only recordings,
      authenticated support/chat/source/radio guards. Drain storage workers before
      the atomic-job rollout.
- [ ] **Sixteen repo migration files newer than the saved ledger head:** the
      earlier live audit recorded head `20270205093000`; the current source adds
      five more files beyond the eleven recorded then. Live application status
      has not been refreshed;
      review/reconcile each individually rather than bulk-applying:
      `20270206090000`, `20270206091000`, `20270206092000`, `20270207090000`,
      `20270208090000`, `20270208091000`, `20270208092000`, `20270208093000`,
      `20270208094000`, `20270208095000`, `20270209090000`, `20270210090000`,
      `20270210091000`, `20270210092000`, `20270210093000`, `20270210094000`. The
      last five cover managed content/uploads, metric reset, member self-deletion
      and managed-media cleanup. At the earlier audit the ticker column grant
      and staff queue receipt table were confirmed absent; other per-file schema
      effects still require review.
- [ ] **Turnstile/form controls:** verify site/server keys, canonical hostname,
      CSP and existing rate-limit secret; test success/refusal/expiry/retry in
      isolation. Actual mailbox receipt needs an explicitly authorized recipient
      and send; do not send test email under a documentation or read-only audit.
- [ ] **Privacy content:** check whether admin-edited legal content overrides the
      updated fallback; review the effective published wording.
- [ ] **Cloudflare invoice/playback:** reconcile full invoice and delivery windows,
      shows/previews/downloads/recordings/simulcast; establish supported usage
      alerts/budgets, without promising a hard spending cap.
- [ ] **Existing recordings:** inventory and complete the separately approved
      withdrawal/permanent provider purge, preserving cleanup IDs until deletion
      is verified. Removal of recording controls/Past Shows UI is delivered source,
      not proof that stored recordings or legacy device copies are gone.
- [ ] **Managed-media schedule:** configure an authorized schedule for
      `/api/cron/managed-media-expiry`; it defaults to dry run. Enable destructive
      cleanup only after reference/inventory review and explicit approval, then
      verify R2 deletion and metadata completion. The database cron only marks
      expiry; it does not delete R2 objects.
- [ ] **Native rollout:** a signed #476 Android build exists (see above), not current
      installed-device or store-release acceptance. Verify current-source artifacts,
      physical devices and separately authorized distribution; old installed apps
      retain old behavior. JavaScript exports alone are not device verification.

## 2. Phase 1 — unfinished source and reliability/security acceptance

- [ ] **Credential incident:** verify Google/Firebase key/API/application
      restrictions, usage/billing/audit review, coordinated replacement/revocation,
      authorized alert closure and repository/collaborator/artifact/history-access
      decisions. No rotation/history rewrite is established. Preserve incident
      evidence; do not mark an alert resolved because a tracked file was removed.
      See [SECURITY_INCIDENT.md](SECURITY_INCIDENT.md).
- [ ] **Chunk/chat/report recovery:** verify deployment skew and old static-asset
      retention, real chunk-error recovery, chat device initialization/recovery
      and durable old-report clearing on legacy clients and actual devices.
      Clearing a report list must not suppress a new incident.
- [ ] **Queued-decision rollout:** review/apply the receipt migration, exercise real
      PostgreSQL multi-connection races/roles/rollback and native process death,
      ownership switches, lost responses, local storage capacity/failure and
      reconciliation. Atomic idempotency source covers all 11 queued database
      decisions; missing migration leaves never-dispatched work queued with no
      unsafe direct-RPC fallback. Uncertain sends are not blindly replayed.
- [ ] **Receipt lifecycle:** review retention/tombstones and backup-restore
      reconciliation before deleting receipts or resuming post-restore writes.
      A database receipt is not email delivery; exactly-once external effects
      and idempotency of every online action have not been implemented/claimed.
- [ ] **Broader offline/storage/connection work:** the current source adds a mobile
      Diagnostics connection/sync panel with real connection state, account-scoped
      pending/review counts, safe retry and session-only confirmed-sync time.
      Finish remaining storage/download controls, redacted reporting and undo where
      appropriate; reuse existing systems. Audit contextual offline answer reuse
      and state restoration. Stress-test hydration/cancellation/synchronization,
      clear/write races, backgrounding, low storage and interruption on devices;
      preserve drafts, saved stories, downloads, keys and unsent attachments.
      Snapshot/public-key/race/recovery source fixes are already merged.
- [ ] **Separate owner-only deletion workflows:** complete reviewed all-content
      versus all-backup inventories, scope-change/concurrent-write fencing,
      durable progress/failure/retry/audit and recovery guidance. Existing
      phrase-gated deletion and unused-image expiry do not complete this work.
      Do not execute production deletion as a test or combine these scopes.
- [ ] **Backup/restore:** verify the weekly job operates on main; perform an
      authorized restore exercise with integrity/role/retention/rollback evidence
      and post-backup-write reconciliation. Existing scripts/historical tests are
      not fresh operation or recovery proof.
- [ ] **Measured costs/cache:** compare equivalent Vercel/database/provider
      request/billing/idle/cron/retry windows and before/after measurements.
      Verify real Redis provisioning/runtime use, REST/Lua interoperability,
      invalidation, stampede behavior, latency/hit rate/load/outage fallback.
      The bounded public-read adapter is merged, not absent; no savings are proved.
- [ ] **Independent failover:** design and exercise secondary-origin/CDN failure
      and recovery without leaking private state or replaying uncertain writes;
      a Redis cache is not independent origin failover.
- [ ] **Auth/security/mail audit:** complete provider-wide breached-password and
      direct-auth coverage, historical semantic/RLS/capability review and public
      mail/automated follow-up budget/abuse controls. Turnstile is not proof of
      mailbox ownership or a monthly mail budget. Do not disable gates to pass CI.
- [ ] **Playback restrictions:** review copied URL/origin/hotlink controls with the
      provider. UI Watch authorization alone does not prevent external playback.
- [ ] **Native API/permissions:** finish Supabase/native dependency and permission
      review; no privileged client credentials or broad unnecessary device access.
- [ ] **Weather accuracy:** review provider/location/coordinates/freshness and
      fallback honesty. Requested Weather-page copy removal is merged; Maps and
      the Home weather card were not changed by that cleanup. “Location Info” was
      not found, so no removal of that exact heading is claimed.
- [ ] **Rendered/device/accessibility review:** web/admin/mobile visual parity;
      keyboard, screen reader, zoom/large text, reduced motion and 320px layouts;
      actual-device screenshot exports, map tools, deletion confirmations, Live
      fullscreen/rotation/portrait/landscape and navigation safe areas/gesture
      conflicts. Source geometry tests are not physical-device acceptance.
- [ ] **SEO/discovery:** finish crawlability, metadata/structured-data and accurate
      AI discovery/sitelink eligibility. Do not guarantee ranking or result layout.
- [ ] **Ably/map language acceptance:** language-scoped English/Pidgin/Yorùbá
      caching and explicit reply-language preservation are merged. Finish static
      prompt/error copy, voice selection, language-quality and broader contextual
      cache/privacy review; support additional languages only after review.
      Preserve geographical direction, chosen destinations and user choices.

## 3. U1–U11 — remaining rollout/acceptance, not missing implementations

All eleven items have merged source. Checkboxes below remain open for their
specific provider/rollout/acceptance work, not to request duplicate implementations.
Full acceptance criteria remain in [URGENT_OPERATIONS.md](URGENT_OPERATIONS.md).

| Item | What still remains |
| --- | --- |
| U1 — ticker/traffic | Approve/apply the minimal column-read repair with RLS intact; exercise the exact anonymous query in isolation and after approved rollout. Use coarse request hints honestly, not as verified identities. |
| U2 — costs | Matching metric/window labels, invoice/request attribution, jobs/idle/retry review and measured before/after results; no zero-cost promise. |
| U3 — Sentry | SDK/hooks/privacy filtering are merged. Configure/verify project, DSNs, environment/release, least-privilege tokens, retention, alerts and redacted browser/server events with actionable source maps. Native SDK scope is separate. |
| U4 — Redis | Adapter/coalescing/fenced invalidation/bounded fallback are merged. Verify provisioning and actual REST/Lua/runtime/load/hit-rate/cost behavior before activation. |
| U5 — Operations | Validate supported provider ingestion/alerts, ownership and runbooks. Surface unsupported database/Vercel/Cloudflare gaps; issue-list access is not an ingestion heartbeat or automatic repair. |
| U6 — safe recovery | Browser/native interruption, connection and offline acceptance. Preserve drafts, pending writes, permanent files, keys and other devices; no universal repair/reset claim. |
| U7 — floating navigation | Reference comparison and phone/tablet checks: tab counts/overflow, compact pill, More/customization persistence, account reachability, large text, safe areas, reduced motion, taps and scroll/pager gesture smoothness. It is implemented, not an outstanding redesign. |
| U8 — push images | Real browser/Android authorized upload-to-push/inbox delivery, text/link fallback and partial-send handling; iOS rich images need notification service-extension/native setup and acceptance. Protect scheduled/sent image references. |
| U9 — five-hour unused images | Real overlapping PostgreSQL claims/reference fences, inventory/load bounds and dry-run review. Keep cleanup disabled until separate schedule/destructive activation approval. Count five continuous hours of verified non-use, not upload age; unknown/incomplete usage is not unused. No deletion SLA is promised. |
| U10 — bundled What's New | Review useful reader-facing notes for each actual release; approve ID/date/platform/version only when available to those readers. Preserve dated history/dismissal/offline/splash/unlock behavior. Managed history source is merged in #476; actual release approval and rollout remain. |
| U11 — original Itan PDFs | Private storage/role/publication/replacement/unpublish/race/timeout checks, safe delivery/rights review and real browser/device view/download/share acceptance. Keep delivery disabled until approved. Original PDFs are preserved; extraction/OCR is separate. |

### PDF Stage A acceptance details

- [ ] Validate permissions and actual file content/limits in the deployed upload
      and worker path; structural validation is not antivirus or a complete
      hostile-parser sandbox/total-process-memory bound.
- [ ] Confirm drafts are private, rights/source metadata is recorded and public
      identity/publication is rechecked around retrieval. Decide legacy shared-URL,
      replacement/archive/removal/cache behavior without promising recall of bytes
      already delivered or explicitly saved by readers.
- [ ] Test progress, malformed/encrypted/active/corrupt/oversized documents,
      narrow screens, poor/low-data connections and viewer fallbacks. Downloads
      must require a reader action, avoid broad storage permissions and report
      cancellation/failure honestly; do not promise an arbitrary device save path.
- [ ] Preserve original attachments and no whole-PDF prefetch/automatic download.
      Only explicitly saved files may be available offline; unsaved PDFs are not.

## 4. Phase 2 — source status and remaining scope/acceptance

- [x] **Managed content source:** admin records and device uploads, safe media/
      embeds, targeting, schedule, public/web/mobile display, dismissal and
      per-member read/started state are merged through PRs #476/#477. **Still open:**
      broader consent-aware analytics, web/device replay acceptance, provider/device
      acceptance and production activation; no automatic billable playback is enabled.
- [x] **Managed What's New source:** shared admin draft/preview/publish/archive,
      media/feature links, actual dates/platform/version eligibility, public
      history and public-only offline fallback are merged through PRs #476/#477.
      **Still open:** actual release-note approval, read-state acceptance and
      rollout. Keep bundled notes useful; do not advertise unavailable changes.
- [x] **Native editable-tour source:** the existing Tour Guide now persists resume,
      replay, completed and skipped state. Managed tour records start in the same
      CoachTour and sync started/completed/skipped state through the member RPC.
      The current source also includes the web guided-tour player. **Still open:**
      account-scoped progress review, interruption/version-change/missing-target tests,
      browser/real-device acceptance and rollout.
- [x] **Featured homepage source:** secure selection/publication and accurate
      visibility are merged in PR #476; rollout and device checks remain.
- [ ] **Discovery/search/events acceptance:** managed-update search is merged in PR #476.
      The current source also adds published events to site search with safe event links.
      Supported event/calendar/share/map journeys and remaining discovery improvements
      are still open, preserving published visibility and route safety.
- [ ] **Notifications/history/profiles/preferences:** the mobile inbox and web
      dashboard now use exact account-wide unread counts, so “Mark all as read”
      includes unread items on later pages. Square/forum and news/radio topic
      switches are visible on both web and mobile. Extend the remaining surfaces,
      read history and supported user preferences without duplicate systems;
      cross-platform acceptance remains open.
- [x] **Optional private birthdays/greetings/check-ins source:** private month/day
      preferences, separate consent, owner-only message/channel controls, bounded
      delivery claims, rotating reviewed copy, token-hash unsubscribe links,
      bounce/complaint suppression and account-deletion cleanup are implemented
      on web and mobile. **Still open:** production migration, Resend and cron
      activation, an authorized test send, and browser/device acceptance. The
      channels are disabled by default; no email was sent. Fifty shared recipient
      attempts per day is at most 350 per week, not an unlimited guarantee.
- [ ] **Operational health/update flows:** supported Android/Play and appropriate
      iOS update paths; no silent arbitrary installs or forced relaunches. The
      automatic-update path now checks actual unmetered Wi-Fi and records a
      store opening only after a successful handoff; Play in-app flexible updates,
      provider health ingestion and store rollout remain open. Settings now show
      presence-only Sentry/Redis readiness, not provider health.
- [ ] **Optional PDF Stage B:** searchable-PDF extraction into an editable,
      staff-reviewed draft; preserve the original and show progress/failure.
      Scanned files/OCR require separate provider/cost/privacy/language review.
      Enforce bounded isolated input/page/time/output limits; handle tables,
      images, reading order, diacritics and layouts as review items, not guaranteed
      exact extraction. Retries must not duplicate published records; rights
      confirmation, correction and explicit staff publication are mandatory.
      Extraction failure must not remove a valid approved original PDF.

## 5. Final acceptance and release gates

- [ ] Fresh/upgrade migrations, real roles/RLS/capabilities/concurrency, retention,
      rollback and authorized recovery evidence.
- [ ] Full real-browser and Android/iOS acceptance: auth/staff journeys, 320/375/
      768/1024/1440 widths, keyboard/screen reader, zoom/large text and reduced motion.
- [ ] Security/dependency/credential, upload/document delivery, performance/capacity
      and provider/origin/cache outage/recovery exercises.
- [ ] Exact release notes, platform/version eligibility, supported update paths
      and verified production deployment/operation; retain measured evidence.
- [ ] Explicit approvals where required for production SQL/configuration,
      destructive purge/cleanup, provider setup and signed native/store distribution.
      Continue the standing verified-merge order without treating it as approval
      for those separate actions. Every new code head needs its own checks.

## Recommended continuation

Resume with the confirmed post-merge production-audit failure, read-only live smoke
checks, credential containment and migration reconciliation. Repository documentation
fixes do not authorize production SQL/configuration, destructive activation, test
email, provider changes or native/store distribution. Do not mark either phase complete
until its source and acceptance gates are met.
