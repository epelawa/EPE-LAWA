# Phase 1 — batch 3: weather integrity, directory sizing, storage guardrails

Continuing [PR 470](https://github.com/epelawa/EPE-LAWA/pull/470) on
`arena/f2c16d2e-epe-lawa`. **Neither phase is complete.** The full scope remains
in [DELIVERY_TRACKER.md](DELIVERY_TRACKER.md). No production deletion, migration,
deployment, native/store build or merge was performed.

## Weather audit and repair

The audit distinguished Home's fixed Epe-town point from the full screen's selected
town or optional device location. Previously absent values became zero/clear sky,
and download time could suggest current conditions even for old model data.

- Shared bounded response parsing keeps missing optional measurements, weather
  codes and day flags unavailable. A missing/invalid current temperature rejects
  the response instead of inventing a measurement. Arrays retain index alignment;
  invalid/duplicate dates and times are discarded, with bounded forecast windows.
- Forecast requests explicitly specify Celsius, km/h, millimetres, ISO timestamps
  and Africa/Lagos. Labels distinguish **model time** from **download time** in WAT;
  undated or older-than-three-hour conditions are labelled saved/older, not live.
  Model estimates are not local station observations or a guarantee of accuracy.
- Forecast and Home use the same Epe-town constant. Coordinate-aware `forecast-v2`
  keys prevent a second GPS selection reusing the first selection's cache.
  Daily summaries stop being labelled today after the Lagos date changes.
- Optional air-quality failure does not discard the main forecast; old/undated air
  quality is hidden. Probabilistic rain guidance does not assert that missing rain
  measurements mean dry weather. Map AI trip guidance requires three contiguous
  hours and current model/download ages; unavailable hours produce an honest limit.
- Location fixes must be finite/in range, at most 15 minutes old and report accuracy
  within 10 km. Current-fix waiting is bounded to 8 seconds, last-known fallback to
  2.5 seconds. A generation/ref guard ignores results after leaving/selecting a
  different town and prevents duplicate taps within an attempt. OS permission
  prompts are still owned by the OS and not forcibly dismissed.
- Optional GPS is rounded to two decimals before the direct provider request.
  The screen explains that approximate coordinates go to Open-Meteo. Home never
  uses device GPS. GPS forecast keys (new and legacy) are excluded from the offline
  disk snapshot; town forecasts remain available offline. In-memory GPS caching is
  still possible until query garbage collection; no claim of zero provider visibility.
- A foreground minute clock advances freshness offline and on resume, with timer
  suspension and listener cleanup while backgrounded/unmounted.

Executed tests cover parsing, missing/range/date/time values, WMO mappings, freshness,
Lagos day rollover, location-fix rejection, coordinate cache separation, GPS disk
exclusion and trip guidance. Actual network modules run with transport mocks to
check units, location, optional air failure, invalid shapes/HTTP errors and abort
cleanup. The actual Home card renders with native primitives replaced at the
boundary, checking saved/unavailable labels and previous-day suppression. Hook
boundary tests exercise foreground/background clock cleanup. **These are not native
permission/GPS/race, device accessibility, live-provider or coordinate-provenance
verification. Those remain outstanding.**

## Directory overflow

The prior committed-head production audit (run `51843676392`, job `160280081330`)
reported 239 passed, 2 skipped and 2 failed: live directory overflow of 190px at
360px and 160px at 390px, including retries. The ordinary isolated directory fixture
did not reproduce that live condition. The historical live root cause is therefore
**not proven**.

A separate adversarial regression injects an unbroken synthetic sponsor name into
the browser DOM without mutating any database. Before repair, document scroll width
was 5,016px at a 320px viewport. Shared sponsor tracks/copy now shrink and wrap;
CTA width is bounded. The directory Discover grid and narrow summary columns also
respect the available width. Sponsor semantics, links and brand are unchanged.

The complete directory browser file passed **5/5** against an isolated synthetic
database: existing search/filter/sort/pagination/profile flows and responsive
checks, plus the new regression at 320/360/390/768/1440px. This is local repair
evidence, **not production verification** or a substitute for re-running the live
audit after an explicitly approved rollout.

Harness notes: bundled Chromium needed its bundled al2023 libraries. With this
Next dev-server setup, `localhost:3100` hydrated correctly while `127.0.0.1:3100`
did not; three earlier control failures on the latter are not counted as passing
or misclassified as confirmed application defects. Final 5/5 used localhost.

## Storage audit and prerequisite guardrails

Existing cleanup is reference-aware and preserves files less than a day old;
backups are separate. It is not the requested delete-all-content/backups control.
Two safety gaps were repaired before implementing larger destructive operations:

1. The previous check/count/insert opener could race. `storage_job_open` performs
   abandoned-job checking and insertion in one database transaction, using an
   advisory lock and a unique partial index for at most one running row. Only the
   service role may call it; authorization still happens in existing server actions.
   Missing migration/RPC failures do not fall back to the old opener.
2. Cleanup/compression refuse incomplete media inventories. Cleanup also refuses
   to delete anything if staged uploads cannot be completely inventoried, rather
   than silently skipping a failed staged listing and deleting the media subset.

### Required rollout order

Drain existing storage workers, inspect any duplicate running jobs, then apply
`20270206091000_atomic_storage_job_open.sql` **before deploying the opener**.
The index deliberately fails if duplicate running rows exist; the migration does
not silently cancel workers or touch R2. The existing ten-minute abandoned-job
threshold is retained, not a claim that arbitrarily suspended workers are fenced
from R2 after timeout. True distributed writer/purge fencing, upload completion and
backup-workflow coordination remain prerequisites for the broader purge feature.
Also retain batch 2's separate error-delivery migration-before-route order.

PGlite executes the real migration chain and tests role denial, busy responses,
index rejection, finished-job reopening, abandoned-job handling and invalid input.
This is **not a live multi-connection/storage concurrency proof**. Unit tests verify
RPC-only opening and zero deletes on incomplete/reference/staged-check failures.
Separate owner-confirmed content/backup purge UI, durable continuation, scope preview,
audit/partial-failure reporting and upload/backup race handling remain unfinished;
no destructive control is presented as ready.

## Executed verification

- Workspace typecheck: **6/6 tasks passed**; production web/admin builds **2/2 passed**.
  This did not produce a native/store build.
- Full `pnpm test` final run: **Node 1,128 passed, 1 skipped, 0 failed (1,129 total)**;
  **Vitest 86 files / 423 tests passed**. One further clock lifecycle test was then
  added and its file passed **4/4** (included three tests in that preceding full run).
- All migrations, including the storage opener, execute in the Node suite's embedded
  PostgreSQL schema tests; existing documented PGlite shims/limitations remain.
- Directory browser suite: **5/5 passed** (45.5s), synthetic fixture, localhost origin.
- Python credential-guard tests: **8 passed**. Tracked-working-files scanner:
  **0 finding locations**; not provider-key rotation or complete history scanning.
- An earlier combined run overlapped build writes and the HTTP foundation tests
  failed with fetch errors; the newly added render test also initially used the
  Node react-server condition incorrectly. Render tests moved to Vitest; the full
  suite was re-run after builds finished and passed as recorded above.
- Local evidence logs live under ignored `.cache/phase1-batch3/`; generated Next
  environment declarations are excluded from the patch.

Provider permissions/incident closure, Redis/Fluid/failover, native UI and GPS,
remaining offline/security/SEO/language work, safe purges and all Phase 2 delivery
remain on the tracker. No automatic merge or release approval is implied.
