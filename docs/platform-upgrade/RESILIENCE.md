# Redis, independent CDN and Vercel-outage resilience

## Status

The user has requested Redis and continued service during a Vercel outage. That supersedes the previous product deferral of Redis, but **no Redis instance, independent CDN, failover host or DNS policy has been provisioned or verified by this change**. There is no claim of outage independence or measured availability improvement.

Existing source uses Vercel/Next page caching, R2 media, public-data reads from Supabase and bounded offline copies in web/native clients. A search of the main app found no existing Redis integration to extend. Vercel project metadata was truncated, so the absence of deployed cache credentials cannot be asserted from that response.

## Critical distinction

Redis accelerates reads and can preserve a bounded last-known-good dataset. It cannot serve an HTTP request while the only application origin is down. Likewise, another CDN that simply proxies Vercel without an independently usable origin cannot provide full dynamic availability. Saved mobile data does not guarantee that login, chat, payments, server APIs or uncached web visits work during an outage.

A design that meets the request needs three distinct layers:

1. **Independent edge/CDN and health-based origin routing**, not hosted solely on Vercel.
2. **Warm secondary application origin**, built from the same reviewed commit with the necessary runtime configuration and independently reachable media/static assets.
3. **Shared external Redis for eligible public projections**, with short timeouts, bounded stale reads, publication-aware invalidation and direct database fallback. Redis must not become the only source of truth or a new single point that blocks every request.

Supabase, the radio stream and external video/map providers remain independent availability dependencies. No architecture can honestly promise that every operation continues through every provider outage.

## Recommended rollout (requires infrastructure approval/access)

- Choose an independent CDN/DNS owner, secondary hosting provider/region, Redis provider/region, spend ceiling and target RTO/RPO. Example architecture for evaluation: independent edge routing plus a containerized Next origin and managed Redis; this is a proposal, not a deployed service.
- Inventory all runtime dependencies: same-origin `/admin` re-exports, auth redirects/cookies, Server Actions, cron routes, Supabase allowlists, CSP/COOP/CORS, R2 URLs, Next image processing, public fonts/media, request deadlines and environment variables. Never mirror private pages to public object storage.
- Build and test one immutable revision on both origins. Verify the existing Next middleware/proxy behavior, output tracing, monorepo packages, revalidation and static asset paths on the alternate host. Copy no production secrets into images or Git.
- Configure build/static asset retention across failover so an old HTML document can still retrieve its hashed JS/CSS. Test client navigation/RSC cache keys as well as direct HTML.
- Keep the existing canonical HTTPS host; route through independent edge health checks and restrict unintended direct-origin bypass. Validate certificates and auth callback domains before any DNS cutover.
- Start failover in read-only public-content mode. Enable sensitive dynamic workflows only after host-agnostic session, CSRF/origin checks and stateful-operation tests pass. If those fail, show an honest unavailable/read-only state rather than acknowledge lost writes.
- Crons/webhooks must run exactly once logically across hosts: preserve nonce/idempotency/deduplication and avoid double scheduled notifications, billing or retention actions. In-flight Server Actions and build-specific identifiers require explicit failover testing, not assumptions.

## Redis integration contract

Implement in a tested server-only shared public-data cache consumed by actual page/API readers; do not add an unused adapter or expose a cache token to `NEXT_PUBLIC_*`/native bundles.

- Cache only allowlisted, verified public projections, not raw service-role query results, role-targeted announcements, preview data, profiles, account settings, messages, location history, sessions or payment operations.
- Keys include schema/content revision, query/filter normalization and relevant locale/platform/version. Bound key/value sizes, key count, TTLs and query cardinality. No email, token or IP in keys.
- Use a short network deadline and validated response envelope. On Redis timeout/error/corruption, fall back to the existing authoritative read; cache failure must not hang navigation or turn auth into success.
- Successful public-data reads may populate fresh + maximum-stale envelopes with an `asOf` timestamp. Never cache an error as empty content or overwrite last-known-good data with a failed read.
- Maximum stale windows are per content type. Notices with end times must expire at their end time. Withdrawn/legal/moderated data cannot be served indefinitely as stale. When a safe withdrawal check is unavailable, prefer an unavailable state over knowingly stale sensitive content.
- Publication/unpublish/edit/archive actions must invalidate Redis, Next caches and independent CDN entries. Account for edits originating in the mobile admin and database RPC paths, not just web Server Actions. Use durable revision/invalidation events and test missed-event recovery.
- Separate public cache from critical rate-limit/nonce/idempotency authority. Do not silently change existing abuse controls from fail-closed to fail-open just because Redis is down.
- Cache outages/invalidation/latency counters must redact keys/values that could contain content or identifiers. Expose aggregate health without returning credentials.

## CDN policy

Retain the existing small public-route allowlist (`lib/cdn-cache.ts`) as the starting point. Do not cache every page/API with a global rule.

- Bypass shared caching for Authorization, session-bearing/personalized responses, Set-Cookie, authentication/admin/dashboard/payment paths, mutation methods, drafts/previews and Server Actions.
- Handle RSC, prefetch, query string and content encoding variance explicitly. Never serve HTML in place of a React server component payload or the reverse.
- Use independent CDN stale-on-origin-error only for approved public GET/HEAD responses with a bounded TTL. Respect unpublish/expiry and propagate purge operations across providers.
- Fetch dynamic/private operations from the health-routed same-origin API. Browser/mobile clients must never be configured to call an operator's localhost. Existing installed apps may have fixed API hosts; identify these before claiming native failover parity.
- Add externally hosted health monitoring and a status/recovery runbook independent of Vercel. DNS propagation alone is not instant failover.

## Failure-injection acceptance tests

| Scenario | Required result |
|---|---|
| Primary origin unavailable | Uncached public navigation reaches independent secondary; cached public pages remain bounded/freshness-labelled where applicable |
| Primary CDN/provider-wide unavailable | Independent edge and secondary asset origin still function; no reliance on Vercel-only routing |
| Redis timeout/unavailable | Authoritative data read still works within budget; no cache credential leak or indefinite wait |
| Supabase unavailable | Safe saved-public read-only state where eligible; clear failures for login/writes, no fabricated success |
| Withdraw/expire item during outage | Expired notices never show; tested revocation/invalidation behavior for withdrawn public content |
| Origin switches mid-session | No cross-user response leak; auth/CSRF checks remain valid or fail safely; no lost acknowledged payment/message write |
| Dual cron/webhook delivery | Existing idempotency prevents duplicate side effects |
| Fresh and old installed app | Actual network-path dependencies and safe unavailable/offline behavior verified on Android/iOS |
| Primary recovers | Controlled recovery/hysteresis prevents routing flaps and stale data resurrection |

Record real measured recovery time and content age for each drill before choosing public availability claims. This plan is not proof any drill passed.

## External blockers

No independent CDN/DNS, secondary compute or Redis administration integration is connected. Supabase and Vercel permissions cannot provision these resources. Provider/account access and cost approval are required. Do not paste Redis credentials into chat: store them in the hosting secret manager and grant the integration appropriate access. No DNS or paid resource change should be made until the architecture and rollback are approved.

## Batch 5 repository guardrails (not failover certification)

Both Next apps use supported public deployment IDs, with both inputs included in
Turbo's build hash and the shared config helper in global dependencies. Local
production HTML/asset checks verify the version query on 32 script requests.
This does not provide independent hosting, retained old assets or provider skew
entitlement. Public HTML CDN overrides now bypass credentials/cookies and router,
action/data/range/no-cache variants, conservatively reducing shared-cache scope.
Saved article fallback bounds response-header waiting to eight seconds and handles
online removals; it does not make uncached/private operations available offline.
See `PHASE1_BATCH5_REPORT.md` for real evidence, failed attempts and remaining gates.


## Batch 6 bounded native public snapshots

The mobile public-read snapshot now caps actual UTF-8 JSON file bytes (including
framing) at 2,500,000, skipping individual oversized reads and preferring newer
reads. Oversized existing files are rejected before parsing. Ten executed tests
cover budget rules and native-module save/restore dispatch with mocked I/O;
this is not a device restart/low-memory/failover drill. Individual serialization
still allocates transient strings, and clear/write race stress remains open.
The unchanged successful/public/plain-JSON allowlist and no-mutation persistence
are retained. Vercel's ignored-build inputs now cover the shared deployment
helper and patches, so a relevant-only change can reach the existing build gate.
No provider routing, preview policy, retained-asset entitlement or independent
CDN/failover configuration was changed. See `PHASE1_BATCH6_REPORT.md`.


## Batch 8 native HTTP bounds (not queue/failover certification)

JSON response headers/body now share a finite attempt deadline, including error
bodies. Caller waiting ends even if the native transport ignores abort; that is
not a guarantee an already-dispatched server operation stopped. GET retries are
capped at two extra attempts; POST/DELETE never automatically retry. Unconfirmed
writes have an explicit uncertainty code and are not retried by the shared query
policy or transformed by the website admin-action catch into queued success.
The map stream retains cancellation until its reader/response are released.

Forty-five focused tests and an offline Android JS/Hermes export passed, plus the
full suite described in `PHASE1_BATCH8_REPORT.md`. Existing persisted admin-queue
and direct Supabase fallback paths still require idempotency/uncertain-state,
validation, honest persistence/capacity and real-device testing. No independent
CDN, Redis, DNS failover, live withdrawal guarantee or production migration was
implemented or certified by this batch.
