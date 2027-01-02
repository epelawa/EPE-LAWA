# Browser gate repair — PR #474

> **Status update after PR #474/#475:** both PRs are merged; new work continues from
> `main` through a new task branch/PR. The original branch/test/awaiting-check
> statements below describe delivery-time evidence. Final PR head `37adec5` passed
> its executable CI/security/mobile/audit and public 102/staff 6 browser checks.
> Main CI/mobile/browser passed on `b897e50`, but production audit
> [53220171203](https://github.com/epelawa/EPE-LAWA/actions/runs/53220171203) failed;
> its retrieved log shows cached Next.js chunk 404s, so deployment skew is suspected
> but not proven. At the 2027-01-02 read-only audit, eleven repo migration files had
> version prefixes newer than the production ledger head and required reconciliation.
> See [the current checklist](REMAINING_WORK.md). Neither phase is complete.

## Completed source/verification

The failed remote run `53149661855` reported two route-sweep failures and seven
flaky tests. Public `next dev --webpack` crossed its memory restart threshold,
leaving in-flight requests with `ERR_CONNECTION_REFUSED`. Disabling threshold
restarts was tested and rejected: the compiler then exhausted its 1536 MB heap.

The public harness now reuses the isolated production build/start runner used by
the staff suite. It refuses operator `.env` files, passes an allowlisted synthetic
environment and trusts only its temporary local fixture CA in Node. HTTP fixture
mode control and HTTPS data reads share one handler. Existing browser assertions
remain, including exact fixture-origin enforcement. No action replay, server
restart loop or assertion-skipping fallback was added. Public servers are never
reused, preventing an unrelated process or stale build satisfying readiness.

Fixture isolation differs intentionally from deployed caching: the guarded local
cache adapter retains no ISR/fetch entries, and the synthetic homepage renders
dynamically to exercise Suspense streaming with a deliberately slow response.
The adapter rejects all but the explicit local TLS URL and smoke flag. This suite
is **not** evidence of production CDN/Redis/ISR effectiveness. Production builds
without that flag retain the existing cache configuration and 300-second homepage
revalidation. Browser/service-worker offline storage is not disabled.

The permission-guide geometry test now waits for its finite card entrance
animation. The guide also leaves 4 px clearance above the measured card edge;
the existing five-device geometry assertions are unchanged.

## Executed checks

- Public production browser suite: **102 passed**, no retries (6.7 minutes).
- Staff production browser suite: **6 passed**, no retries (1.9 minutes).
- Standard `pnpm build` with 1536 MB heap: both apps passed.
- `pnpm typecheck`: six workspaces passed.
- `pnpm test`: Node **1149 passed / 1 skipped**, Vitest **625 passed / 107 files**.
  Runner isolation/cache-guard regressions are included.
- `git diff --check`: passed before commit.

Earlier intermediate runs were not green; the completed runs above supersede
those local attempts. GitHub Browser smoke run `53160936585` subsequently passed at repair commit
`8a497ea` (7m59s), along with CI, CodeQL, mobile quality and production audit.
Vercel remained pending; see [preview evidence](PHASE1_QUEUE_SAFETY.md#browserpreview-gate-evidence).
Later commits still require their own checks.
Do not merge based solely on these local checks. No production/provider changes,
migrations, native build or destructive activation were performed.

## Phase status

This closes the local browser-gate repair, not overall Phase 1. Credential-incident
closure, durable safe queues, production/cache/provider evidence, destructive
workflow acceptance, native/accessibility acceptance and the rest of the
[remaining-work list](REMAINING_WORK.md) are still open. Phase 2 is not complete.
