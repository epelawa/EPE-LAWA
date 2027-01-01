# Phase 1 batch 10 — viewing-cost controls and support spam protection

Repository implementation on `arena/01710698-epe-lawa`, continuing draft PR #472.
Not a production deployment, migration application, provider change or native release.
Neither overall upgrade phase is complete.

## Billing investigation: confirmed facts versus unknown usage

Cloudflare's official Stream pricing documentation
<https://developers.cloudflare.com/stream/pricing/> describes **aggregate video
duration delivered**, not broadcaster airtime. Ten viewers watching 100 minutes
each consume 1,000 delivered minutes. Staff WHEP previews, embedded players,
buffering/preloading, downloads and simulcast outputs can contribute; muting a
player does not stop delivery. R2/Realtime zero-charge lines are separate products.

The supplied invoice extract (IN-95734079, page 2) identifies Stream Basic viewed
minutes, but its pasted quantity/rate/total formatting is ambiguous. No account
analytics or full invoice was obtained. Do not infer exactly 4,000 minutes, an
overcharge, a compromise or a credential leak from it. No spammer marketing or
unsubscribe URL was opened and no real email was sent during verification.

Confirmed code findings:

| Surface | Before | Change / remaining boundary |
| --- | --- | --- |
| Native Home | Mounted muted live playback without a Watch tap; pause retained the HLS player | Discovery card only: opens Live; never imports or mounts a media player |
| Website Live | Watch-gated, but hidden tabs kept playing for two minutes | Immediate hidden-tab unload; no automatic restart on return |
| Website/native Live | Boolean watch intent could outlive the broadcast | Intent is tied to the selected broadcast ID; paused/background/blur states release playback |
| Shared website/staff WHEP player | Native pause did not close WHEP; in-flight SDP outlived unmount | Pause/hide closes peer and session, aborts pending requests, clears video source; explicit Resume required; waiting retries bounded |
| Native HLS / camera | Existing foreground/focus guards | Explicit Stop video; HLS native pause releases parent player; camera waiting retries bounded, hidden/pagehide aborts pending negotiation |
| Staff studio | Viewer preview already opt-in; local camera monitor is not a delivered viewer | Preserve opt-in preview, existing billing warning and presenter capture; shared WHEP cleanup applies |

Embedded third-party HLS iframe controls cannot guarantee zero internal buffering
on their own Pause button. The new outer **Stop video** control removes that frame;
hiding/leaving the page also removes it. A deliberate Watch click may incur
buffered minutes even if the user subsequently stops. Already delivered minutes
cannot be undone. Old installed apps retain their old behavior until updated.

This is not provider-level anti-hotlink enforcement. Public playback URLs can
still be copied/replayed independently of these UIs; signed playback/origin
restrictions require a separately designed provider-compatible rollout. The
live-only recording migration and physical provider/device purge from batch 9
remain unapplied/unperformed. No new public replay path was enabled.

### Account reconciliation still required

Use the full invoice and Stream delivery analytics for the exact invoiced window
and timezone. Compare delivered minutes per input/video with known shows, staff
previews and viewer sessions; examine copied URLs, recordings/downloads and
configured simulcast destinations. Reconcile any credits/proration and the plan's
unit display before attributing the dollar total. Set available usage alerts and
an operational budget; an alert is not a guaranteed hard spending cap. No account
settings were changed here. Do not share account/API secrets in chat.

## Public mail intake protections

Contact, advertising, correction and public support enquiries share
`submitEnquiry`; the support desk also exposes ticket open and private-link
recovery. All three mail-producing entry points now verify Turnstile **on the
server before ticket writes or mail dispatch**. A client-only widget is not trusted.

- Fixed Siteverify endpoint; no cookies, redirects or cached verification; five
  second hard deadline, no retry of single-use tokens, no token/secret logging.
- Validate success, canonical hostname, distinct action (`enquiry`,
  `support_open`, `support_find`) and challenge timestamp/age. Expired/reused/
  wrong-context challenges fail closed. Provider failure/missing production
  configuration saves no ticket and sends no mail.
- Existing honeypots, input validation, network rate checks and shared ceiling
  remain. Tokens reset after server responses, expiration, widget errors and
  manual Retry. Compact widget fits narrow form columns. Challenge is loaded only
  inside these forms, not globally or on sign-in/admin pages.
- CSP allows the exact challenge origin for public form scripts/frames/connect;
  nonce/strict-dynamic policy and the standalone admin policy remain intact.
- Cross-network recipient guard: three admitted public mail requests per normalized
  address per hourly bucket, across enquiry/open/recovery. Domain-separated HMAC
  fingerprints reuse the existing service-role-only `enquiry` rate-limit scope;
  addresses are not stored in rate buckets. Network and recipient checks both
  debit the same **100/hour shared scope** (so fully accepted new requests can
  consume two units each). Refused attempts can also consume the network budget.
  This is deliberately conservative, not a promise of 100 accepted tickets/hour.
- One requester acknowledgement plus one staff notice, not two acknowledgements
  plus a notice. Storage success survives mail-provider failure and reports the
  acknowledgement status honestly. No arbitrary support subject is echoed in the
  initial acknowledgement or link-recovery email body.
- Ticket recovery keeps its generic answer for unmatched and capped recipients;
  private ticket tokens are still required for replies. Recovery provider delivery
  remains best effort; success text is not proof the email reached an inbox.
- Privacy source, offline mobile copy and editable-page defaults disclose the
  new security processor. Existing production legal-page overrides may need an
  approved matching edit; repository fallback changes do not overwrite them.

Turnstile is abuse friction, not proof that the submitter owns the supplied email
address. Human spam, solved challenges, account abuse and other existing forms
are not universally eliminated. This slice does not add a site-wide challenge to
authentication, newsletters, listings, uploads, or every historical mail path.

## Authenticated native support

Native RPCs remain authenticated and do not require a browser-only challenge.
Forward migration `20270207090000_support_abuse_guards.sql`:

- Serializes the existing five-ticket rolling-hour check with a per-member
  transaction advisory lock so concurrent calls cannot pass the count together.
- Bounds customer messages to 30 per member per rolling hour (opening messages
  count), serialized across owned tickets. Refuses banned members' replies.
- Preserves private ownership checks, closed-ticket rules, attachment validation
  and authenticated-only ACLs. No direct requester email-sending path was added.

**Migration not applied.** Reconcile the target's migration ledger and review the
forward definitions before approval. PGlite fixtures test behavior/ACLs, not a
production schema snapshot or a multi-connection load test. The existing staff
notification/AI support system can still generate follow-up messages; admission
limits are not a comprehensive monthly outbound-email budget.

## Required configuration and rollout order

1. Create a production Turnstile widget with the actual website hostname(s)
   restricted in Cloudflare. Use a separate appropriately restricted preview
   widget/configuration if required. Do not use test keys for real production.
2. Set **both** `NEXT_PUBLIC_TURNSTILE_SITE_KEY` (public build variable, included
   in Turbo cache inputs) and `TURNSTILE_SECRET_KEY` (server-only runtime secret)
   in the main website's environment. Keep `NEXT_PUBLIC_SITE_URL` the exact
   canonical HTTPS origin used by that environment and `FORM_RATE_SECRET` at
   least 32 bytes. Do not put the secret in any `NEXT_PUBLIC_` variable, Git or chat.
   Only fully unconfigured ordinary local development is exempt. All Vercel
   deployments and production mode fail closed without valid configuration.
3. Rebuild/redeploy after public-key changes. Verify widget success, rejection,
   expiry/retry, CSP and submission on the real hostname using an authorized test
   mailbox; check provider acceptance and actual receipt separately. This external
   verification was not performed in the sandbox.
4. Review/apply the native-support forward migration through the approved migration
   process; do not replay the historical migration directory blindly. Verify member
   open/reply/ownership and throttling against that target before broad release.
5. Review PR checks (including CodeQL), approve web rollout and separately build/
   test/release native binaries. No automatic merge, production mutation, provider
   purge or store release is authorized or performed by this batch.

## Executed local verification

| Check | Result |
| --- | --- |
| Frozen dependency install | Passed initially and after the scoped minimatch tooling patch |
| `pnpm typecheck` | 6/6 tasks passed |
| `pnpm build` | Main and admin 2/2 passed |
| `pnpm test:node` | 1,145 passed, 1 skipped, 0 failed (1,146 total) |
| `pnpm test:unit` | 104 files / 607 tests passed |
| Final focused verification/mail/WHEP/CSP/display regression run | 9 files / 65 tests passed, subset of unit total |
| Credential guard Python tests / staged tracked scan | 8 passed / zero finding locations (targeted scanner, not a secret-free guarantee) |
| `git diff --check` | Clean |
| New support migration PGlite tests | 2/2 passed, included in Node total |
| Android offline JS/Hermes export | Passed initially and after tooling patch; one 9.5 MB bundle, ignored `.cache/batch10-android-patched` |
| Final `pnpm audit --json` | Zero known advisories at execution time; not a security guarantee |

Earlier regression runs found stale assertions requiring Home autoplay, banning
all challenge CSP origins and expecting three emails, plus outdated generated
legal copies. Assertions now test the revised behavior; legal copies regenerated.
The first full Node run also lacked usable production builds; after build and
regression fixes the full Node suite passed. No failures were suppressed.

New tests cover server challenge failure/configuration/context/expiry/deadline,
widget lifecycle, recipient keys/limits, direct server-action refusal, generic
recovery, duplicate mail removal, WHEP pause/hide/late-resolution cleanup and SDP
abort/resource deletion. Tests use synthetic data/mocked network; no provider
stream or real mailbox was used. No fresh real-browser/real-device/Cloudflare
billing experiment, native binary compile or iOS build was performed.

The five prior CodeQL high annotations were in test URL/script regexes. This
batch replaces URL matching with parsed URL predicates and script extraction with
DOMParser. These are source remediations, **not a claim of a clean CodeQL rerun**;
remote checks for the new commit remain a merge gate.


### Follow-up dependency audit

The fresh registry audit found one moderate build-tool advisory:
`GHSA-p9q2-3w37-w9wr`, minimatch mergeRows compile-time CPU denial of service.
Updated the **existing scoped** `@expo/fingerprint>minimatch` override from
`^11.0.8` (resolved 11.0.10) to patched **11.0.25**, with its two glob-helper
patch updates and the shared lockfile. No blanket dependency upgrade or scanner
suppression. Frozen install then passed and the registry audit reported zero
known vulnerabilities. All 607 unit tests and the Android offline Hermes export
were rerun successfully after this tooling-only patch; the full Node/typecheck/
web-build evidence above precedes that patch. GitHub's default-branch alert banner
still reported eight alerts on push; local branch audit results do not close
those alerts or replace remote checks.
