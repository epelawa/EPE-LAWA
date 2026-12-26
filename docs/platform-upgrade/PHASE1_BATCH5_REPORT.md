# Phase 1 — batch 5: CI investigation, deployment routing and bounded offline reading

Continuation branch: `arena/153b9447-epe-lawa`, based on merged main `ff876c01`.
PR #470 was explicitly merged at the owner's request. That is not approval to
merge this continuation. **Phase 1 and Phase 2 remain incomplete.**

## CI findings, with evidence limits

### Test failure / deterministic schema fixtures

Earlier PR CI run `51848788126` passed install/typecheck/build but failed Test.
The raw log download redirects to a host unavailable in this sandbox, so its
exact failing assertion could not be retrieved. Main run `51898186953` at the
same merged source passed verify and CodeQL analysis; main Browser smoke
`51898186990` and Mobile quality `51898186954` also passed. An earlier red check
must not be described as a permanent build/install failure.

The local full suite reproduced a concrete intermittent failure in
`backend/tests/schema.test.mjs:1304`: expected one expired report to purge,
received zero. The test cleared reports and immediately used the legacy delivery
RPC to create its purge fixtures. When PGlite's `clock_timestamp()` shared the
clear's millisecond, the `occurred_at <= cleared_at` rule correctly refused those
fixtures. Depending on timing, the purge test had no row to remove.

- Purge fixtures are now explicitly seeded by the isolated test owner, independent
  of the delivery/clear behavior already tested elsewhere.
- Durable delivery tests explicitly verify that an occurrence exactly at a clear
  boundary stays cleared. Strictly later test instants are modelled by moving
  test-only fixture timestamps one microsecond, not by sleeps or changes to the RPC.
- **No production migration, clear-boundary comparison, authorization or retention
  behavior is changed.** This resolves the reproduced local flake, not a claim to
  know the inaccessible earlier CI log's exact failure.
- The exact Turbo build-environment assertion is updated for the new deployment
  inputs; it still verifies the complete expected allowlist.
- CI now preserves `ci-test.log` on failures, with shell pipefail so tee cannot
  turn a failed suite into success. Seven-day artifact retention; pinned existing
  upload action. Existing build/test/audit/CodeQL/whitespace gates are unchanged.

### CodeQL finding — not silently suppressed

Check `160297199401` on PR #470 identifies
`js/insufficient-password-hash` at the SHA-1 operation in `password-breach.ts`.
That operation implements HIBP's established lookup protocol; it is not account
password storage. Replacing it with a password KDF would break the range lookup.

**No scanner exclusion, inline suppression, query change, alert dismissal or
cryptographic-storage change was made.** Code-scanning alert API access returns
403, so the current alert state cannot be independently read/triaged through this
connection. An authorized security review must resolve this semantic finding;
this report does not call it fixed merely because the main analysis job passed.

## Live chunk failures and deployment/cache guardrails

Production audit run `51898187023` recorded **236 passed, 2 skipped, 1 failed,
4 flaky**. `/contact` at 390px failed with old Next build assets returning 404 and
`text/plain` instead of JavaScript; related failures appeared on contact at other
widths and corrections. Directory overflow at 390px was intermittent too.

Read-only Vercel metadata confirms `ff876c01` was promoted through the existing
Git integration (`dpl_62KTurrv3cXJn86HXZ9UyxsJB86W`). This continuation did not start
that deployment. These observations support a deployment/asset-version problem,
not proof of its complete CDN/retention cause or a universal directory root cause.

- Both Next apps now explicitly use the supported `NEXT_DEPLOYMENT_ID`, falling
  back to the unique `VERCEL_DEPLOYMENT_ID`, not a commit SHA or fixed identifier.
  IDs are validated before use; ordinary local builds retain Next defaults.
- Turbo passes/hashes both deployment variables and tracks the shared config
  helper, so an old cached bundle cannot be reused under a different build ID.
- Public list CDN overrides now exclude Authorization, any Cookie, RSC/router/data
  variants, actions, Range and no-cache/no-store requests. Anonymous plain HTML
  retains the existing short allowlist/TTL. This conservative cookie bypass may
  reduce cache hits; no measured Fluid reduction is claimed.
- Production watchers report failed/wrong-MIME same-origin Next assets with their
  public path, status, MIME and cache metadata. They strip URL queries/fragments
  and never include cookies or bodies. Chunk errors remain test failures; no
  ignore pattern, threshold relaxation or extra retry masks them.

**Executed local HTTP check:** a production build with the synthetic public
`NEXT_DEPLOYMENT_ID=phase1-version-routing-check` emitted that version on all 16
script URLs from each of `/contact` and `/corrections`; all 32 requests returned
200 and JavaScript MIME. This is real local build/HTTP evidence, not verification
that old deployments are retained or routed correctly by Vercel. Provider skew
support/retention and the live directory behavior remain to be verified. A
read-only audit rerun request was rejected by GitHub (`cannot be rerun; its
workflow file may be broken`); no success is claimed for that attempted rerun.

## Further Phase 1 work — saved story reliability

The existing service worker only serves explicitly saved, self-contained public
story text; it never stores an authenticated page or arbitrary network response.
The audit found it waited indefinitely for network rejection before trying saved
text, and a saved story could remain after a confirmed online removal.

- Waiting for network response headers is now bounded to eight seconds. Network
  errors/timeouts or temporary 5xx may serve the already-labelled saved text.
  Successful online responses/corrections remain preferred.
- Authoritative online 404/410 responses remove that story's saved entry and remain
  visible. Auth/rate refusals are not hidden behind saved content. This does not
  claim offline clients can discover removals while disconnected, or that a denied
  browser-storage deletion can be guaranteed to succeed.
- With no readable saved copy, a network failure returns a branded, script-free,
  no-store 503 explaining the limit and offering an ordinary reload link. Browser
  cache denial/eviction does not produce a fabricated successful story.
- Interception stays restricted to same-origin GET article navigations. Private
  routes, APIs, images/scripts, mutations and other origins are untouched. Timers
  and abort listeners are cleaned up; unused 5xx response bodies are cancelled.
- Existing worker installations still require the normal browser worker-update
  lifecycle. Downloaded HTML files outside browser storage cannot be recalled.

## Production rollout blocker found by read-only query

The connected database reports **both** `app_error_record_v2(...)` and
`storage_job_open(text,text,uuid)` absent. Since the merged revision is deployed,
its diagnostic-delivery and storage-opener paths fail closed until prerequisites
are applied. Reports may remain queued and storage jobs cannot be opened through
the new path. No fallback to unsafe/legacy writes was introduced.

The existing rollout orders still apply: review/apply
`20270206090000_error_report_delivery.sql`; drain/inspect storage workers before
`20270206091000_atomic_storage_job_open.sql`. The migration-ledger discrepancy
also remains unresolved. **No production migration, job cancellation or data
write was performed.** Production rollout authorization/reconciliation is needed;
this is a live-service blocker, not an unchecked future nice-to-have.

## Executed checks

- Frozen pnpm 10.34.9 install succeeded (Node 22.22.3).
- Workspace typecheck **6/6 passed**; main/admin production builds **2/2 passed**,
  with explicit synthetic deployment identity and no native/store build.
- Final full suite: **Node 1,132 passed / 1 skipped / 0 failed (1,133 total)**;
  **Vitest 89 files / 467 tests passed**.
- Schema suite: **70 passed / 1 skipped**, then **three further independent runs**
  each 70 passed / 1 skipped. Existing PGlite shims/live-concurrency limits remain.
- New isolated worker unit tests **13/13**; new Chromium integration **1/1** verifies
  saved offline rendering, a synthetic online tombstone clearing the saved copy,
  and a later offline 503. No production database or cache mutation. An initial
  harness assumption that an unconfigured article backend returns 404 was corrected:
  it correctly returned 500, so the final test intercepts a synthetic tombstone.
- Deployment/cache/asset diagnostics targeted Node tests **4/4 passed**.
- Local versioned HTTP assets **32/32 passed**, as described above.
- `pnpm audit --audit-level=high`: **no known vulnerabilities found**.
- Python credential-guard tests **8 passed**; tracked scanner zero finding locations
  when checked. No claim of provider-key rotation/history incident closure.
- `git diff --check` passes; generated main `next-env.d.ts` restored/excluded.

No paid-resource/DNS change, manual deployment, native/store build dispatch,
production migration/deletion or merge was performed by this continuation. All
remaining safe-purge, Redis/failover/measurement, incident, native/UI/SEO/language
and other Phase 1 work remains on the tracker, along with all of Phase 2.
