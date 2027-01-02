# Request reconciliation — current source vs the recorded conversation

Rechecked at base `4cb8e6ddcfec70c6fb7fe7d0ff870ec98e16cd1f` on
`arena/40e225f9-epe-lawa`, after merged PRs #474–#477.

## Evidence and completeness boundary

This ledger reconstructs requirements available in the conversation context,
master plan, original upgrade plan, U1–U11 criteria, batch reports, inspected
runtime source and GitHub PR records #466/#470–#477. It is not a verbatim export
of the full original chat. Earlier messages not retained in that context cannot
be reconstructed faithfully from code. No missing wording, screenshot or chosen
name is invented. The local clone is shallow; GitHub PR records were consulted
rather than claiming a complete local Git-history search.

**Status key:** **Source** = implementation found, not necessarily fully complete
or deployed; **Open** = implementation or required scope is unfinished;
**Acceptance** = rollout/provider/device/release evidence still required;
**Clarify** = original detail could not be recovered. These are not interchangeable.

## Explicitly recovered omission: map name change

**Open + Clarify:** the owner explicitly re-raised the requested map name change.
The implementation still contains `Map` / `Map AI` / `Map & Navigation`:

- `frontend/apps/main/lib/navigation.ts`: navigation label `Map`, secondary label
  `Map & Navigation`.
- `frontend/apps/main/app/map/map-assistant.tsx`: visible heading `Map AI`.
- `frontend/apps/main/app/map/page.tsx`: metadata `Map & Directions in Epe`.
- `frontend/apps/mobile/app/map-ai/index.tsx`: visible heading, accessibility,
  share, history and explanatory copy still use `Map AI`.
- Mobile Home/Discover/Emergency and admin map-place copy also use `Map AI`.

Plans repeatedly call this feature **Ably**, but that does not recover the exact
original rename instruction or confirm its spelling/styling. Confirm whether the
intended display name is **Ably**, then implement an explicit consistency matrix:
web/mobile navigation and headings, Home/Discover/Emergency, search/help/tours,
share/accessibility text, admin/editor copy, metadata/share cards and release notes.
Preserve existing `/map`, `/map-ai`, deep links, history and stored preferences
unless route/storage changes are separately specified. Do not rename the unrelated
Ably realtime integration merely because the names match. No rename code was
changed in this documentation-only reconciliation.

## A. Repairs, presentation and foundational requirements

| ID | Recorded request | Repository status and what is still required |
| --- | --- | --- |
| R01 | Fix failed checks and work phase by phase; report what remains | Source repairs and reports exist. Current-main CI/browser/mobile passed, but live production audit failed. Neither of the two approved delivery phases is finished. The original seven workstreams remain sub-workstreams, not seven replacement delivery phases. |
| R02 | Historical Firebase/Google exposure and repository security | Tracked-file containment, injection and guards exist. Provider restrictions, incident usage review, rotation/revocation, alert/history/access decisions remain open. |
| R03 | Repair website chunk-loading errors | Explicit reload/recovery and deployment-ID/cache guardrails exist. Actual live old-asset retention/deployment-skew diagnosis and repeated production acceptance remain open. |
| R04 | Fix chat initialization/recovery timeouts | Coalesced setup, late-success handling and bounded/manual retry source exist. Real devices, old clients and provider/runtime acceptance remain. |
| R05 | Clear old problem reports durably without hiding new ones | Delivery IDs/time boundaries and UI source exist. Reconcile/apply migration and verify legacy-client/real recurrence behavior. |
| R06 | Remove Eagle FM across website/app/relay | Runtime source removed; Radio Lagos/Guts retained. Verify hosted relay/config/content and installed-client rollout. This is not a request to remove independent radio. |
| R07 | Public version-only app footer, without build number | Source exists; internal build diagnostics preserved. Verify the installed released binary. |
| R08 | Weekly database backups, not daily | Workflow/labels changed; on-demand/safety paths preserved. Verify actual scheduled operation and restore drill. Personal chat-backup preferences are separate. |
| R09 | Branded full-aspect screenshots and sensible filenames | Source-dimension decoding, non-cropping layout, proportional export and timestamped names exist. Actual Android/iOS screenshot/share/save output and lifetimes remain unverified. |
| R10 | Delete a user with a confirmation dialog rather than typing their email | Source exists, retaining permissions/protected-account checks. Authenticated browser/device and deployed-role acceptance remain. This is separate from member self-deletion and bulk storage deletion. |
| R11 | Continuous navigation highlight and reference-led floating bottom pill | Initial highlight repair and U7 redesign exist. Compare reference and real devices: distinct active colours, smooth scroll/not pulling, More/customization/account access, compact fewer-tab sizing, safe areas, large text and reduced motion. |
| R12 | Weather correctness and requested copy cleanup | Validation/location/age handling source exists; technical explanatory/timestamp/provider copy removed from the Weather page. Accuracy/provider/location acceptance remains. It was Weather, not Maps; no finding/removal of a literal “Location Info” heading was established. |
| R13 | Small-screen/long-name layout fixes and shared UI polish | Directory/sponsor and selected map/Live fixes have synthetic browser coverage. Full rendered web/admin/mobile review, every overlay/form, keyboard/screen reader/zoom/large text/320px and physical-device checks remain. |
| R14 | Offline use, automatic saving, safe retries/queues and recovery | Bounded queues, uncertain-send protection, durable receipt source, public-only snapshots and a mobile Diagnostics connection/sync panel exist. The panel uses real connection state, account-scoped counts, safe retry and session-only confirmation time. Complete remaining storage/download/undo controls and interruption/device/concurrency acceptance; preserve drafts, attachments, saved stories, keys and unsent work. |
| R15 | Owner-only separate all-content/all-backup deletion | Existing phrase-gated actions are not the finished durable workflow. Inventories, scope/concurrent-write fencing, durable progress/retry/audit and restore guidance remain open. Never execute production deletion as a test. |
| R16 | Reduce Vercel Fluid/database costs; Redis/CDN/failover | Public cache/fallback and idle/retry/playback optimizations exist. Provisioning/interoperability/load/invalidation, comparable measured costs and independent secondary-origin failover remain open. |
| R17 | Breached-password/auth, native Supabase/API/permissions security | Server-side new-password controls exist; direct-provider coverage, pending challenges, real account flows, supported entitlement and historical security findings still require review. Native dependency/permission and RLS/capability audit remain. |
| R18 | SEO/sitelinks/AI discovery and truthful public metadata | Existing metadata source is not final acceptance. Crawlability/structured-data/eligibility and accurate discovery audit remain; no ranking or sitelink guarantee. |

## B. Map and language requirements (not just one generic map checkbox)

| ID | Recorded request | Repository status and what is still required |
| --- | --- | --- |
| R19 | Change the map feature's name | **Open**; see explicit evidence and exact-name clarification above. Do not count language caching as completing the rename. |
| R20 | Start with a clean map, without prefilled messages/questions | Web/mobile starter lists removed in batch 9; explicit history/tool access retained. Verify actual fresh/returning-device experience without deleting genuine history. |
| R21 | Functional direct map improvements, not only assistant responses | Web point/coordinate selection, explicit destination/routes, local saved places, copy/external links/fullscreen/clear-route source exists. Device/usability/accessibility and correct real-world routing acceptance remain. No fabricated POIs, live-traffic or offline-tiles guarantee. |
| R22 | Language-aware answers/cache and preservation of language/direction/choices | English/Pidgin/Yorùbá versioned cache partitioning and request continuity source exists. Static copy, speech/voice selection, language quality and broader contextual privacy/offline review remain open. |

## C. Live/radio requirements

| ID | Recorded request | Repository status and what is still required |
| --- | --- | --- |
| R23 | Remove “Keep a recording,” recordings and public Past Shows completely | Live-only UI/server-source removal exists. Reconcile live-only SQL, withdraw existing data and separately inventory/approve/verify provider purge. Retain cleanup IDs; old downloads/copied URLs are not recalled by UI removal. |
| R24 | Viewer/admin fullscreen, portrait/landscape and rotation | Shared web frame and native inline controls exist. PR #477 adds admin icon controls and End confirmation inside fullscreen. Real live sessions, hardware rotation, permissions and browser/device fallbacks remain acceptance gates. |
| R25 | Avoid unexpected playback charges and inspect Cloudflare bills | Explicit playback and pause/hide/stop cleanup source exists. Real invoices/usage/source attribution, alert thresholds and copied-URL/origin restrictions remain open; alerts are not guaranteed hard caps. |

## D. Urgent batch U1–U11 (all have source; acceptance is not waived)

| ID | Recorded request | What still remains |
| --- | --- | --- |
| U1 | Attribute traffic/errors and repair the ticker | Exact anonymous query/RLS grant rollout and matching-window access/error/job attribution, including audit-generated requests. |
| U2 | Reduce unnecessary Vercel/database work | Comparable metric windows and idle/job/poll/reconnect/retry/route measurements plus before/after cost evidence. |
| U3 | Website Sentry | Main and admin SDK/privacy source exists. Project/DSNs/release/environment/source maps/tokens/alerts/retention and redacted ingestion acceptance remain. Last saved names-only audit found missing Sentry variables; not freshly rechecked. Native SDK scope remains separate. |
| U4 | Measured Redis caching | Real provisioning, runtime/REST/Lua/invalidation/concurrency/load/outage and cost evidence, not a duplicate adapter. |
| U5 | Centralized Admin Operations/errors | Confirm supported provider ingestion/heartbeats, ownership/runbooks and usable error/cost/cache/job trends. Unsupported providers must show gaps, not green health. |
| U6 | Safe website/app diagnostics, optimization and recovery | Device/browser interruption checks and missing scoped controls; no universal repair/reset, destructive data loss, hidden resend or clearing of incident evidence. |
| U7 | Reference-led floating navigation | Reference/phone/tablet/gesture/accessibility acceptance as R11; preserve custom choices. |
| U8 | Admin-uploaded notification images displayed to users | Real web/Android delivery, scheduled references, partial failure/text fallback; iOS service-extension/native setup and acceptance. |
| U9 | Automatically delete genuinely unused images after five hours | Real usage inventory/reference/concurrency/load and dry-run acceptance, authorized schedule and separately approved destructive activation. Five continuous hours of verified non-use, not simply upload age. |
| U10 | Keep What's New current for actual releases | Bundled and managed source exists. Approve accurate platform/version/date/content, history/dismissal/read/replay/offline behavior and rollout for each actual release. |
| U11 | Original Itan PDF staff upload, reader view and explicit download | Source exists. Permissions/publication/storage/rights/document validation, replacement/unpublish/races/timeouts and real-device delivery acceptance; enabled only after approval. Preserve originals and avoid automatic whole-PDF downloads. |

## E. Managed experiences, admin and accounts (including work merged after #475)

| ID | Recorded request / later recorded scope | Repository status and what is still required |
| --- | --- | --- |
| R26 | Managed announcements with safe video/media | PR #476 source includes admin records, targeting/schedule/publication, safe embeds, web/mobile rendering and uploads. Remaining: full create-to-display/dismiss/replay and denied-role acceptance, consent-aware analytics/retention and provider/production rollout. |
| R27 | Shared managed What's New/history, not just a hardcoded list | PR #476 source includes admin workflows, public history/media/platform/version/filter/read/offline behavior. PR #477 adds web state sync. Validate exact end-to-end semantics, actual release approval and rollout. |
| R28 | Editable tours with progress, skip/resume/replay | Managed source merged in #476; native existing CoachTour progress/integration merged in #477. The current source adds a web guided-tour player with start/resume/replay/back/next/finish/skip, local progress and signed-in synchronization. Test interruptions, version changes, missing targets, completion, account-scoped progress, browser/real devices and rollout. |
| R29 | Reuse existing admin/media; upload videos/animations from device | Shared editor/device-upload/reference-expiry source exists in #476. Actual upload limits/content checks/capabilities/storage and media lifecycle/cleanup acceptance remain. Do not conflate managed-media expiry with five-hour unused-image cleanup. |
| R30 | Homepage featured-content management | PR #476 selection/publication source exists. Verify publication/schedule/archive propagation and web/device rendering after rollout. |
| R31 | Discovery/search/events/calendar/share/map journeys | Managed updates and published events are site-search categories in the current source. Event links use the existing events page anchors. Event/calendar/share/map journeys and remaining discovery improvements remain open, preserving published visibility and route safety. |
| R32 | Notifications/history/profiles/preferences | Existing surfaces are not proof of full requested extension. Finish supported history/preferences and cross-platform read/dismiss/destination/opt-in acceptance without duplicate systems. |
| R33 | Optional private birthdays, consented greetings and check-ins | Open: explicit consent, private preference model, controlled delivery/budgets and tests. Fifty recipients/day permits at most 350/week, not unlimited weekly delivery. |
| R34 | Operational health and supported app-update flow | Existing diagnostics/update source does not establish complete health or Android/Play/iOS rollout. Verify supported platform behavior; no silent arbitrary installation or forced relaunch. |
| R35 | Optional extraction/OCR of uploaded PDFs into editable drafts | Stage B remains open. Preserve original, isolate/bound processing, review OCR provider/cost/privacy/language quality, show progress/failure and require staff review/rights confirmation/explicit publication. No promise of exact layout extraction. |
| R36 | Owner analytics/paid-order reset | PR #476 records source and migration `20270210092000`; `admin/lib/danger.ts` invokes the owner/phrase-gated reset. Migration, actual scope/retention/rollback and authorized acceptance remain. Existing legacy-record reset is not authorization to reintroduce selling/payments. |
| R37 | Member self-deletion and associated privacy/Play disclosures | PR #476 records source and migration `20270210093000`; web delete-account information and native self-deletion screen exist. Role/ownership/protected-account, related-record anonymisation/retention, reauthentication and end-to-end acceptance remain. No real member deletion as a test. |
| R38 | Dashboard/navigation, loading and splash refinement | PR #476 records source changes. Verify real cold/warm start, old/new versions, unlock, notification/update/tour/What's New overlay ordering and accessibility/performance. Not final merely because source tests pass. |

## F. Production, verification and release requirements

| ID | Recorded request | Current evidence and remaining work |
| --- | --- | --- |
| R39 | Production audit and real deployment | Current base CI `53253998747`, browser `53253998773`, mobile `53253998820` passed. **Production audit `53253998800` failed** at the read-only audit step and uploaded evidence. Cause for this run not diagnosed. Earlier chunk-404 evidence is not proof of this run's cause. Confirm deployed SHA/aliases and obtain stable live smoke/audit evidence. |
| R40 | Migration reconciliation, not blind bulk SQL replay | Last saved live ledger head is `20270205093000`. Current source has **16** SQL files with newer prefixes (previous checklist listed 11). Five added #476 migrations cover managed content/uploads, metric reset, self-delete and managed cleanup. Fresh live ledger/effect review plus fresh/upgrade/real-role/concurrency/rollback tests required; no SQL applied in this recheck. |
| R41 | Turnstile/form abuse controls and actual mail receipt | Reconcile absent keys in saved environment audit, hostname/CSP/rate limits, challenge expiry and recipient budget. Isolated form tests plus explicitly authorized actual send needed. Do not send email or visit unsubscribe/marketing links as part of a repo audit. |
| R42 | Published privacy/legal text and provider environment | Check admin overrides and effective public policy. Review environment names/targets, not values; last saved audit is historical, not fresh provider state. Do not add every missing key blindly. |
| R43 | Backups, restore and both cleanup schedules | Verify weekly backup operation/recovery; reconcile receipt/post-backup writes. Managed-media cron route defaults to dry run; DB expiry marking alone does not delete R2. Both managed-media and five-hour-unused-image cleanup need distinct approved rollout/dry-run/destructive gates. |
| R44 | Native build/device/store readiness | Android run `53243224981` passed a signed AAB/APK build on **PR #476 merge `c5d01e8`**, with artifact uploads. Workflow labels “Google Play” refer to `actions/upload-artifact`, not proof of Play publication. It predates #477. Artifact availability/signing/version/install/device tests/current-source build/iOS/distribution still require verification and authorization; no build was triggered by this recheck. |
| R45 | Final fresh/upgrade/security/browser/device/accessibility/performance/outage acceptance | Full isolated SQL rebuild, RLS/capabilities, retention/rollback, uploads/document safety, dependency/credential review, real user journeys across widths and Android/iOS, outage/recovery and measured performance remain. Check passes belong to their exact revision/environment. |
| R46 | Keep documentation truthful; open/merge PRs only as requested and verified | #474–#477 are merged. This recheck is on the current Arena branch, not an old `vibe/` branch. No production writes/config changes, deletions, email, deploy or native build were performed by this recheck. Continue phase-by-phase with explicit remaining gates. |

## Reconciliation outcome

The former list omitted the map rename and failed to keep account/self-delete,
metric reset, managed-media cleanup and startup/overlay refinements individually
visible. It also lagged merged #476/#477 source, the additional five migrations,
current-main audit failure and the #476 Android binary build evidence. This ledger
restores those items without claiming to recover absent original chat wording or
to certify every implementation. See [REMAINING_WORK.md](REMAINING_WORK.md) for
execution gates. Exact map replacement name remains a clarification, not a reason
to drop the rename again.
