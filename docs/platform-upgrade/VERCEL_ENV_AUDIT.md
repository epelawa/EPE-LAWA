# Vercel environment and logging audit

Audit date: 2027-01-02 UTC. Project: `prj_iCr02kZMXVOclp2cww6KDPcdimPM`; team: `team_ieJzsCiKtLUIFGGHZKTX9apW`.

## Method and privacy

- Vercel project environment metadata was read with `filter_project_envs` and `decrypt: "false"`.
- Values were not decrypted, printed, copied, or changed. This document records names and targets only.
- GitHub Actions repository variable/secret reads were refused with `403 Resource not accessible by integration`. Organization variable/secret reads returned `404 Not Found`. No alternative route was attempted.
- The three open pull requests (#473, #468, #467) are Dependabot-owned. They were not closed or modified.

## Sentry: source added, provider setup missing

The main app already had privacy-preserving Sentry instrumentation. This task branch adds the same conditional instrumentation, request-error capture, and privacy-safe error boundaries to the admin app. Vercel currently has **no Sentry-related environment keys**, so Sentry remains disabled until the owner configures a project.

Required names to review and configure with the owner:

- `SENTRY_DSN`
- `NEXT_PUBLIC_SENTRY_DSN`
- `NEXT_PUBLIC_SENTRY_ENVIRONMENT`
- `SENTRY_AUTH_TOKEN`
- `SENTRY_ORG`
- `SENTRY_PROJECT`
- `SENTRY_READ_TOKEN`

`SENTRY_READ_TOKEN` is used by the existing Admin Operations provider check. DSN and auth-token values must be kept out of source, fixtures, logs, and pull-request text.

## Other missing names found by the comparison

These names are referenced by `.env.example` or application code but were absent from the Vercel metadata read. They are review items, not an instruction to create every value blindly; local test, EAS, and platform-provided variables are distinguished below.

### Production feature and provider configuration

- `ADMIN_ORIGIN`
- `AUTH_TOKEN_SECRET`
- `BING_SITE_VERIFICATION`
- `GOOGLE_SITE_VERIFICATION`
- `YANDEX_SITE_VERIFICATION`
- `ITAN_PDF_DELIVERY_ENABLED`
- `MANAGED_MEDIA_CLEANUP_ENABLED`
- `NEXT_PUBLIC_TURNSTILE_SITE_KEY`
- `TURNSTILE_SECRET_KEY`
- `SUPPORT_LINK_SECRET`
- `SUPPORT_TICKETS_ENABLED`
- `TRAFFIC_ATTRIBUTION_ENABLED`
- `UNUSED_IMAGE_CLEANUP_ENABLED`
- `UPSTASH_REDIS_REST_URL`
- `UPSTASH_REDIS_REST_TOKEN`
- `CLOUDFLARE_STREAM_LIVE_INPUT_UID`
- `NEXT_PUBLIC_SITE_IMAGES_FROM_R2`
- `PERF_LOG`

### Target coverage to review

- `NEXT_PUBLIC_R2_PUBLIC_BASE_URL` is present for production and development, but not preview.
- `NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA` is referenced by browser release metadata but is not present. Vercel platform commit metadata is separate; the browser-facing mapping still needs review.
- `EXPO_PUBLIC_*` names are mobile/EAS configuration, not automatically Vercel requirements. Review them in the mobile build configuration instead of adding them blindly to Vercel.
- `NEXT_PUBLIC_ADMIN_BASE_PATH`, `NEXT_PUBLIC_STANDALONE_ADMIN`, `NEXT_RUNTIME`, `NODE_ENV`, `VERCEL`, `VERCEL_ENV`, and `VERCEL_GIT_COMMIT_SHA` are framework/platform settings and are not missing provider credentials.

## Reviewer and PR status

- Open PRs #473, #468, and #467 are Dependabot updates and remain open because they are not session-owned work.
- Review comments on those PRs were automated Vercel, Strix, and CodeRabbit messages. Strix reported that its workspace trial had ended; CodeRabbit skipped bot-authored PRs. No actionable human reviewer requirement was found in the retrieved comments.
- PR #476 was merged at `c5d01e81099827a2c6edef346fd0e6c58414ba3e`; its Vercel check had been left pending at merge time and is not deployment evidence.

## Owner actions still required

1. Create or select the Sentry project and configure the names above with least-privilege tokens and appropriate production/preview targets.
2. Review the other missing feature/provider names and decide which are required, optional, local-only, or platform-provided.
3. Verify Sentry ingestion with a redacted test event after authorization; source instrumentation alone does not prove delivery.
4. Re-run this metadata audit after any owner-approved Vercel changes. Do not put environment values in this document or in GitHub comments.
