# Remaining work — recommended delivery order

**Latest browser-gate repair:** [evidence and harness boundaries](BROWSER_GATE_REPAIR.md).
Local public **102/102** and staff **6/6** production-browser tests passed without
retries. Remote checks on the repair commit remain a separate merge gate. Overall
Phase 1 and Phase 2 are still open.

**Latest Phase 1 repair:** [snapshot and recovery evidence](PHASE1_SNAPSHOT_RECOVERY.md).
Public-key privacy, serialized saves/clear, late-restore cancellation, checked
snapshot storage and mutation-preserving in-place recovery are implemented.
Full local verification: **1879 passed / 1 skipped**, six typechecks, both web/admin
builds and Android JS export passed. Native behavior and current-head remote
checks are separate gates; neither overall phase is complete.

**Latest Phase 1 continuation:** [decision receipts and language-cache repair](PHASE1_DECISION_RECEIPTS_LANGUAGE.md).
All 11 queued database decisions now have an atomic receipt path and read-only
reconciliation; migration remains unapplied and uncertain work is not blindly
resent. Language-aware cache reuse is implemented/tested, not full translation
acceptance. **1923 passed / 1 skipped**, six typechecks, both web/admin builds and
Android JS export passed. The report enumerates remaining source/external gates.

## Status and scope

- Current implementation branch: `arena/7d478f83-epe-lawa`, based on merged main
  `630461a43dd3cf113690cba406af5d34fd1b0d01` (PR #472).
- Batches 1–10 are merged through PRs #470, #471 and #472. Merged implementation
  is not proof of production activation, migration application or a native release.
- PR #472's final CI, CodeQL, dependency audit, mobile quality, public/admin browser
  tests and production audit passed before merge. Do not list the repaired regex
  findings or patched dependency advisories as unresolved merge blockers.
- Neither overall phase is complete. The owner has now requested implementation
  of the combined urgent batch U1–U11; source implementations are now present.
  See [URGENT_IMPLEMENTATION.md](URGENT_IMPLEMENTATION.md) for exact coverage,
  verification and incomplete provider/browser/device/activation gates.
  The separately requested Weather-page cleanup is implemented in
  the working branch, as recorded below. No production settings, migrations,
  provider media or native app release were changed by this work.
- Production and provider items below reflect the last recorded evidence; they
  have not been rechecked merely by updating this list. Reconcile historical notes
  with current state before acting.

## Latest source batch — U1–U11

[Urgent implementation report](URGENT_IMPLEMENTATION.md): ticker repair, public
cache/attribution, website Sentry, Operations, safe recovery, navigation, push
images, dry-run expiry, bundled release history and original PDF workflows.
Unapplied migrations and disabled delivery/cleanup are deliberate rollout gates,
not proof of live fixes. Provider cost investigation and full browser/device
acceptance remain open. Preserve every other production/security/Phase 1/2 item.

## Latest completed change — Weather-page cleanup

- [x] Remove the long model/location explanation and the model-time/downloaded/
      Open-Meteo row from the mobile Weather page
      (`frontend/apps/mobile/app/weather.tsx`). Maps and the Home weather card
      remain unchanged; location controls, forecasts and saved/older-forecast and
      refresh-failure notices are retained.
- [x] Verify with `pnpm exec vitest run frontend/vitest/weather.test.ts
      frontend/vitest/weather-delivery.test.ts` — **19 tests passed across 2 files**;
      `pnpm --filter @epelawa/mobile typecheck` — **passed**;
      `git diff --check` — **passed**. The added rendered-page regressions check
      removed copy, retained controls and saved-forecast/refresh-failure notices.
- “Location Info” was not found in the inspected current source; no removal of
  that exact heading is claimed.
- [ ] Include this cleanup in the next explicitly approved native build and
      physical-device verification. Source completion is not an installed-app
      update or a verified release; review What's New eligibility at that time.

## Urgent batch — operations, navigation, push images, cleanup and first delivery

See [URGENT_OPERATIONS.md](URGENT_OPERATIONS.md) for evidence, scope and acceptance
criteria. These are urgent alongside production activation. The owner has now
requested implementation together, including first-delivery What's New and Itan
PDF scope. Production activation/deletion and native releases remain separate
approval gates; no urgent item is marked complete by this documentation update.

- [ ] **U1 — traffic/error attribution and ticker repair:** investigate unexpected
      requests and repeat failures. The attached sample has 7 `42501` ticker
      permission errors among 22 events; read-only metadata confirms anonymous
      queries filter an `active` column the anonymous role cannot SELECT. Fix the
      minimum public-read contract with RLS intact; do not grant broad access.
- [ ] **U2 — database/Vercel cost audit:** confirm matching time windows/metric
      labels, review idle cron/retry/polling behavior, CI production-audit traffic
      and cache misses, and measure before/after rather than promising zero usage.
- [ ] **U3 — website Sentry:** browser/server error capture, actionable source maps,
      environment/release tags, privacy filtering, conservative sampling and alerts.
      Not installed/configured yet; native SDK coverage is a separate decision.
- [ ] **U4 — measured Redis caching:** verify provisioning/runtime use, then add
      justified public-read caching with invalidation, stampede protection and
      bounded fallback. No active integration found in inspected application code.
- [ ] **U5 — unified Admin Operations:** extend existing App problems/Cron/Logs
      with Sentry and supported database/Vercel/provider signals, grouped incidents,
      trends, ownership, runbooks and honest ingestion-gap states. Not a promise
      that every provider-internal log is available or that every fix is automatic.
- [ ] **U6 — website/app diagnostics and safe recovery:** diagnostics first, then
      named/confirmed cache refresh, eligible connection reset and temporary-cache
      cleanup. Preserve drafts, pending writes, downloads, user files and keys;
      clearing an error list is not fixing a bug. No universal "repair everything"
      operation or silent reset of other/offline devices.
- [ ] **U7 — reference-led mobile bottom navigation:** use the supplied screenshot's
      floating rounded pill, icon-over-label tabs, inset active capsule and separate
      circular action as the layout reference, with EPE LAWA colours and a distinct
      active colour for each tab. Replace the pulling interaction with smooth
      horizontal scrolling, reliable taps and smooth active-tab reveal. Preserve
      Customize ordering/visibility and the working More menu for consolidated
      tabs; keep Me/account reachable. Fit the pill to the chosen tab count so fewer
      tabs produce a shorter, balanced bar, not stretched gaps. Keep usable touch
      targets, readable labels, safe-area clearance and reduced-motion support.
      Verify narrow screens, overflow, tab counts, persistence and real-device
      gesture smoothness. **Not implemented yet.** Full acceptance scope
      is in [URGENT_OPERATIONS.md](URGENT_OPERATIONS.md#u7--reference-led-mobile-bottom-navigation).

- [ ] **U8 — admin-uploaded push-notification images:** let authorized staff upload
      or select an image, preview it and attach it to a notification. Carry the
      image through the existing push pipeline and user-facing notification/inbox
      surfaces with text-only fallback on unsupported devices. Validate uploads,
      enforce capabilities and protect scheduled/sent notification image references.
- [ ] **U9 — automatic five-hour unused-image cleanup:** expire genuinely unused
      images after five hours and remove both stored objects and their eligible
      database metadata safely. Define/confirm the unused interval before enabling
      destructive cleanup; preserve drafts, scheduled/sent notifications, existing
      content and other live references. Use reference rechecks, bounded jobs,
      audit/retry controls and a dry-run rollout; unknown usage is not unused.
- [ ] **U10 — What's New first delivery, promoted to urgent:** update the existing
      release-note experience for meaningful approved changes with accurate
      descriptions, dates, platform/version eligibility, dated history and existing
      dismissal/offline/unlock behavior. Do not advertise unshipped features.
      The full shared admin-managed history remains a separate later scope.
- [ ] **U11 — Itan Ilu Mi first delivery (PDF Stage A), promoted to urgent:**
      authorized original PDF upload, safe storage/access, reader viewing and
      explicit download on website/app, source/rights metadata and failure/device
      tests. Preserve staff-only publishing. Optional extraction/OCR Stage B is
      not part of this urgent first delivery.

## Priority 0 — activate and verify the merged safeguards

- [ ] Verify the deployed website revision after merge and smoke-test the live site.
- [ ] Configure/verify Turnstile site and server keys, canonical hostname, CSP and
      the existing form-rate secret. Test success, refusal, expiration/retry and
      actual mailbox receipt with an authorized test recipient. Production intake
      fails closed if verification is not configured correctly.
- [ ] Reconcile the production migration ledger and review/apply or verify the
      outstanding migrations, including error delivery, atomic storage jobs,
      live-only recordings and authenticated mobile support guards. Review older
      queued chat/source/radio migrations as well; do not replay the directory.
      Drain storage workers before the atomic storage-job rollout.
- [ ] Check whether admin-edited privacy content overrides the updated fallback.
- [ ] Reconcile the Cloudflare invoice using full invoice details and delivery
      analytics; check shows, previews, recordings/downloads and simulcast outputs.
      Set supported usage alerts/budgets without claiming a hard spending cap.
- [ ] Inventory and complete the separately approved withdrawal/permanent purge of
      existing recordings. Preserve cleanup IDs until provider deletion is verified.
      Address legacy device downloads; copied files/URLs cannot simply be recalled.
- [ ] Prepare an explicitly approved native binary, physical-device verification
      and distribution. Old installed apps retain old playback behavior.

## Urgent U10 and standing release task — keep What's New current

**Recommendation:** maintain the existing release notes with each meaningful
release immediately; build the managed history separately rather than waiting
for the CMS before making the notes useful.

- [ ] Include a What's New content review in each future approved user-visible
      release: new features, useful improvements and important fixes.
- [ ] Each entry has a clear title, short plain-language explanation, category,
      actual release date and applicable platform/version. Link to the feature
      where appropriate. Omit private moderation/security details and internal
      implementation notes that do not help readers.
- [ ] Distinguish drafted/merged changes from features verified available to the
      reader. Do not announce native features to installed versions lacking them,
      or activation-dependent features before configuration/migrations are ready.
- [ ] Keep a dated history; do not replace old release dates or manufacture new
      announcements just because time has passed. Avoid repeatedly showing the
      same update after dismissal/read completion.
- [ ] Later deliver the shared admin-managed history: draft/preview/publish/archive,
      categories/media, eligibility, read state, offline fallback and existing
      splash/unlock/one-overlay behavior. Reuse existing app/admin components.

This is a standing delivery checklist, not an autonomous publishing job or a
promise that the assistant runs unattended between conversations.

## Urgent U11 — Itan Ilu Mi PDF-first delivery

**Recommendation:** first ship reliable upload, viewing and explicit download of
the original PDF. Add extraction only as a second, optional staff-reviewed workflow.
Keep the existing staff-only publishing permissions; no anonymous/member upload
path or second publishing system is implied.

### Stage A — original document upload, view and download

- [ ] Audit the current Itan editor, media/storage conventions and website/native
      detail pages before choosing the exact schema/API changes.
- [ ] Allow authorized staff to attach a PDF to an Itan record with title,
      description, author/source, language where known, cover/thumbnail if supplied
      and recorded publication rights/permission.
- [ ] Validate actual PDF content/type as well as extension; define and enforce
      file-size limits. Use safe filenames and the existing managed object-storage
      conventions rather than database blobs or Cloudflare Stream video storage.
      Review malware/embedded-content handling and define a release gate for safe
      public document delivery, not a claim that a signature check proves safety.
- [ ] Keep draft/unpublished documents inaccessible to unauthorized readers;
      enforce staff mutation permissions on the server/storage boundary. Decide
      replacement, archive, unpublish and deletion behavior for previously shared
      public URLs and caches before promising revocation.
- [ ] Show a clear Read PDF / Download PDF choice, with available size/page-count
      metadata. Use browser/system viewers where supported and a download/open
      fallback rather than promising identical inline rendering on every device.
- [ ] Downloads begin only after a reader chooses them. Use supported browser/OS
      save/share flows with honest completion/cancellation/failure feedback; do
      not request broad device-storage permission or claim an arbitrary save path.
- [ ] Preserve the original PDF when an accompanying article exists. Do not
      automatically download or prefetch whole PDFs on page arrival.
- [ ] Test upload progress, rejected/corrupt/oversized files, access rules, narrow
      screens, low-data/poor connections, downloads and supported real devices.
      An explicitly saved PDF may be readable offline; unsaved documents are not.

### Stage B — optional extraction into a draft

- [ ] Extract text from searchable PDFs into an editable Itan draft. Retain the
      original document/source link and provide extraction progress/error states.
- [ ] Identify scanned/image-only PDFs; OCR is a separate capability requiring
      provider/cost/privacy and language-quality review, not a guaranteed fallback.
- [ ] Preserve usable headings/paragraphs where possible. Treat images, tables,
      reading order, diacritics and page layouts as review items; do not promise
      exact extraction of everything or invent missing content.
- [ ] Process untrusted documents in a bounded, isolated path: explicit input/page/
      time/output limits, safe parsing, abuse limits and no execution of embedded
      actions. Retrying extraction must not create duplicate published records.
- [ ] Staff preview, correct, confirm rights and explicitly publish. Never publish
      extracted/OCR text automatically. Extraction failure must not remove an
      otherwise valid, approved original PDF or break its download workflow.

## Phase 1 — finish remaining reliability/security work

- [ ] Close the historical Firebase/Google exposure incident with actual key/API
      restrictions, usage review, coordinated replacement/revocation where needed,
      authorized alert closure and repository/history/artifact access decisions.
- [ ] Verify deployment skew/old static-asset retention and real chunk-error
      recovery; verify chat initialization/recovery and durable old-report clearing
      against real devices and legacy clients.
- [ ] Complete offline queue rollout/acceptance: source now includes durable
      database idempotency for all 11 queued decisions, uncertain-write review,
      checked bounded persistence/capacity and receipt lookup
      ([evidence](PHASE1_DECISION_RECEIPTS_LANGUAGE.md)). Apply/review the forward
      migration separately; verify real multi-connection/native behavior. This
      does not establish exactly-once email or idempotency of all online writes.
- [ ] Complete native offline hydration/cancellation/synchronization and clear/write
      stress acceptance. Snapshot race/privacy/recovery source tests now pass
      ([evidence](PHASE1_SNAPSHOT_RECOVERY.md)); finish broader storage/download
      and connection-state controls where missing.
- [ ] Build separate owner-only all-content/all-backup deletion workflows with
      inventory, fencing, audit/progress/failure controls and recovery guidance.
      These are separate from unused-file cleanup and the Live recording purge.
- [ ] Verify weekly backup operation and perform an authorized restore exercise.
- [ ] Measure Vercel cost changes. Decide/provision/integrate Redis only with a
      justified workload; independently design/test secondary-origin/CDN failover.
- [ ] Finish provider-wide breached-password/direct-auth coverage and historical
      semantic security review. Audit other public mail/automated follow-up paths;
      Turnstile admission is not proof of email ownership or a monthly mail budget.
- [ ] Review copied playback URL/origin restrictions with the provider; UI Watch
      gating alone does not prevent external playback/hotlinking.
- [ ] Finish the native API/permission audit, weather/provider/location accuracy
      checks, rendered web/admin/mobile accessibility and visual parity review.
      Verify screenshot exports, navigation motion, deletion confirmations, map
      tools and Live orientation/playback on actual devices.
- [ ] Complete SEO/crawlability/structured-data and language-aware Ably answer/cache
      improvements while preserving routing accuracy and user language choices.

## Phase 2 — managed experiences, engagement and operations

- [ ] Managed announcements/video: secure media, targeting, schedule, dismissal/
      replay and restrained analytics; no automatic billable playback by default.
- [ ] Managed What's New history and release upkeep as detailed above.
- [ ] Extend the existing Tour Guide with editable safe content, optional media,
      accurate progress/completion/replay and user-controlled contextual guidance.
- [ ] Reuse admin/media workflows and implement homepage featured-content selection.
- [ ] Extend discovery/search, events/calendar/share/map journeys, notifications,
      read history and supported profile/preferences surfaces.
- [ ] Itan Ilu Mi PDF Stage A is now urgent U11; optional Stage B remains later
      after first-delivery acceptance. Do not implement the same workflow twice.
- [ ] Optional private birthday preferences, consented greetings and controlled
      check-ins with real recipient budgets (50/day is at most 350/week).
- [ ] Operational health dashboard and supported Android/iOS update flows, not
      silent arbitrary installs or forced relaunches.

## Final acceptance and release gates

- [ ] Fresh/upgrade migration tests, roles/RLS/capabilities, rollback and retention.
- [ ] Real-device Android/iOS, real-browser, keyboard/screen-reader/zoom/320px checks.
- [ ] Security, dependency/credential checks, upload/document-delivery controls,
      performance/capacity and provider/origin/cache outage/recovery exercises.
- [ ] Exact release notes, platform/version readiness and production verification.
- [ ] Explicit approvals for production mutations, destructive purges, native/store
      builds/releases and future merges. Planning approval does not perform them.

**Recommended sequence:** activate/reconcile merged safeguards while attributing
urgent errors and cost drivers; deliver U1–U11 as the requested coordinated batch
with reviewable slices: monitoring/admin visibility and measured caching/recovery,
reference-led navigation, notification image upload/delivery and safe five-hour
unused-image cleanup, plus first-delivery What's New and Itan PDF Stage A. Protect
all new media references before enabling cleanup. Continue remaining Phase 1 work,
optional PDF extraction and broader managed Phase 2 scope, then complete release
acceptance. Track external setup, destructive activation and native rollout
separately; they are not completed by code or documentation alone.
