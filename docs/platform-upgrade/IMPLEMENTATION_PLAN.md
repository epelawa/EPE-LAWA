# EPE LAWA — platform experience upgrade

## Delivery status and boundaries

**Latest reconciliation (supersedes earlier delivery-time status):** PRs #476/#477
are merged at current base `4cb8e6d`; active branch is `arena/40e225f9-epe-lawa`.
See [the individual request ledger](REQUEST_RECONCILIATION.md), including the
omitted **map name change** (still Map/Map AI in runtime; exact target spelling
needs confirmation), account/reset/media/startup requests and web tour parity.
Current-main CI/browser/mobile passed; production audit `53253998800` failed.
There are 16 source SQL files newer than the saved ledger head; live application
status requires reconciliation. A signed #476 Android APK/AAB build passed, not
installation/store-publication acceptance. Historical baseline tables below must
not be read as current absence of managed content, update search or tour source.


**Current delivery status:** PR #474 is merged at
`b897e508740bc2fe58d5b82dc34de38740b2ad79`, and documentation PR #475 is merged at
`6773598f5dca4096afe02603103a6bb8f8b33e7d`. New work continues from `main` through
a new task branch and pull request. Neither phase is complete.
U1–U11, snapshot/queue/recovery repairs and durable receipts/language scopes
are merged source, not production/native activation. The post-merge main
production audit failed (`53220171203`); CI/mobile/browser passed. The retrieved
log shows cached Next.js chunk 404s, so deployment skew is suspected but not proven.
Vercel aliases were confirmed for the `b897e50` deployment; live smoke checks,
an audit rerun and the broader acceptance gates remain open.
See
[REMAINING_WORK.md](REMAINING_WORK.md) for the consolidated current backlog,
rollout gates and recommended order. [URGENT_IMPLEMENTATION.md](URGENT_IMPLEMENTATION.md)
records the new source and its verification/activation gaps. Scope includes
ongoing release-note upkeep plus a PDF-first Itan Ilu Mi workflow: authorized
upload, reader viewing/explicit download first; optional extraction into a
staff-reviewed draft later. Full extraction/OCR fidelity is not guaranteed, and
no automatic publication or unattended release-note publishing is implied.

**New urgent operations scope:** [URGENT_OPERATIONS.md](URGENT_OPERATIONS.md)
records the supplied request/error/Fluid metrics, a small database-log sample and
read-only confirmation of an anonymous ticker permission mismatch. Prioritize
traffic/cost attribution and minimum-privilege repair, website Sentry, measured
Redis caching, unified admin incident visibility and diagnostics-led recovery.
Do not interpret an optimization button as permission to erase data/evidence,
reset other devices, replay uncertain writes or claim arbitrary bugs are repaired.
Application source now implements these paths; provider configuration and external
cost/ingestion evidence remain separate acceptance work.

**Urgent mobile navigation addition (U7, implementation requested):** reproduce the attached
reference's floating pill/circular-action geometry with EPE LAWA destinations and
per-tab active colours. Use smooth horizontal scrolling instead of pulling;
preserve Customize, More and account access, and shrink the pill gracefully when
fewer tabs are selected. Full scope and device/accessibility acceptance are in
[URGENT_OPERATIONS.md](URGENT_OPERATIONS.md#u7--reference-led-mobile-bottom-navigation).
The new navigation source is present; screenshot/device acceptance remains open.

**Latest priority/authorization update:** the owner requested all urgent work as
one coordinated implementation batch, U1–U11. In addition to U1–U7, deliver admin
push image upload/user-side display (U8), safely verified five-hour unused-image
cleanup (U9), first-delivery What's New (U10) and Itan PDF Stage A (U11). See
[URGENT_OPERATIONS.md](URGENT_OPERATIONS.md) for acceptance and cleanup boundaries.
This supersedes earlier planning-only scope for the batch, not the explicit gates
for production changes/deletion, paid-service setup or native releases. Full managed
release history and optional PDF extraction/OCR remain later; nothing in U1–U11
is declared production-ready merely by its implementation.

**Separate implemented Weather cleanup:** removed the explanatory model/location
paragraph and model/download/provider row from the Weather page only. Retained
forecast/location behavior and saved-data warnings. Evidence: 19 weather tests and
mobile typecheck passed, recorded in
[REMAINING_WORK.md](REMAINING_WORK.md).
This does not complete the broader weather accuracy audit or native rollout.

The baseline inventory and original workstream descriptions below are historical
planning context, not a claim that their original branch or production state is
current.

**This is the saved audit baseline and phased implementation plan, not a completed platform upgrade.** Work starts from main commit `62d992d6580afcd601e2ece8467d704ed5bf1cfa` on the existing Arena feature branch. No new branch, automatic merge, production database change, DNS cutover or store build is part of this first containment change.

The security incident is the first priority; see [SECURITY_INCIDENT.md](SECURITY_INCIDENT.md). The original plan described seven workstreams; the owner subsequently approved
exactly two delivery phases, as tracked in DELIVERY_TRACKER.md. Retain those
workstreams within the two-phase structure. Ship reviewable, vertical slices, with each phase's test and permission gates satisfied before marking it complete. Do not count an editor-only interface, unused cache adapter or hardcoded update list as the requested feature.

## 1. Inspected inventory and evidence

[route-inventory.json](route-inventory.json) enumerates 108 website page entrypoints, 47 standalone admin page entrypoints and 98 mobile screen files at the base commit. Counts are source files, **not independent products/pages**: the website includes same-origin admin re-exports, and mobile includes administrative screens. Android and iOS share most source; this does not prove identical runtime behavior.

Source inspection completed for representative homepage/data readers, navigation, search, media administration, mobile tours, mobile What's New, CDN policy, service worker, workspace/dependency configuration and CI. Supabase's public-schema metadata was read without retrieving member content or modifying production. The project reported ACTIVE_HEALTHY. Vercel project metadata was retrieved but truncated; do not infer complete environment-variable configuration or Redis availability from it.

**Not yet completed:** a rendered review of every page/modal/form; authenticated browser journeys; 320px screenshots; screen-reader/keyboard/device testing; production security logs; performance measurements; comprehensive RLS audit. This inventory is the queue for that work, not evidence it passed.

### Reuse map / observed gaps

| Area | Existing implementation inspected | Gap / next action |
|---|---|---|
| Visual foundation | `frontend/packages/ui/src/{tokens.css,ui.css,forms.css}`, main `app/globals.css`, mobile `src/theme/*` | Preserve brand/logo and component conventions. Audit token/spacing/focus/contrast drift on rendered screens before broad styling edits. |
| Homepage | main `app/page.tsx`, `lib/home-data.ts`; concurrent content reads and 300-second revalidation | Review section hierarchy and non-empty display rules; distinguish unavailable data from genuinely empty collections. Do not pad sections or fabricate trending. |
| Navigation | main `lib/navigation.ts`, mobile `(tabs)` routes | Keep existing destinations. Audit discoverability of Events/help, label consistency and modal stacking; add update links only when their destinations work. |
| Announcements | No matching announcement table found in inspected public-schema metadata; broadcast/admin notification systems exist | Reuse auth/capabilities/audit/delivery, not a second notification engine. Confirm settings/RPCs before introducing the managed modal content model. |
| What's New | mobile `src/features/library/whats-new.tsx`: bundled `WHATS_NEW` and existing launch/unlock/overlay gating | Does not satisfy managed update history. Replace its data source with managed content while retaining safe offline/launch behavior and avoiding release announcements for unsupported versions. No dedicated managed update table found in metadata search. |
| Tours | mobile `src/features/tour/{steps,store,coach-tour,spot}.tsx/ts`; registered targets, back/next, missing-target fallback and replay | Extend this engine. `seen` is written on start, not proof of completion; add separate completed/skipped/in-progress state and optional structured managed content. Do not replace it with an unrelated engine. |
| Media | `media_assets` and existing admin `media/page.tsx`; gallery rights, credit, alt text, capability checks | Generalize reusable assets/video metadata through existing storage conventions; do not create another image store. |
| Notifications | `notifications`, `notification_preferences`, admin notification rules/logs; browser push worker | Preserve read state/preferences/delivery. Inventory web/native UI parity and use real destination links; push permission is not guaranteed. |
| Events | `events` with dates, venue, category, status, publication and image fields; public/admin routes | Inspect detail/calendar/share/map flows, status semantics and empty state. Extend existing records instead of duplicating events. |
| Search | main `lib/site-search.ts` and `components/site-search.tsx`: news/businesses/places/people, debounce/cache, status handling | Events and managed updates absent from inspected search categories. Extend typed result groups after publication rules exist; keep Ably/geospatial search separate. |
| Profiles/preferences | existing mobile Me/account screens, auth/session policy, notification prefs | Audit, then extend existing account model for tour/update state. No demographic tracking or new identity system. |
| Administration | existing protected routes for news, media, events, broadcast, settings, roles, analytics, users and audit logs | Add capabilities and real section destinations in existing navigation; enforce permission on every mutation, not just page visibility. |
| Storage/CDN | existing R2 media paths, CDN page allowlist and stale-while-revalidate policy | Preserve private-content exclusions and invalidation. Current CDN is not proof of independent-provider failover. |
| Offline | web worker for explicitly saved public stories; mobile news/chat/map/journey caches | Useful partial availability only. Uncached visits, server APIs and authenticated writes are not guaranteed during an origin outage. |
| CI/dependencies | latest inspected main CI and mobile quality runs succeeded; sampled PR #443 failed dependency installation | Closed dependency PRs are not fixes or proof of incompatibility. Reproduce install/lockfile errors before targeted upgrades; retain gates. Consolidate duplicated workspace update entries. |

Live schema reuse confirmed: `media_assets`, `events`, `notifications`, `notification_preferences`, `site_pages`, `capabilities`, `audit_events`; metadata search found no dedicated announcements, update-history or guided-tour tables. Tourism tables are not guided-tour tables. Inspect existing RPCs, constraints, policies and settings before finalizing migrations.

## 2. Ordered implementation backlog

### Priority 0 — containment and trustworthy CI (current slice)

- Remove tracked Firebase config, ignore credential files, preserve build-time injection.
- Correct documentation that prematurely claimed a history purge or credential safety.
- Add a redacted credential guard with executable tests and a pre-install CI gate.
- Replace auth tests' dependency on a committed Firebase file with a public OAuth audience assertion; test config injection and missing-file behavior.
- Consolidate Dependabot to the shared pnpm workspace lockfile. Stage framework/SDK majors as coordinated migrations. Retain dependency audit checks, supply-chain protections and local native patches.
- Close unvalidated dependency PRs rather than merge them blindly. Do not erase failed runs to claim CI is green. Root-cause remaining failures from exact failing steps/logs.
- External blockers: GitHub administration permission, provider key review/rotation, historical purge coordination. Keep the incident open.

### Phase 1 — rendered platform audit and UI foundation

1. Use route inventory to build representative public, signed-in member and capability-scoped admin journeys, including empty/error/loading states.
2. Review widths 320/375/768/1280px; keyboard tab order, focus ring, heading order, contrast, touch targets, zoom and reduced motion. Verify Android/iOS safe areas, large text and native back navigation separately.
3. Log each finding with route/component, screenshot or reproducible steps, severity and test. Record untested routes rather than assuming correctness.
4. Apply small shared-token/component fixes first, then route-specific hierarchy. Preserve logo, authentic images/credits, business/auth/payment rules. No ornamental gradients, decorative icon overload or fake cards.
5. Re-run existing browser smoke/production audit plus new narrow-width/overlay tests; measure performance before any claim.

Exit gate: source inventory plus rendered findings matrix, reproducible fixes for priority UX defects, no regression in authentication/navigation or homepage freshness.

### Phase 2 — managed announcements and safe video (first new vertical feature)

- Inspect broadcast and settings RPCs fully, then introduce a versioned announcement record only if no suitable existing model exists. Reuse `media_assets`, capabilities and `audit_events`.
- Fields: typed content/category, title/subtitle/structured description, media refs, primary/secondary actions, badge, priority, publication window, status, placement, platform, audience, frequency, replay/dismissal behavior and content revision. Validate field lengths and destination URLs server-side.
- Prefer plain structured rich text/approved Markdown rendered without raw HTML. Never accept embed HTML or executable selectors.
- Centralize URL parsing for YouTube/Vimeo and configured HTTPS direct-MP4 hosts. Match exact hosts/paths, reject credentials/unapproved ports/schemes and deceptive host suffixes, derive provider IDs and embed URLs. No server-side downloading/probing arbitrary URLs. Public R2/CDN host allowlists must come from actual configuration, not wildcard HTTPS.
- Reuse a provider descriptor across clients; web gets click-to-load, controlled iframe permissions/CSP and no sound autoplay; native uses an appropriate player/approved external link fallback, not arbitrary WebView content. Captions/alt text required where applicable; failure never blocks close/navigation.
- Add capability-gated create/edit/duplicate/preview/publish/pause/archive admin workflows with server validation, optimistic revision checks and audit entries. Previews cannot leak unpublished data through public endpoints.
- Derive scheduled/expired visibility on reads using database time; verify start inclusive/end exclusive UTC rules with Lagos editor display. Do not depend on a cron run to hide expired content.
- Target audiences using existing verified account/capability context. New-user/feature-unseen targeting needs an explicit, reliable definition and durable progress, not guesses. Role/segment eligibility must be enforced server-side; role-specific payloads must never enter a shared public cache.
- Default once-per-content-revision/until-dismissed with conservative cooldown and one-overlay coordinator shared with existing tour/update/notification prompts. Support session/every-visit only as explicit bounded options. Persist authenticated state with RLS and anonymous state locally; no fingerprinting.
- Analytics: deduplicated impression IDs and event allowlist, no email/IP fingerprint in records; enforce rate limits and expiration/retention. Distinguish measured anonymous sessions from unique authenticated viewers. Report CTR with explicit numerator/denominator and no division-by-zero surprises.

Exit gate: admin create→preview→publish→eligible web/native display→dismiss/replay→analytics works. Tests cover permissions, draft leaks, schedule boundaries, expired/paused/archive exclusion, URL attacks, repeated overlays, storage failures and optional provider outage.

### Phase 3 — managed What's New centre

- Introduce managed platform-update records and per-user read state using existing identity/audit conventions. Public publication projection excludes drafts/archived/scheduled-future rows. Detail links remain meaningful after release where editorial policy permits.
- Support the requested categories through a shared typed catalogue (including Map/Ably, web and mobile); title, summary, structured body, existing media refs, optional approved video, publisher, related route/action, version/platform and featured status.
- Build real public index/detail pages with chronological history, category filters, meaningful empty/unavailable states and accessible editorial layout. Auth not required for public reading. Keep featured items in their own slot without duplicate feed cards.
- Admin CRUD/preview/schedule/feature/archive and read-state mutations are capability/RLS gated. Authenticated read state and bounded anonymous last-seen state drive a subtle indicator only after successful loading.
- Mobile consumes the same published records; preserve offline fallback and existing unlock/splash/one-overlay conditions. Match release/platform eligibility so new features are not advertised as available in old binaries.

Exit gate: publication/order/filter/read/feature/archive tests, public and native navigation, offline/unavailable data behavior; hardcoded arrays are no longer the authoritative release history.

### Phase 4 — extend existing Tour Guide

- Keep the existing registered target identifiers and screen navigation engine. Add safe content overrides against a code registry; unknown IDs never execute code and missing targets skip safely.
- Editable step order/content/optional image/approved video/CTA, version/platform/audience and publication state; preview uses registered screens only. Do not pretend unavailable features have tours.
- Separate `started`, `skipped`, `completed` and last-step state. Account-scoped RLS-backed persistence where appropriate; local anonymous fallback. Retain replay from Me/Help/settings/relevant features.
- Add optional click-to-play accessible video; watching is never required to advance. Previous/next/skip/finish and screen-reader ordering remain usable.

Exit gate: replay, version changes, interruptions, missing targets, back/next and completion semantics are behavior-tested on both platform engines.

### Phase 5 — admin integration and reusable media

- Integrate real Announcements, Updates and Tours destinations into existing protected navigation; no second dashboard.
- Expand media metadata/use-selector for existing records, provider URLs, captions, alt, descriptions and categories. Validate size/type/ownership and byte signatures in upload/finalize flow; allow only intended public assets in public content. Avoid external video downloads and duplicate asset uploads.
- Reuse audit/logging, staff permission and existing analytics components. Ensure a denied user cannot mutate through direct RPC/API requests.
- Homepage featured selection should reference published content IDs and publication windows; do not maintain a parallel article/event database. Respect archive/unpublish/media removal propagation.

Exit gate: editor can reuse the same asset and publish ordinary content without code changes; unauthorized staff/member mutations fail server-side.

### Phase 6 — discovery, preferences and reliability

- Extend search with Events/Updates only after their visibility contracts exist. Result groups name their content type; keep Ably's geographical architecture independent.
- Audit event date/status/calendar/share/map flows with real records; no fabricated events or organizers. Notifications retain opt-in controls, read history and safe destinations; no unsolicited promotional push.
- Add supported preference/tour/update history surfaces to existing profiles; no unnecessary personal-data collection.
- Implement independent-provider resilience as described in [RESILIENCE.md](RESILIENCE.md). Redis is an infrastructure/cache component, not an outage guarantee.

### Phase 7 — QA, security and release review

- Test migrations against an isolated database: fresh rebuild plus upgrade from current data, RLS with anon/member/limited staff/owner/service role, FK/index/constraint behavior and practical rollback notes. Do not mutate production merely to test a migration.
- Unit/contract tests, browser journeys, keyboard/320px/zoom and native Android/iOS checks. No fake test counts or unexecuted performance claims.
- Dependency audit, credential scan, approved-media CSP review, upload/rate-limit/permission tests and privacy/retention review.
- Simulate origin/provider/cache outages and recovery, including withdrawn content and cache invalidation. Record RPO/RTO evidence before SLA claims.
- Report exact delivered scope, limitations and external steps in PRs. **No automatic merge or store build.**

## 3. Cross-platform parity baseline

| Feature | Website | Android/iOS source | Required upgrade |
|---|---|---|---|
| Managed announcement/video modal | Not established by this audit | Not established | Shared managed data, separate accessible playback/overlay implementations |
| What's New | Managed public centre not found in inspected routes/schema | Existing bundled popup, not managed history | CMS-backed history, filters, reads and platform/version eligibility |
| Tour Guide | Full runtime tour audit pending | Existing registered-target engine and local seen/replay | Extend engine/content/persistence; verify web needs before adding one |
| Notifications | Existing browser worker and server tables; permission-dependent | Existing notification feature/prefs | Audit inbox/history/read parity; no blanket push guarantee |
| Ably/map | Existing map route and specialist search | Existing map/journey/offline code | Preserve architecture; rendered/device audit pending |
| Preferences | Existing dashboard/account architecture | Existing Me/account/preferences | Reuse account state; add only supported histories |
| Events/media/admin | Existing routes/tables | Existing screen source | End-to-end behavior and capability audit pending |

## 4. Acceptance tracking

Every phase must append actual commands, pass/fail counts, browser/device environments and remaining blockers to its implementation report. The initial security slice reports only its executed checks; it does not certify the whole platform, Google Cloud configuration, migration rebuild correctness, outage tolerance or all historical CI runs.

### Latest cost/abuse slice

[Phase 1 batch 10](PHASE1_BATCH10_REPORT.md) implements intentional Live playback
and server-verified public-support challenges with recipient/email amplification
guards. Account invoice attribution, Turnstile environment setup, migration
approval and production/native rollout remain explicit external gates. This does
not mark either overall phase complete or claim every form has been audited.
