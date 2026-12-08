# Evidence index

Where the proof for each claim in `docs/00-master-plan.md` lives. Claims must point at
a file, a commit, a test or a CI run (see `AGENTS.md`). Checked on 2026-11-26.

## CI on `main`

| Commit | What | Runs (all success) |
| --- | --- | --- |
| `460efdf` | PR #407 merged (items 4, 7–15) | CI 47976457106 · Browser smoke 47976457121 · Mobile quality checks 47976457091 · Android preview build 47976787079 |
| `932d939` | PR #406 merged (Map AI) | CI 47889209670 · Mobile quality checks 47889209650 |

View any run with `gh run view <id>`, or at `https://github.com/epelawa/EPE-LAWA/actions/runs/<id>`.

## Database (live project `igqmybuiovaxqmrteebd`)

| Claim | Evidence |
| --- | --- |
| Every migration in the repo is applied live and recorded | `supabase_migrations.schema_migrations`, checked against `backend/supabase/migrations` (latest `20270119091000`) |
| The audit trail cannot be edited, deleted or truncated, even by the database owner | `20270119090000_durable_audit_evidence.sql`; tests prefixed `20270119090000:` in `backend/tests/schema.test.mjs`; checked live (a no-op update by the owner is refused with `audit_events_append_only`) |
| The Danger-zone "Delete all data" keeps the audit trail and staff activity log | same migration; test "\"delete all data\" keeps the audit trail" |
| Deleting a member writes its evidence first (SHA-256 of the email, never the email itself) | same migration; test "deleting a member leaves evidence" |
| The archived forum no longer feeds profile counts or follows; it never stored media | `20270119091000_forum_archive_counts.sql`; test prefixed `20270119091000:` |
| Audit trail kept 24 months | `20261102190005_audit_events.sql` (retention); the append-only trigger allows only that deletion |

## Browser and app evidence

| Area | Folder | Notes |
| --- | --- | --- |
| Route audit (screens, before/after data, scripts) | `docs/route-audit/` | see its README |
| Homepage audit (Lighthouse, CLS/LCP scripts, screenshots, `*-report.json`) | `docs/homepage-audit/` | the `*-report.json` files are in `screenshots/before` and `screenshots/after` |
| Browser smoke tests | `frontend/tests/browser-smoke/` | run by the "Browser smoke" workflow |
| App checks | `frontend/tests/mobile-*.test.mjs`, `frontend/apps/mobile` vitest | run by "Mobile quality checks" |

## References in the root reports

The root reports (`AUDIT_BASELINE.md`, `COMMIT-LOG.md`, `HOMEPAGE_*.md`, `PLATFORM_UI_*.md`,
`ROUTE_*.md`, `TURN4_PLATFORM_REPORT.md`, `production.md`) are snapshots from before the
Square chat hub replaced the forum. They still describe the forum and Plerdy. They are
history, not the current state; the master plan is. Their file paths are written relative
to an app folder. They resolve as follows:

| Written as | Actual path |
| --- | --- |
| `webp/fish-statue-epe-1280.webp`, `webp/new-epe-road-1280.webp` (HOMEPAGE_AUDIT) | `frontend/apps/main/public/home-hero/optimized/webp/` |
| `-report.json` (HOMEPAGE_AUDIT) | `docs/homepage-audit/screenshots/{before,after}/*-report.json` |
| `slide.webp` (HOMEPAGE_IMPROVEMENT_PLAN) | not a file: the code property `slide.webp` in `components/hero-carousel.tsx` |
| `manus-routes.json` (PLATFORM_UI_IMPLEMENTATION_PLAN, ROUTE_CHANGELOG) | `frontend/apps/main/public/manus-routes.json` |
| `brand-logo.png` (COMMIT-LOG) | `frontend/apps/main/public/brand-logo.png` (and the admin copy) |
| `lib/hero-images.json` (AUDIT_BASELINE) | `frontend/apps/main/lib/hero-images.json` |
| `/hero/optimized/webp/*.webp` (docs/hero-image-sources.md) | `frontend/apps/main/public/hero/optimized/webp/` |
| `epelawa-data-usage.v1.json` (docs/DATA_SAVER.md) | on the phone only: `data-usage.v1` in `mobile/src/features/data/meter.ts`, saved as `epelawa-<name>.json` by `mobile/src/lib/storage.ts` |
| PNG names in PLATFORM_UI_VISUAL_REVIEW | all found under `docs/` (mostly `docs/route-audit/interactions/screens/`) |

## Not in the repo (owed outside it)

- §18 adaptive navigation device checks (a phone and a tablet, both orientations): owner checklist.
- Production app build 1.0.1: manual (`android-production.yml`, workflow_dispatch).
- Restore drill, branch protection, final legal details, E2EE audit, Guts FM radio rights (O12): owner tasks in the master plan.
