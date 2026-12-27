# Phase 1 batch 7 — staff browser-check investigation

Continuation of draft PR #471 on `arena/153b9447-epe-lawa`, following `c0ffa552`.
Phase 1 and Phase 2 remain incomplete. No merge, production write/migration,
provider-setting change, manual deployment or native/store build was performed.

## 1. Inspected CI failure

Browser run `51960645061` failed after batch 6. GitHub check annotations show:

- Public browser smoke: **90 passed** (9.9 minutes).
- Staff browser smoke: **4 passed, 1 failed** (3.2 minutes).
- Failure: `admin-dashboard.admin-smoke.ts`, confirmation flow, waiting for
  “The comment was updated on the story.” after confirming the edit and seeing
  a disabled pending button. The visible-success assertion expired at 12 seconds.

CI verify, CodeQL analysis/comparison, Mobile quality and the read-only production
audit passed at `c0ffa552`. Vercel remained pending and Supabase Preview skipped.
These are results for the previous commit, not evidence for the next commit.

Raw CI log retrieval again failed at the outbound results host. Check annotations
were retrieved successfully through the GitHub API. They identify the assertion,
but do not prove whether that CI action reached the stub, redirected slowly or
lost its development server. The exact CI failure mechanism is not asserted as
conclusively proven.

## 2. Local reproduction and harness repair

After installing temporary Chromium and its bundled libraries outside tracked
source, the isolated confirmation test passed against the original harness.
The complete original staff suite then reproduced infrastructure instability:
three tests passed; the route sweep lost its Next development upstream at the
`/roles` navigation; the following confirmation test could not navigate to its
page. Its page snapshot showed “Local Admin smoke upstream is unavailable.”
This is a concrete upstream-loss reproduction, not the identical CI assertion.
No OOM/heap diagnostic was emitted, so memory exhaustion is not claimed proven.

The fixture had been running `next dev --webpack` while compiling 37 staff routes
and dynamic action targets. It also contained restart-era GET/HEAD replay and
HMR proxy handling. The production-mode harness now:

- Runs a fresh `next build --webpack` before `next start` with the existing local
  HTTPS Supabase stub, synthetic key/session, staff cookies and capability gates.
- Keeps an explicit environment allowlist rather than inheriting operator or CI
  credentials. Sets `NODE_ENV=production`. Refuses `.env`, `.env.local`,
  `.env.production` and `.env.production.local` in the app directory so Next's
  file-based environment loading cannot override isolation.
- Forwards shutdown signals to the active build/server child, preserves build
  and server failure exit codes, and never starts after a failed build.
- Allows a bounded five-minute startup budget including compilation, rather than
  the old two-minute development-server budget. The workflow remains bounded at
  30 minutes; application assertions retain their existing limits.
- Removes the proxy's automatic GET/HEAD replay and development HMR upgrade
  handling. An upstream reset now surfaces as failure; POSTs are never replayed.

Next's bundled Playwright guide recommends testing production builds to more
closely match runtime behavior. This is test-infrastructure work: no production
application authorization, confirmation component, action or database behavior
was modified to obtain a green test.

## 3. Assertions preserved and strengthened

The staff suite still checks denied/unavailable permissions, unavailable counts,
keyboard navigation, narrow layouts, the full existing staff route sweep,
editable hashtags, publishing, confirmation dismissal, disabled pending state,
the success notice and **exactly one** synthetic comment-edit RPC.

Additional assertions check zero comment-edit RPCs after both Escape and Cancel,
a successful HTTP action response, and the `?result=edited` redirect before the
success notice. There are no test skips, configured retries, assertion removals,
automatic mutation replays or unconditional success responses added.

Eight new executable Node tests check build-before-start sequencing, isolated
environment, forwarded shutdown, build/server failure propagation, rejection of
all four operator environment files, and a real local HTTPS proxy receiving GET
and POST upstream resets with exactly one upstream attempt each. TLS uses the
exact generated local CA; an untrusted connection is also asserted to fail. Fixture keys
are generated in temporary directories; no real provider or member is used.

## 4. Executed verification

Node 22.22.3 / pnpm 10.34.9; frozen dependency installation passed unchanged.

| Check | Completed result |
|---|---|
| Original isolated confirmation browser test | 1 passed; not a reproduction of the CI failure |
| Original full staff suite | 3 passed / 2 failed, upstream unavailable during route sweep and next navigation |
| First production-mode staff suite | 5 passed in 2.4m, including build/setup |
| Final production-mode staff suite after proxy removal/additional assertions | 5 passed in 1.6m, including build/setup |
| New harness/proxy Node tests | 8 passed |
| `pnpm typecheck` | 6 / 6 tasks passed |
| Standard `pnpm build` after synthetic browser builds | main/admin 2 / 2 passed; not a native build |
| Full `pnpm test` after standard builds | Node 1,141 passed / 1 skipped / 0 failed; Vitest 91 files / 477 passed |
| Credential-guard Python tests | 8 passed |
| Tracked-file credential scanner | 0 finding locations; not a comprehensive absence guarantee |
| `pnpm audit --audit-level=high` | No known vulnerabilities reported |
| `git diff --check` | Clean |

The original browser setup first failed to resolve the package entry point and
then twice failed before executing assertions due to the bundled library path.
These setup errors were resolved by using the package's ESM entry and extracted
library directory; they are not counted as application-test reproductions.
Temporary Chromium is version 158.0.1; CI will use its configured Playwright
browser installation and must be inspected independently.

Ignored logs and synthetic representative screenshots are under
`.cache/phase1-batch7/`. Main `next-env.d.ts` generated by builds was restored.
The final staff route test visits all 37 existing routes, rotating through the
five supported widths; it does **not** render every route at every width.
The public suite was not rerun locally in this batch; its 90-pass result above
belongs to the inspected earlier CI run. New PR checks remain a release gate; inspected follow-up results are below.

## 5. Remaining blockers and scope

The prior confirmed missing diagnostic-v2 and atomic storage-job RPCs remain
production rollout blockers. This continuation did not requery private data,
reconcile the ledger, drain workers or apply migrations. Storage-worker drain and
duplicate-job review still precede the atomic opener rollout. No production
fallback or success condition was weakened.

Automatic `arena/*` Vercel previews remain disabled by existing configuration;
no pending provider check was overridden. Live asset retention, historical
HIBP-semantic review, credential incident closure, safe separate content/backup
purges, Redis, independent failover, native API/device verification, the broader
rendered UI/accessibility audit, SEO/language work and all other unchecked Phase
1 items remain open. Phase 2 is unchanged. This report is not release approval.


## 6. First post-push results and TLS test correction

At initial batch-7 commit `c3ed6ac4`, GitHub CI verify passed (4m55s), CodeQL
analysis completed (1m56s), Mobile quality passed (38s), and Production audit
passed (3m32s). Browser run `52084477517` then **passed** in 14m48s: **90 public
and 5 staff tests passed**, including the formerly failing confirmation flow.
This remotely verifies the production-mode harness on that commit, not only the
local temporary Chromium run.

The separate CodeQL comparison check `161049300509` correctly failed with one
new high alert: the new proxy unit test disabled certificate validation for its
self-signed local server. This was not a production TLS setting, but it is still
fixed rather than suppressed. The test now generates a certificate with the
correct loopback subject alternative names, trusts only that fixture CA, and
asserts a connection without that CA fails before any HTTP upstream request.
There is no certificate-validation bypass in the new test. The final full suite
was rerun after this correction and negative-path assertion: Node 1,141 pass /
1 skip / 0 fail; Vitest 91 files / 477 pass. The final corrected eight-test harness
suite also passed independently. No security alert was dismissed or excluded.

The TLS test correction requires a follow-up commit and independent new CodeQL
comparison. Earlier CI/browser successes must not be treated as an all-checks-
green claim for that next commit. Its latest result should be read from PR #471.


### Follow-up check refinement

At `3f19c86a`, CI verify passed (4m37s), CodeQL analysis completed (2m1s), Mobile
quality passed (41s), and Production audit passed (3m25s). The TLS-bypass alert
was no longer reported, but comparison `161055609369` flagged one medium
“File data in outbound network request” on the request options containing the
fixture CA. That file contains only the generated public certificate, not a
private key or payload. The test has now been made explicit: a private HTTPS
Agent owns the local trust configuration and is destroyed after use; request
options contain only the loopback destination, constant path/method, timeout and
agent. No file contents are application request data. The untrusted-connection
negative assertion remains. No scanner configuration/exclusion/dismissal changed.

The targeted eight tests and full suite were rerun after this agent-scoping
change: Node 1,141 pass / 1 skip / 0 fail; Vitest 91 files / 477 pass. Its new
comparison check still must be inspected before claiming the gate green.
