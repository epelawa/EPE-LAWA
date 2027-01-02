# Urgent batch — operations, navigation, media and first delivery

## Current reconciliation

U1–U11 source is merged through #474, with managed content/account and tour/admin
extensions merged in #476/#477. The acceptance checkboxes below are requirements,
not claims that all corresponding source is absent. See the
[individual request ledger](REQUEST_RECONCILIATION.md) for the confirmed Ably map
rename and the [current checklist](REMAINING_WORK.md) for rollout and remaining scope.

## Status and authorization boundary

The owner has now requested implementation of the combined urgent batch U1–U11
on `arena/7d478f83-epe-lawa`, superseding the earlier planning-only boundary for
these items. Source implementation and verification are now recorded in
[URGENT_IMPLEMENTATION.md](URGENT_IMPLEMENTATION.md). The checklists below retain
full acceptance criteria; they are not blanket completion claims. No
production settings, permissions, jobs, deployments, cache services, monitoring
integrations or destructive cleanup were changed in production by this work. Paid-service
setup, production mutations/deletion and native/store rollout need their explicit
operational approvals and verification.

Keep existing production-activation/security blockers urgent in parallel. Promote
first-delivery What's New (U10) and Itan PDF Stage A (U11) into this same batch;
full managed release history and optional PDF extraction/OCR remain later scope.
Preserve all other remaining work.

The separately authorized Weather-page copy cleanup is complete in source and is
not part of U1–U11. See [REMAINING_WORK.md](REMAINING_WORK.md) for its checks,
pending native rollout and the consolidated backlog. U7–U11 are product/media
work, not an established cause of reported server usage/errors.

## Evidence reviewed

### User-reported dashboard numbers

- 2,616 total requests, 93.6% success, displayed for the last 60 minutes.
- Postgres 1,059; warnings 0; errors 83.
- Vercel Fluid usage displayed as 2 h 4 m, with the precise metric label and its
  selected period not supplied.

2,616/hour is approximately 43.6/minute or 0.73/second. This is a request count,
not a count of people. The panels can have different scopes, aggregation rules
and denominators: do not assume 83 equals every unsuccessful API request or that
1,059 Postgres events are 1,059 distinct user queries. A 93.6% success rate does
not by itself diagnose a database failure, compromise or runaway process.

Fluid is aggregated resource usage, not time spent by a human using the app.
Obtain the exact metric (for example active CPU versus another duration/resource
measure), environment and time window before converting the display into a
cost/rate claim. Do not assume it covers the same hour as the database panel.

### Attached database export

`supabase_logs.json` contains **22 Postgres events spanning about 57 seconds**, not
a complete hour or all 83 reported errors:

- **7 errors:** SQLSTATE `42501`, `permission denied for table news_ticker`.
- **15 other events:** successful/informational connection/disconnection,
  checkpoint and scheduled-job entries. These are not 15 user sessions or queries.
- Job entries include `push_radio_tick`, `live_sweep_dispatch` together with
  `public_refresh_tick`, and `member_push_tick`. The export proves executions in
  its own window, not their full costs, useful work or current full schedules.
- The exported errors do not identify the request/role responsible. No member
  content, secrets or full raw log export is copied into the repository.

### Read-only production metadata and source findings

- A metadata-only permission query confirmed that `anon` can SELECT `id` and
  `created_at` on `public.news_ticker`, but **cannot SELECT `active`**.
  `authenticated` and `service_role` have table SELECT.
- The public server snapshot deliberately uses an anonymous client and filters
  `.eq("active", true)`; website/mobile ticker readers also use that filter.
  This is a concrete anonymous-read permission/query mismatch and a strong
  candidate for the repeated ticker failures. It does not attribute every
  exported error or all dashboard traffic to that path.
- Column-restricted anonymous access is intentional. Repair the public-read
  contract with minimum privileges and preserve RLS, drafts and staff-only writes;
  do not grant broad table access to silence logs. Verify the query under the
  actual anonymous/authenticated roles and test unauthorized reads/writes.
- Source has existing Next/CDN public-page caching, client snapshots and an
  edge-cached Live endpoint. **No active Redis integration was found in the
  inspected application source/dependencies.** A provisioned but unused external
  Redis instance or deployment-specific credentials were not ruled out.
- Existing Admin has App problems, audit Logs and Cron Jobs surfaces. These are
  not comprehensive database/provider runtime log ingestion.
- No Sentry application integration was found in the inspected source. The Sentry
  connector lookup reported unsupported; future SDK/provider integration remains
  possible with appropriate project setup. Nothing was installed/configured.
- Supabase's connected tools provide metadata/SQL access, not a complete provider
  request-log feed. Vercel's connected tools provide deployments/build events,
  not the required full runtime usage/Fluid analytics. No secret values were read.

## U1 — attribute traffic/errors and fix the ticker contract

- [ ] Obtain matching-window API access logs, database errors, job histories and
      Vercel per-route usage. Record timezone, environment and exact panel units.
- [ ] Identify top paths/RPCs, statuses/error codes, job names, repeat intervals,
      normalized query fingerprints and affected releases without exporting PII.
      Separate expected permission denials and routine platform events from bugs.
- [ ] Diagnose and minimally repair the confirmed ticker privilege/query mismatch;
      do not weaken authorization, RLS or log assertions to improve the chart.
      Test anonymous published reads, expiry, denied writes and staff behavior.
- [ ] Check whether one failed source is silently presented as an empty successful
      snapshot; plan honest partial/unavailable diagnostics without leaking data.
- [ ] Attribute user versus crawler/bot, open tab, service worker, reconnect/retry,
      health check, cron and test traffic where evidence permits. Missing human
      use does not mean no server requests.
- [ ] Include our production-audit CI runs in attribution: the workflow performs
      real read-only website visits on PR/main/scheduled triggers. Keep extensive
      UI tests on synthetic/local data; review a small production smoke plus an
      appropriately scheduled full production sweep to avoid redundant live load.
      Do not disable security/authorization assertions or hide real failures.
- [ ] Set a measured idle baseline after fixes; compare successful functionality,
      errors, requests, CPU/memory and cost over matching periods. Do not promise
      zero idle traffic or a percentage saving before measurement.

## U2 — reduce unnecessary database and Vercel work

- [ ] Inventory enabled cron/refresh/push/retention/backup/AI jobs and their idle
      fast paths. Avoid duplicate schedules and website calls when there is no
      pending work, while preserving timely notifications, safety sweeps and backups.
- [ ] Review visible/hidden tab polling, reconnect loops, retry budgets, stale
      clients, health checks, cache-busting and duplicate parallel reads.
- [ ] Profile top-cost routes: database wait versus CPU, serialization, image/PDF
      processing, external provider calls and request fan-out. Bound workloads;
      do not change security checks to improve latency or reduce invocation counts.
- [ ] Measure existing CDN/Next cache hit rates and revalidation frequency before
      adding a second cache. Trace why eligible public reads miss the cache.
- [ ] Set provider-supported alerts and spend/usage thresholds. Monitoring must
      itself have a bounded request/logging budget. Do not assume alerts are caps.

## U3 — website Sentry (source merged; provider activation/acceptance open)

- [ ] Configure the correct project/environment/release ownership and retention.
      Capture browser and server-side unhandled exceptions plus selected route/
      action failures; preserve the existing reporting path during rollout.
- [ ] Upload source maps securely and identify deployments/releases so stack traces
      are actionable. Keep upload/auth tokens server/build-only; no privileged
      provider token in browser code or native bundles.
- [ ] Redact credentials, cookies, auth headers, query tokens, passwords, member
      messages and form bodies. Default to no unnecessary user identifiers.
- [ ] Start with errors and conservative sampled performance tracing. Session
      replay off by default; evaluate consent/privacy and cost before enabling it.
      Group repeats and cap floods without losing critical incident evidence.
- [ ] Verify source maps, handled/unhandled failures, sampling, ingestion outages
      and separation of production/preview/local noise. Alert on significant new
      regressions rather than sending one email per repeated error.
- [ ] Optional native JavaScript error forwarding is implemented behind
      `EXPO_PUBLIC_SENTRY_DSN`; it reuses the scrubbed app-problem reports and
      disables native crash handling, automatic global handlers, breadcrumbs,
      replay and performance collection. Configure a separate native DSN and
      verify redacted delivery before any native build. Native crash SDK coverage
      remains a separate later decision; no native binary integration is claimed.

## U4 — measure and integrate Redis where it helps

- [ ] Verify actual provisioning, region, secrets configuration and runtime cache
      hits; source/deployment variable presence alone does not prove useful caching.
- [ ] Choose a justified managed Redis budget and representative public read path;
      define a measurable before/after target and bounded network deadlines.
- [ ] Reuse the public-data cache contract in [RESILIENCE.md](RESILIENCE.md):
      published public projections only, bounded keys/TTLs/staleness, withdrawal/
      expiry invalidation, request coalescing and safe database fallback.
- [ ] Never shared-cache sessions, private account/admin content, tokens, drafts or
      permission decisions. Avoid stampedes on flush/outage; bound fallback load.
- [ ] Redis is not a fix for bad permissions, write loops, every log, every billable
      request or a sole-origin outage. Account for Redis costs and failure modes.

## U5 — unified Admin Operations / Health & Errors

**Recommendation:** extend and connect the existing admin surfaces instead of
building another dashboard or treating audit activity as runtime error coverage.

- [ ] Aggregate sanitized application errors from website/native clients, website
      server actions/API routes, scheduled jobs and external integrations.
- [ ] Add Sentry issue summaries/deep links, relevant database errors and approved
      Vercel runtime/deployment signals using supported server-side APIs, drains or
      webhooks. Evaluate Cloudflare delivery/cost signals where available too.
      Provider access, plan limits, retention and ingestion rights must be verified.
- [ ] Show source, severity/code, first/last seen, occurrence count, affected
      route/release/platform, correlation ID, safe developer context and known
      remediation/runbook links. Distinguish confirmed causes from suggestions.
- [ ] Track new/acknowledged/investigating/resolved/regressed issues, responsible
      owner, notes and validation evidence. Archive/resolve is not a bug repair.
- [ ] Show error/cost/cache trends and job failures, not just individual records.
      Deduplicate and page/retain data; avoid copying every provider success log
      or using constant browser polling to recreate a monitoring bill.
- [ ] Add ingestion heartbeat/lag/gap states. An unavailable/unconnected source is
      **Unknown / unavailable**, never "everything healthy" or zero errors.
- [ ] Scope staff access by capability; sensitive exports/recovery require stronger
      approval. Verify signatures/deduplication for inbound events and rate-limit
      ingestion. Log a sink failure independently without recursively writing a
      database-error flood into the same failing database.
- [ ] Keep provider credentials server-only and maintain separate operator audit
      history. An admin page cannot expose literally every provider-internal event
      or know every fix; link to authorized source systems for deeper diagnosis.

## U6 — website/app optimization and recovery controls

**Recommendation:** offer **Run diagnostics** first, then named, bounded recovery
steps with confirmation. Do not promise one button repairs arbitrary bugs.

- [ ] Website operations: cache/queue/job/provider diagnostics, targeted approved
      public-cache refresh/invalidation with warming and stampede protection,
      read-only health rechecks and evidence-linked maintenance runbooks.
- [ ] App troubleshooting: refresh eligible data, clear only recreatable temporary
      cache, reset safe view state and re-establish eligible connections. Actions
      run on that device with appropriate consent; Admin cannot instantly clear
      every installed/offline app or change a binary remotely.
- [ ] Preserve unsent messages, pending/uncertain writes, drafts, downloaded PDFs,
      saved articles, user files, auth/encryption keys and account state by default.
      No blind retry/replay of non-idempotent writes or arbitrary SQL execution.
- [ ] Offer a preview of affected data/scope, prerequisites and expected effects;
      confirm changes, bound runtime, prevent concurrent duplicate operations and
      show honest progress, failures and before/after diagnostic results.
- [ ] Audit who initiated each server-side action. Keep evidence and issue history;
      clearing the error list is not optimization or proof the problem is fixed.
- [ ] Keep destructive reset/deletion, permission changes, key rotation, deployment
      rollback and production migrations in separate explicit approval workflows.
      A code/schema/provider bug may still require a reviewed fix and release.

## U7 — reference-led mobile bottom navigation

**Owner request:** urgent implementation scope, not yet implemented. Visual
reference: attached `Screenshot_20261231-212603.png`. Follow its floating elongated
rounded pill, evenly spaced icon-over-label tabs, inset rounded active capsule
and separate circular action. Use the app's real destinations and brand palette,
not the reference's Notes/Calendar/Tasks content or an unrelated create action.

- [ ] Replace the current pulling interaction with natural, smooth horizontal
      scrolling of the tab strip when needed. Keep scrolling separate from tab
      activation: a drag must not accidentally navigate. Taps stay reliable, and
      the selected tab scrolls into view without jumps or fighting the finger.
- [ ] Give each tab a distinct active colour using approved brand/semantic rules;
      animate the active capsule and icon/label state smoothly without layout
      shifts. Keep inactive tabs restrained, contrast accessible and selection
      understandable without colour alone. Respect reduced-motion preferences.
- [ ] Preserve existing Customize ordering, visible-tab choices and saved
      preferences. More continues to open consolidated/hidden destinations; the
      reference's circular action must not replace this with an unrelated plus
      function. Preserve Me/account access and existing navigation destinations.
- [ ] Size the pill to the chosen visible-tab count and available width. Fewer
      tabs should yield a shorter, balanced pill, not a full-width bar of empty
      gaps. More tabs should scroll without clipping labels or squeezing touch
      targets below 44 by 44 points. Keep the separate circular action visually
      balanced and its purpose clearly labelled for accessibility.
- [ ] Keep bottom safe-area/keyboard clearance, screen-content insets and existing
      tablet/landscape adaptations functional. Do not cover content or break map,
      media, journey and nested horizontal gestures or existing gesture settings.
      Audit tab-strip scrolling separately from full-page section swiping rather
      than silently removing unrelated navigation behavior.
- [ ] Verify every supported tab count/order and More-only destination, selection
      via More/deep links, preference reload, rapid taps, interrupted animations,
      long labels/font scaling, narrow screens and portrait/landscape layouts.
      Test screen-reader selected state, focus and reduced motion. Measure scrolling
      and active-tab transitions on real Android/iOS devices; do not claim smooth
      device performance from source or mocked tests alone.
- [ ] Review the rendered result against the supplied reference before acceptance;
      include release-note eligibility and an explicitly approved native build in
      rollout. Historical bottom-highlight repair does not complete this redesign.

## U8 — admin-uploaded images in push notifications

- [ ] Extend the existing staff notification/broadcast workflow: upload or select a
      managed image, preview, replace/remove it, then send/schedule with the image.
      Enforce staff capabilities server-side; reuse storage/media conventions.
- [ ] Validate actual supported image type, dimensions/size and safe delivery URLs;
      no privileged storage credentials or arbitrary remote-fetch endpoint in clients.
- [ ] Audit existing image-capable push senders before adding a second pipeline.
      Preserve the image through stored records, queues, retries, browser/mobile
      payloads and user-facing inbox/detail views. Respect opt-in/audience settings.
- [ ] Use platform-supported rich-notification behavior with text-only fallback;
      do not promise identical lock-screen images on all browsers or native builds.
      Identify any required native extension/configuration and release gate.
- [ ] Register notification image references before send/schedule. Protect queued,
      scheduled and retained sent/inbox images from U9 deletion while needed.
- [ ] Test authorized/denied upload, invalid images, preview/removal, scheduled and
      immediate delivery, retries, rendering/fallback and approved device/browser
      acceptance. Do not send real users test notifications.

## U9 — five-hour unused-image expiry and automatic deletion

**Owner request:** unused images expire and auto-delete after five hours. Images
normally live in object storage with database metadata; implement both sides,
not just removal of a database row. Existing cleanup has a documented 24-hour
safety window; do not blindly replace it globally without a reference audit.

- [ ] Define and confirm eligibility, legacy-image handling and when the five-hour
      unused interval starts before enabling destructive automation. Recommended:
      track continuous verified-unreferenced time, reset it when reused, and avoid
      immediate historical deletion based only on an old upload timestamp.
- [ ] Inventory all image consumers: draft/published/archived content, inline body
      images, covers, profiles, listings, reusable media, scheduled/queued/sent
      notifications, update records and any other retained references. Metadata
      absence alone and a failed/incomplete reference scan never prove unused.
- [ ] Protect uploads/in-progress editing and reserved attachments. Recheck usage
      immediately before deletion and coordinate attachment/deletion with a safe
      atomic claim/fence so concurrent reuse cannot create broken content.
- [ ] Use bounded scheduled batches, authenticated worker access, idempotent retries,
      progress/failure logs and dry-run inventory. Delete the eligible object and
      clean metadata only with verified outcome; preserve failure/retry evidence.
      Exclude unrelated files, backups, keys and user-device downloads.
- [ ] Distinguish eligibility at five hours from actual removal on the next worker
      run; document scheduling precision and expiry behavior. Do not introduce
      costly high-frequency scans or make false exact-to-the-second guarantees.
- [ ] Test five-hour boundaries, new/reused/legacy images, all protected references,
      scan outages, overlapping workers, object-store failures and attachment races
      in isolation. Production enablement/deletion remains a separate approval.

## U10 — urgent What's New first delivery

This promotes the first release-note delivery and ongoing upkeep, not the entire
later admin-managed history programme. Reuse the current release-note experience.

- [ ] Audit and update useful release notes for actual approved changes with a
      clear title, short description/category, real release date and platform/
      version eligibility. Draft pending features; do not announce availability
      before activation/native release. Omit private security/moderation details.
- [ ] Preserve dated history, eligible links and existing dismissal/read behavior,
      offline fallback and splash/unlock/one-overlay rules. Avoid repeated popups.
- [ ] Verify eligibility, history, links, offline/reopen and dismissal behavior;
      include a release-note review with each approved user-visible release.
- [ ] Keep the full shared admin-managed history, publication workflows, categories
      and account-synced read state in the later managed scope unless separately
      promoted; first-delivery completion does not complete that larger feature.

## U11 — urgent Itan Ilu Mi first delivery (PDF Stage A)

- [ ] Deliver the original-document workflow already detailed in
      [REMAINING_WORK.md](REMAINING_WORK.md): authorized staff upload/attachment,
      source/rights metadata, safe PDF validation/storage, protected drafts and
      defined replace/unpublish/deletion behavior using existing conventions.
- [ ] Website/app readers can view/open the original PDF and explicitly download
      using supported system/browser flows, with honest progress/failure/fallback
      states. Do not prefetch whole PDFs or claim arbitrary device save paths.
- [ ] Verify access permissions, corrupt/oversized documents, upload failures,
      poor connections, narrow screens and supported real-device behavior.
- [ ] Extraction into drafts and scanned-document OCR remain optional Stage B
      after Stage A acceptance; neither is needed to preserve/read/download the
      approved original. No automatic publication or perfect extraction promise.

## Acceptance / execution order

1. Attribute and fix the confirmed ticker path; establish comparable idle/cost data.
2. Review duplicate/idle jobs and retry/cache behavior; measure improvement.
3. Add privacy-safe website Sentry and an actionable, bounded admin incident view.
4. Integrate measured public Redis caching and remaining provider signals.
5. Add diagnostics-led website/app recovery controls, then test their boundaries.
6. Deliver U7 reference-led navigation with real-device/customization acceptance.
7. Deliver U8 image upload and notification delivery; audit/protect image references
   before U9 cleanup, then verify the five-hour worker with isolated dry runs.
8. Deliver U10 first release-note update and U11 original PDF workflow in this same
   coordinated urgent batch; keep full managed history and extraction/OCR later.

Existing security/configuration/migration blockers remain urgent in parallel.
Do not erase evidence, switch off essential safety jobs or delete data merely to
make usage/error charts appear lower. Implementation is requested; external setup,
production changes/deletion and native rollout are not implied completed or approved.
