# Phase 1 — batch 4: privacy-preserving breached-password checks

Continuing [PR 470](https://github.com/epelawa/EPE-LAWA/pull/470). **This is not
completion of Phase 1 or Phase 2.** Remaining scope is preserved in
[DELIVERY_TRACKER.md](DELIVERY_TRACKER.md).

## Audit

- The read-only connected provider auth configuration reports
  `password_hibp_enabled: false`. The connected update tool does not expose this
  field, so **no provider configuration was changed**. Only the relevant finding
  is retained here; the raw auth configuration is not written into the repository.
- Existing signup is custom: the server stages a password hash against a specific
  email challenge; the service-only password-apply RPC installs it after email
  verification. A provider setting alone would not cover that custom path.
- Member password writes were audited across signup, session-based new password,
  the custom reset/staff invitation link, web account-security change, and mobile
  reset/change. Administrative invitations create users without a password and
  finish through the checked invitation-link flow. The separate banned AI actor's
  generated random credential is not a member-selected password flow and is unchanged.

## Implemented

A shared **server-only** helper calls the established HIBP Pwned Passwords padded
range endpoint. SHA-1 is used solely for that lookup protocol, not for storing an
account password or changing the existing password-storage design.

- Only the first five hexadecimal digest characters leave the EPE LAWA server.
  The password, full digest, suffix, email and account identifier are not sent to
  the lookup service. Responses are compared locally and never cached by this
  helper. Requests use no credentials, no-store, padding and refusal of redirects.
- Four-second abort covers response headers/body; the response is bounded to
  256 KiB while reading. HTTP/rate-limit/network/invalid-encoding/malformed,
  empty or padding-only responses are **unavailable**, never a clean result.
- No candidate or provider error is logged/surfaced by the helper. The third party
  can still see a server IP and five-character prefix; k-anonymity is not a claim
  of perfect anonymity. Infrastructure may record outbound metadata according to
  its own policy. There is no new account/IP tracking or stored password-check history.
- A listed password receives a fixed explanation: it appears in known breach
  lists, choose a unique one, and **this does not mean the EPE LAWA account was
  breached**. Absence is not represented as a safety guarantee.
- On check failure, new signup/password setting is refused with a retryable
  explanation. Existing sign-in, Google/Apple auth and remembered sessions are
  unchanged; an HIBP outage does not lock members out of existing credentials.
  This consciously adds up to four seconds and an availability dependency to
  new-password submission; no silent fail-open or unsupported claims of checking.
- Checks happen after existing local validation/rate admission. Signed-in changes
  retain current-password verification. Web custom reset/invitation links are
  checked after peeking but **before consuming**; mobile reset checks before
  consuming the email code. A listed password or range-service outage therefore
  does not spend those credentials. Existing post-success session/email behavior
  and token authority are preserved.
- Web/mobile signup is checked before account creation/password staging/sending.
  Resending an existing challenge does not introduce a new candidate password.
- Mobile receives field-specific 400 responses for listed choices and 503 for an
  unavailable check. Web forms preserve their existing error-state contracts.
  Safe provider `weak_password` / `pwned` codes also receive allowlisted messages;
  raw provider messages remain hidden.
- Existing password strength hints now explicitly say that strength hints are not
  a breach check and explain the short-prefix lookup on submission. No password is
  sent to the breach service while typing.

## Release blockers / boundaries

1. **Provider-wide direct Auth API coverage is not enabled.** An authenticated
   client can still call the provider's password API directly; these application
   checks are not a claim to enforce a provider-wide policy. The owner must review
   the provider's leaked-password setting, plan entitlement and semantics through
   a supported control. No unapproved plan purchase or tool-schema bypass was used.
   Keep the custom signup check even when provider-wide protection is enabled.
2. This sandbox's outbound host allowlist excludes the HIBP endpoint and live
   Supabase Auth calls. All lookup tests use synthetic responses. Live padded
   endpoint connectivity/latency, deployment egress, provider enforcement and
   real web/mobile/staff-invitation flows must be verified before release.
3. Pending signup attempts created before this change contain only the existing
   password hash; they cannot be retrospectively range-checked. No password hashes
   are submitted to a new service. Historical pending challenges require a rollout
   decision (expiry/restart), not a false claim of retroactive coverage.
4. The check reports password-list presence, not an account breach, and does not
   scan any member database or transmit an entire password list.

## Executed verification

- New targeted tests: **30/30 passed** (12 transport/parsing/privacy contracts;
  18 actual server action/route contracts with external boundaries mocked).
- Actual action tests cover refusal before signup creation/staging/mail, web
  session-reset update, web current-password change, reset and staff-invite links,
  mobile signup/reset/change, outage distinction, no token spend on refusal,
  invalid-token/rate/local-validation/session denial and a successful checked change.
- Full final suite: **Node 1,128 passed, 1 skipped, 0 failed (1,129 total)**;
  **Vitest 88 files / 454 tests passed**. This includes batch 3's clock lifecycle test.
- Workspace typecheck **6/6 passed**. Main/admin production builds **2/2 passed**
  (admin build reused its unchanged cache). No native/store build.
- Tracked-working-files credential scanner: **zero finding locations** when run;
  not a complete credential/history/provider-rotation audit. `git diff --check`
  passes. Generated Next environment declarations excluded.
- An earlier full run failed one source assertion that demanded the old generic
  reset error instead of the safe provider-code mapper. The assertion was updated
  to the allowlisted mapper and final full suite re-run successfully.

At preceding commit `3ab7249`, GitHub reported CI verify, CodeQL, Mobile quality and
Production audit success (live audit run `51846739969`); Browser smoke and Vercel
were still pending when checked. That live audit passing does not establish the
historical overflow cause, prove deployment of these changes, or certify batch 4.
New pushed-commit checks must be reviewed separately. PR remains open/unmerged.

No production configuration/migration/deletion/deployment, native/store build,
plan change or merge was performed. Safe R2 purges, Redis/Fluid/failover, remaining
offline/SEO/language/rendered/native work, incident closure and all Phase 2 remain.
