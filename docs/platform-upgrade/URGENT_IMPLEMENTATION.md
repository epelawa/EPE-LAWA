# U1–U11 — source delivery and activation gates

Historical delivery branch: `arena/7d478f83-epe-lawa`, base `630461a` (PR #472).
PR #474 is **merged** at `b897e50`; documentation PR #475 is merged at `6773598`.
New work continues from `main` through a new task branch and pull request. The
initial checks below are historical. Final tested PR head `37adec5` had 1923 local
tests passed/1 skipped and green executable PR checks, including public 102/staff 6
browser tests. On merged main, CI/mobile/browser passed but production audit
`53220171203` failed. Its retrieved log shows cached Next.js chunk 404s; deployment
skew is suspected but not proven. See [current checklist](REMAINING_WORK.md) for remaining work.
This report supersedes the earlier **planning-only implementation statuses**, not
its acceptance criteria or the rest of the Phase 1/2 backlog. No production
migration, provider configuration, cleanup activation, schedule, native binary,
store release or deployment is established by this source work.

## Implemented source

| Item | Delivered | Still requires external/acceptance evidence |
| --- | --- | --- |
| U1 | Column-only `anon SELECT(active)` repair, preserving ticker RLS; safe SQLSTATE/failure-family logging and opt-in coarse caller hints. Partial snapshots report error and are not shared-cached. | Apply approved migration; replay the exact anonymous query in a nonproduction Supabase environment and verify production after authorized rollout. Hints are not caller identities. |
| U2 | Public-read coalescing/cache, no private shared cache; bounded Redis and DB calls; traffic attribution on proxy plus excluded Live public endpoints; no disabling essential jobs or deleting error evidence. | Comparable provider cost/request windows, exact Fluid metric, jobs/idle rates, before/after measurements. No savings, invoice correction or cost diagnosis is claimed. |
| U3 | Website browser/server Sentry hooks and boundaries, explicit collection opt-outs, event allowlist/redaction, release/environment configuration, optional source-map upload/removal and narrow ingestion CSP. Build instrumentation stays off when unconfigured. Optional native JavaScript forwarding reuses scrubbed app-problem reports with native crash handling, automatic global handlers, breadcrumbs, replay and performance collection disabled. | Configure actual project/DSNs, environment/release, least-privilege build/read tokens, retention and alert routing; verify redacted browser/server/native-JS events and source maps. Native crash SDK coverage remains separate. |
| U4 | Fixed public Live projection only; 15-second Redis lifetime, strict reconstruction of cached values, local coalescing, expiring distributed lease, atomic epoch-fenced writes/invalidation, bounded waiter and outage fallback. | Real Redis REST/Lua interoperability, geographic latency, load/concurrency and hit-rate measurement. Existing HTTP/CDN cache lifetimes are separate from Redis TTL. Redis failure is never a write retry or private-cache fallback. |
| U5 | Extends existing App problems/Cron/Logs: permission-checked counters, incidents, assignment to acting staff, retained notes, regression detection, Sentry issue summary, honest provider-ingestion gaps and targeted public-Live recovery with requested/completed audit phases. | Provider ingestion/alerts and ownership/runbook operating practice. An issue API response is not an ingestion heartbeat. Vercel/Cloudflare dashboards are not automatically ingested. |
| U6 | Website diagnostics and safe next steps; mobile connection/cache/error counts, retry active failed reads and confirmed temporary-image-cache clear. | Supported-browser/native-device interruption/offline checks. No remote device reset, blanket storage wipe, permanent-download cleanup, automatic reload or uncertain-write replay. |
| U7 | Floating navy pill/circular account action, stable icon-over-label targets, distinct active tab tints, horizontal scroll with overscroll disabled, centered active target, reduced-motion handling, More/customization persistence and shrinking consolidated pill. | Screenshot comparison and physical phone/tablet checks: large text, rotation, safe areas, TalkBack/VoiceOver and scroll/pager gesture conflicts. Geometry/source tests are not device acceptance. |
| U8 | Authorized web/native-admin image selection/upload/preview; server-owned image storage; reference retained before push fanout (including push-only sends); web/native inbox rendering and rich-push image payloads. | Actual browser/Android push delivery; iOS rich images require the notification service-extension/native setup. Text/link/inbox fallback remains. A partial push result must not be blindly resent as a new broadcast. |
| U9 | Authenticated POST worker, dry-run default, complete two-bucket inventory before work, observed continuous-unused five-hour interval, reference scans, advisory locks, claims, late-reference guards and persistent deletion fences; bounded observations/deadline; retained count/outcome audit. Only acknowledged storage deletion removes eligible `storage_compressed` metadata. Manual image cleanup uses the same fence. | Real PostgreSQL overlapping-transaction tests, reference inventory review, representative inventory/load bounds, dry-run approval, then separate schedule/activation authorization. The five-hour clock starts at first verified non-use, not merely upload age. It is a minimum interval, not a five-hour deletion SLA. |
| U10 | Offline bundled release history, date/version approval gate, platform filtering, content-keyed dismissal, Home/unlock/splash/modal eligibility; historical notes preserved without inventing historical dates. | Set approved ID and **actual** release date only for a verified native release. Unapproved notes never auto-open. Shared admin-managed release history remains later. |
| U11 | Private original PDF attachments for team Itan stories AND approved community history records; staff web/native upload, source/rights metadata, optimistic replacement/removal, publication-checked proxy read/download, browser/system viewer and explicit native saved-download/share. Bounded structural validator runs in a worker; bundled-worker verification covers both web builds. | Real storage/access/race/timeout tests and device PDF viewer/download/share acceptance. Serving defaults off. Structural validation is **not antivirus**, and JavaScript heap/time bounds are not a complete hostile-parser sandbox or total-process-memory limit. No extraction/OCR or automatic publication. |

## Data safety and limitations

- At the 2027-01-02 read-only audit, the production ledger head was
  `20270205093000`; the U1–U11 migrations `20270208090000`–`20270208095000` and
  `20270209090000` were not recorded under those versions. Four earlier repo files
  also had newer version prefixes. Review each migration individually; do not
  bulk-apply. The final integrity migration adds FK indexes/update triggers,
  retains incident evidence independently of the clearable report list, and amends
  the existing owner-confirmed wipe inventory without executing it or adding `CASCADE`.
- U9 scans content/drafts and notification references, not just published pages.
  New public tables without the required reference guard block claims. Scanner
  errors or incomplete inventories stop deletion. A newly attached reference
  cancels the old unused interval entirely, so removing a long-lived reference
  cannot reuse an old five-hour timestamp. Claims survive uncertain
  storage/DB responses; tombstones prevent a stale editor reattaching a removed
  key. Audit/diagnostic mentions of a key are not content references.
- Explicit media-library (`media_assets`) and notification-retention rows remain
  references; do not treat editorial rights/library records as disposable upload
  metadata. Notification retention has no automatic expiry in this delivery.
- Old replaced/removed PDFs and uploads with an uncertain DB response remain
  private for reconciliation; automatic image expiry does **not** delete PDFs.
  Unpublishing/removing blocks subsequent requests, not already delivered bytes
  or copies a reader explicitly saved. Document identity/publication is rechecked
  after object retrieval as well as before it.
- The PDF validator rejects encryption, excessive size/page/object/depth, malformed
  files and detected active/embedded/remote-action structures. It is deliberately
  conservative. Keep delivery disabled until the document-safety/rights acceptance
  gate is satisfied; a successful fixture test does not certify arbitrary PDFs.
- No account cache clear, key reset, message database deletion, queued-write replay,
  error-list purge, provider media purge or test email was performed.

## Initial verification evidence (historical delivery)

Later PR/main outcomes are recorded above. Completed commands at initial delivery:

- `pnpm typecheck` — all six workspace tasks passed.
- Final `pnpm test` completed successfully: the Node and unit totals below
  are from the combined test command as well as their individual runs.
- `pnpm audit --prod --audit-level low` — no known vulnerabilities found.
  A scoped Sentry build-tool glob override removes two newly introduced
  enumeration advisories; the monitoring-enabled build was rechecked.
- `NODE_OPTIONS=--max-old-space-size=1536 NEXT_TELEMETRY_DISABLED=1 pnpm build`
  — main and admin production builds passed. An earlier unrestricted concurrent
  build was killed (137); it is not counted as a pass. A separate build with
  monitoring enabled using a non-routable synthetic DSN also passed; this tests
  build compatibility, not provider ingestion, alerting or source-map upload.
- `node scripts/verification/pdf-worker-build.mjs` — the actual production-emitted
  worker validated a passive one-page fixture from both main and admin outputs.
  This caught and fixed webpack turning `require.resolve` into numeric IDs;
  runtime resolution now occurs inside the unbundled worker.
- `pnpm test:node` — **1,147 passed, 1 documented skip**, no failures (1,148 total).
  Includes the full-chain PGlite schema/RLS suite and isolated urgent migration
  behavior. PGlite shims and its lack of real multi-connection scheduling remain.
- `pnpm test:unit` — **625 passed across 107 files**. New tests cover privacy,
  coarse attribution, release approval, nav sizing/tints, passive/active PDF cases,
  cache coalescing/fenced invalidation/fallback and expiry fail-closed behavior.
- Android **and** iOS `expo export` completed: one ~9.6 MB Hermes JS bundle each.
  Exports are not signed native builds or physical-device tests.
- Admin Playwright smoke — **6 passed** against its isolated production fixture.
- Focused public Live/recovery Playwright — **7 passed**, including recovery at
  320/375/768/1024/1440 widths, reduced motion and saved-work preservation.
- The **initial** public full sweep was not green in that sandbox: the development server
  repeatedly restarted at its memory threshold. Four smaller shards produced
  **96 passed / 6 failed**; five failures coincided with development-server
  restart/reset/unreachable behavior. The sixth exposed a missing ticker-read
  fixture after partial snapshots became fail-closed; that fixture was corrected
  and the isolated Live/recovery run passed. Broad route/device acceptance still
  needed a stable CI/browser environment. The later production harness passed
  public 102/staff 6 checks before merge; do not relabel this earlier aggregate
  as a pass. Device/provider acceptance remains open.

Browser/runtime files, exports, build outputs and logs are ignored scratch, not
product artifacts. No production analytics or device results are fabricated.

## Controlled rollout (not executed)

1. Review SQL and run the complete migration chain in an authorized disposable
   Supabase environment, with real role checks and concurrent writers/claimers.
2. Verify private storage and document access, replacement/unpublish/removal,
   malformed files, poor connections and native/browser viewer fallbacks.
3. Configure/verify website Sentry and its alerts. Build/read tokens stay
   server-only; no credentials belong in source or diagnostic messages.
4. Enable measured public Redis only after REST/Lua/load acceptance. Compare
   actual origin-read rates, hit rates, latency and cost before keeping it.
5. Exercise `POST /api/cron/unused-images` with the existing cron authentication,
   leaving `UNUSED_IMAGE_CLEANUP_ENABLED=0`. Review inventory completeness,
   references, counts, audit and run duration. No scheduler was added.
6. Only after explicit destructive activation approval, schedule bounded POST
   calls and enable cleanup. Rollback disables future runs; it cannot restore
   already deleted objects. Retain backup/restore evidence beforehand.
7. Enable `ITAN_PDF_DELIVERY_ENABLED=1` only after document-safety/access acceptance.
   Configure release-note approval/date only for the actual approved native release;
   then carry out signed builds, supported-device checks and distribution approval.
