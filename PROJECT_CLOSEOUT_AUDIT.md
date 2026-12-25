# EPE LAWA — Project close-out audit: everything still left

> Historical audit, not a current security clearance or a project-closure decision.
> The active platform-upgrade program is tracked in
> [the phased implementation plan](docs/platform-upgrade/IMPLEMENTATION_PLAN.md).
> A Firebase client configuration exposure remains open: see
> [the incident record](docs/platform-upgrade/SECURITY_INCIDENT.md). Repository
> privacy, provider key rotation and historical cleanup are not completed.

Written 2026-11-26 on `arena/21447247-epe-lawa` (main `e572a70`, PR #441 merged).
Every claim below was **verified live** against the repository, GitHub Actions, the
production Supabase project (`igqmybuiovaxqmrteebd`) and Vercel (`epe-lawa`) on this
date — not copied from stale notes.

The purpose of this file is the second half: **one numbered list of everything that
remains**, so it can be worked through item by item until the project winds up.

---

## 1. Verified done (do not redo)

| Area | State | Evidence |
|---|---|---|
| CI / security | Green | PR #441 all checks SUCCESS, merged as `e572a70`; audit gate clean after jsdom 27.4.0 / postcss-selector-parser 6.1.6 upgrades |
| Database backups | **Running and proven** | `db-backup.yml` daily to R2 — last 3 runs success, latest 2026-12-25 07:12 UTC; `db-restore-drill.yml` weekly — success 2026-12-20 (nothing to add; Admin → Backups shows the desk) |
| Scheduled jobs | 15 live in pg_cron | incl. `epe-live-auto-end`, `epe-ops-usage-check` (hourly alerts), `epe-ops-self-heal`, push/news/store/chat maintenance |
| Migrations | 251 applied live; head in sync with repo (`20270205093000_radio_push_reliability` = newest file) | historical ledger holds 27 rows with no repo file — bookkeeping only, listed as E2 |
| Website production | Current | Vercel prod deployed from `e572a70` on merge; `assetlinks.json` served; privacy policy 2.6 + `/delete-account` live (Play-pass) |
| Secrets / keys | Rotated Nov 2026; FCM V1 key in EAS; R2, Cloudflare Stream, Resend (`RESEND_API_KEY`), web-push VAPID, Firebase web config all present in Vercel envs (verified by name) | production.md §0, §11 |
| Android signing | Keystore exists — EAS produced AAB+APK successfully 5–6 Dec 2026 (`eas-release` green) | nothing to create |
| Store copy packs | Android §7 + `docs/app-store-listing.md` (every ASC field, privacy answers, export compliance, screenshots list) | ready to paste |
| Launch video | `marketing/launch-video/epelawa-launch-android.mp4` | merged |

---

## 2. The remaining list — take one by one

### A. Android release (the critical path)

- **A1. New production Android build (AAB + APK).** The installed phone build
  (`103e211`) predates the update popup, pointing tour and the 2026-12-15 fixes.
  One run of **Actions → Android release build**. ⛔ **Waits for your explicit go**
  (standing rule: nothing builds until you say so).
- **A2. Play Console account + app record.** §1, §5 — still "not started" per §0.
- **A3. Store listing on Play.** Copy §7; real-device screenshots (must show Live on
  Home, Past shows, Data usage); feature graphic.
- **A4. Play declarations.** Data safety form (§9.7 — includes Crash logs and private
  messages), IARC content rating (§9.4), News-app declaration (§9.6),
  foreground-service "Media playback" declaration (§9.10), reviewer test login (§9.2).
- **A5. `ANDROID_CERT_SHA256` in Vercel.** Verified gap: the live
  `/.well-known/assetlinks.json` serves an **empty fingerprint array**, so Android App
  Links cannot verify. The route reads only this env var. After the Play upload, copy
  the **Play App Signing** SHA-256 (Play Console → Setup → App signing) into Vercel and
  redeploy. (Until then, sideload builds verify with the upload key's SHA-256.)
- **A6. Closed test → production.** Personal account: 12+ testers × 14 days (§8);
  low-end device check (2–3 GB Tecno/itel) during the window; watch Android vitals.
- **A7. Test push + phone checks.** FCM V1 test push on the first new build (§10);
  adaptive bar + notification checks on a real phone (master-plan open item 11).

### B. Apple / iOS

- **B1.** Apple Developer membership (organisation; D-U-N-S if the company registers).
- **B2.** App Store Connect app record; then Supabase → Apple provider, client ID
  `com.epelawa.mobile` (no secret needed for the native flow).
- **B3.** `eas credentials --platform ios` once (distribution cert, provisioning
  profile, APNs key, ASC API key).
- **B4.** Vercel **`APPLE_TEAM_ID`** — verified gap: the live
  `/.well-known/apple-app-site-association` currently **404s** until this is set; plus
  repo variable **`ASC_APP_ID`** for the TestFlight submit step.
- **B5.** Run `ios-release.yml` (manual only; falls back to version 1.0.0 while no
  `mobile-v*` tag exists — safe), TestFlight testers, then ASC submission using
  `docs/app-store-listing.md` field by field.
- **B6.** Payments store-policy decision for iPhone (listing prices/bank details are
  hidden on iPhone until you enable them in Admin Settings).

### C. Sign-in completion (small, do anytime)

- **C1.** Supabase → Google → Client IDs: add the Firebase web client
  `751874381073-pjh9847itoo5u8dsmkbmdf5aadms69c1.apps.googleusercontent.com`.
- **C2.** Firebase Android app: confirm **every** signing SHA-1 is registered
  (EAS upload keystore **and** Play App Signing key once Play re-signs).
- **C3.** Optional iOS Google OAuth client → `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID`
  (safe to skip: the web-sheet fallback works).

### D. Rights, legal, spending

- **D1.** Radio rights: Guts FM (O12) + the official stream URL; written permission
  before relaying Radio Lagos / Eagle FM; licences for third-party clips inside a
  broadcast **before** offering downloads.
- **D2.** Independent E2EE audit (§9 known limitation; budget/time decision).
- **D3.** **Branch protection on `main`** — 1-minute owner win (Settings → Branches).
  The sandbox cannot read or set it; recommended: require PR + `CI / verify` +
  CodeQL. ⚠️ Until then, direct pushes to `main` are technically possible.
- **D4.** Final legal details (owner decisions; privacy policy and deletion are done).
- **D5.** Spend caps: Vercel → Spend Management; Supabase → billing emails + spend
  cap; Cloudflare → R2 billing notification (§3 of scale-and-recovery).
- **D6.** Plan decisions: Supabase free-tier limits are assumed by the usage alerts
  (SQL to raise them on a paid plan is in §3); Vercel is on Hobby — upgrade only if
  you need team seats/cron limits.

### E. Repo-side tasks (I can do these — say which to start)

- **E1. ✅ DONE (this branch).** Dependabot configured for real — weekly
  github-actions + npm for the root workspace and every package manifest,
  minor/patch grouped.
- **E2. ✅ DONE (this branch).** `backend/supabase/migrations/LEDGER_RECONCILIATION.md`:
  251 live ledger rows vs 224 repo files fully explained (91 matched + 160
  tooling-era rows whose SQL is preserved in the ledger/backups, full manifest
  included). Decision recorded: repo files stay the canonical rebuild source; no
  SQL duplication. (The original "27 rows" estimate was wrong — the live diff
  found 160; see the doc.)
- **E3. ✅ DONE (this branch).** Map AI directions work offline: every successful
  router answer is saved on the phone (capped at 10, one week) and on failure the
  map redraws the saved road route, dashed + grey, labelled "saved route
  (offline)", with no travel time invented (`ok:false, seconds:null`). Journey
  mode already had its own week-long route cache — parity is now complete. Test:
  `frontend/tests/mobile-map-ai-map.test.mjs`.

### F. Explicitly deferred (not close-out blockers)

- **F1.** Calls in the Square — decided "not now". ✅ Confirmed still deferred
  (2026-11-26) — no code exists or is planned for this release.
- **F2.** Real listing prices — ✅ verified live (2026-11-26): "1 day" is ₦2,000
  and active; 1 week → 12 months are priced 0 until the owner sets real prices in
  Admin when payments go live. Owner business decision; nothing to change in code.
- **F3.** ✅ VERIFIED (2026-11-26), no action needed now: the Resend email
  pipeline **works in production** — last 10 days show enquiry 8 sent / 7
  delivered, support 4 sent / 3 delivered (plus 1 bounce + 1 delay, normal), and a
  signup code delivered 15 Dec (`auth_email_events`). The **weekly digest send is
  intentionally dormant**: the admin digest pages were withdrawn by the owner
  (commit `43835ed`) and `frontend/tests/digest-send.test.mjs` guards the shared
  mailer as dormant. When it is ever revived, note: `sendWeeklyDigest` calls
  `staff_digest_snapshot` through the service role, which `has_capability` (owner
  or staff grants only) refuses — a service-role snapshot variant must be added
  first, then a cron route following the `news-retention` pattern.

---

## 3. Suggested order

1. **Your go for A1** (the build gates A3–A7 and the phone checks).
2. While the build runs: **D3** (1 min), **C1 + C2** (minutes), **E1/E2** (my PRs).
3. A2–A4 paperwork in parallel; **A5** right after the Play upload.
4. A6 (14-day clock) starts as soon as the closed test is up; **B-track** whenever
   the Apple membership exists; D1/D5/D6 are independent.
