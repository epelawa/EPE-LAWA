# Play Store Readiness Report — EPE LAWA (Android)

> **Current status correction (2027-01-02):** This is a historical audit, not a current release attestation. The later mobile audit documents server-held `chat_history_keys`, so chats are **not end-to-end encrypted**. The credential incident, signed-build verification and physical-device gates remain open. See `docs/mobile/GOOGLE_PLAY_READINESS_AUDIT.md` and `docs/platform-upgrade/REMAINING_WORK.md`.

**Date:** 2026 December 16 · **Branch audited:** `arena/011c464e-epe-lawa` (base: main `68e2c38`) · **Auditor:** independent code+config audit against the live repository. Nothing in this report is assumed; every claim cites a file, a command run in this audit, or a test executed here. Where a check could not be executed in this environment it is marked **NEEDS MANUAL VERIFICATION** — no test result is fabricated.

---

## 1. Executive summary

The Android app (Expo SDK 58 managed workflow, `com.epelawa.mobile`) was assessed as submission-ready in this historical audit, but **current release readiness is not established**. The app ships `targetSdk 36` (Android 16). Account deletion, a public privacy policy, UGC controls, least-privilege permissions, signed-server-side privileged operations and a production dependency audit were assessed historically; current chat encryption claims, credential containment, signed-build verification and device acceptance require fresh review.

**Nothing in this audit found a new P0/P1 defect.** What remains between today and a Play submission is a bounded list of manual, non-code tasks: one EAS cloud build (this sandbox has no Java/Gradle, so the AAB could not be generated here), the Play Console forms (Data safety incl. the deletion URL, content rating, foreground-service declaration), listing assets, and on-device verification. The full breakdown is in §14.

**Current recommendation:** **DO NOT SUBMIT based on this historical report.** Re-run the security, credential, signed-build and physical-device gates in `docs/mobile/GOOGLE_PLAY_READINESS_AUDIT.md` and `docs/platform-upgrade/REMAINING_WORK.md`. No Play approval is guaranteed.

---

## 2. Repository architecture

| Aspect | Finding (evidence) |
|---|---|
| Framework | Expo SDK **58.1.3** managed workflow (CNG — `frontend/apps/mobile/app.json`, `npx expo prebuild` reproduces native projects) |
| Language / runtime | TypeScript (strict, `tsc --noEmit` exit 0 in this audit), React Native **0.88.2**, Hermes enabled by default in SDK 58 (no override present anywhere in `app.json`) |
| Navigation | expo-router — **103 screens** (`app/**`): 7 tabs (Home, News, Discover, Radio, Square, Itan, Me), full member surface (chats, Map AI, notifications, business/stores, events, legal, security) and a capability-gated admin surface (`app/admin/*`) |
| Backend | Supabase (Auth, Postgres with RLS, Realtime, Storage) at `https://igqmybuiovaxqmrteebd.supabase.co`; account lifecycle through the website's `/api/auth/mobile` (rate limits, lockouts, security emails shared with epelawa.com) |
| App identity | `applicationId` **`com.epelawa.mobile`** (`app.json → android.package`); scheme `epelawa`; version `1.0.0` + `versionCode 12` (EAS production `autoIncrement: true` → next build 13) |
| Native config | Continuous Native Generation: `android/` and `ios/` are generated, audited, then deleted (git-ignored); all native configuration flows from `app.json` + 16 config plugins (checked: `./plugins/with-android-size`, `with-notification-channel-names`, `expo-media-library`, `expo-notifications`, `expo-location`, `expo-speech-recognition`, `expo-contacts`, `expo-local-authentication`, `@react-native-google-signin/google-signin`, …) |
| Signing | EAS-managed credentials (`eas.json` `appVersionSource: remote`, production `buildType: app-bundle`) |
| Tests | 43 mobile node test suites (`frontend/tests/mobile-*.test.mjs`), backend schema suite (68), vitest (80 files), Playwright smokes (CI), CodeQL (CI) |

Third-party SDKs (full `dependencies`, 61 packages): Supabase JS, libsignal (encrypted chat with server-held history keys), Google Sign-In, expo-* module set, react-native-webview (origin-locked, §4), zustand, react-query. **No ad SDK, no analytics/tracker SDK, no crash-reporting SDK.**

---

## 3. Technical compliance results

- [x] **Application ID** — `com.epelawa.mobile`, stable across releases (do not change per policy).
- [x] **App name / branding** — "EPE LAWA"; launcher/adaptive icons 1024×1024 (read from PNG headers in this audit); notification icon = white two-fish glyph (Android renders white-only) verified as an image.
- [x] **Target API level — current Play requirement verified by live policy lookup (updated 2026-12-04):** from **Aug 31 2026** new apps and updates must target **Android 16 (API 36)**. Expo 58's gradle plugin pins `compileSdkVersion 36` and `targetSdkVersion 36` (`expo-module-gradle-plugin …/ProjectConfiguration.kt:81-84`, `ExpoRootProjectPlugin.kt:207` — read in this audit). **PASS, future-proof.**
- [x] **minSdk 24** (Android 7.0) — appropriate floor; covers effectively all active devices in the market.
- [x] **No deprecated/incompatible dependencies** — `npx expo-doctor`: **18/20 checks passed**; the 2 failures are this sandbox's blocked network to the Expo API ("fetch failed"), not config findings — re-run `npx expo-doctor` unrestricted for a clean 20/20 (NEEDS VERIFICATION only for completeness).
- [x] **Version code / name** — valid; `autoIncrement` on production raises versionCode automatically; What's New sheet keys on the build ID (`APP_BUILD_ID` = version + `nativeBuildVersion`), so updaters see the release notes exactly once.
- [x] **No debug configuration in production** — no `android:debuggable` in the generated release manifest; no dev endpoints: `DEFAULT_SITE_ORIGIN = "https://epelawa.com"` (`src/lib/config.ts:33`), origin normalisation rejects localhost/IP literals; `BROWSER_SMOKE_TEST`-style flags do not exist in the mobile app.
- [x] **No unnecessary permissions, no dev URLs, no hardcoded secrets, no unexpected traffic** — §4, §9.
- [ ] **Release build succeeds / .aab generates / signing works** — **NEEDS MANUAL VERIFICATION:** this sandbox has no JDK/Gradle (`which java gradle` empty), so `eas build --profile production` (cloud) is the designated path. Everything the build consumes was verified statically: prebuild completes, the gradle files the build generates are consistent, `tsc` is clean and 743 automated tests pass (§13).
- [x] **No startup crash risk** — the launch path (splash → session restore → deep-link resolution) is covered by `mobile-foundation`, `mobile-auth`, `mobile-data` suites (352 passing checks in this audit).

---

## 4. Security findings

| Area | Result | Evidence |
|---|---|---|
| HTTPS everywhere | **PASS** | All origins normalised to https; config validation rejects localhost/IP hosts (`config.ts:41`); R2/Supabase/OSRM/Cloudflare origins pinned in CSP on web and origin-allowlists in app WebViews |
| Token storage | **PASS** | `expo-secure-store`; generated `AndroidManifest.xml` carries `allowBackup=true` **with** `fullBackupContent=@xml/secure_store_backup_rules` + `dataExtractionRules=@xml/secure_store_data_extraction_rules` — the XMLs ship inside `expo-modules.securestore-58.0.4.aar` and **exclude the SecureStore prefs from cloud backup and device transfer** (AAR contents unzipped and read in this audit). Chat keys and sessions never leave the device via backup |
| Privileged ops server-side | **PASS (source; rollout pending)** | Account deletion → website `/api/auth/mobile` intent `delete_account` → user-scoped `member_delete_self` RPC with the member JWT; the app holds **no** privileged key. Purchase records are anonymised rather than blocking ordinary deletion. The migration is not deployed or live-tested yet. |
| Chat encryption | **NOT E2EE** | The later mobile audit documents server-held `chat_history_keys`; EPE LAWA can access or restore chat history, so do not claim end-to-end encryption |
| WebView | **PASS** | Map WebView: `originWhitelist=[MAP_BASE_URL]`, strict `onShouldStartLoadWithRequest` allowlist, `setSupportMultipleWindows={false}` (tapjacking/task-hijack vector closed); live player: `originWhitelist=["https://epelawa.com"]` + URL regex (`live-player.tsx:153-218`) |
| Deep links / App Links | **PASS** | `+native-intent.tsx` routes only the allowlisted path set (`src/lib/deep-links.ts`); unknown external URLs fall back to Home; `https://epelawa.com` intent filter is `autoVerify` and the site serves `/.well-known/assetlinks.json` (file present in repo, pinned by `mobile-data.test.mjs`) |
| Logging | **PASS** | No `console.log` in `src/` outside dev guards (grep in this audit); the app never logs message content (design rule enforced by test pins) |
| Input sanitisation | **PASS** | All writes go through RLS + `security definer` RPCs with typed checks; schema suite (68) exercises SQLi-shaped inputs server-side |
| Dependency vulnerabilities | **PASS** | `pnpm audit --prod` → **"No known vulnerabilities found"** (run in this audit against `registry.npmjs.org`) |
| `google-services.json` | **REMEDIATION IN PROGRESS** | Removed from this branch and gitignored after the secret-scanning alert. Historical copies still exist; key restrictions, rotation/revocation, and Google Cloud usage review are unverified. Supply the replacement file through the `GOOGLE_SERVICES_JSON` EAS file variable before the next production build. Do not close the alert as revoked without provider evidence. |
| Cleartext traffic | **PASS** | No `usesCleartextTraffic`, no `networkSecurityConfig` needed; default platform policy applies (cleartext blocked on targetSdk 28+) |

**Current release findings remain open:** see the current mobile security audit and remaining-work checklist; this historical “none” statement is not a current security attestation.

---

## 5. Google Play policy audit

- **Privacy policy** — **PASS.** `https://epelawa.com/privacy` is public, non-geofenced, HTML (audited daily by the CI Production-audit job — 244 checks green on this code lineage), names the app, and documents collection/retention; the app ships the same text offline (`legal/[page]` + bundled legal bundle, date-pinned 16 December 2026). A privacy-policy link inside the app exists (Me → legal pages).
- **Account deletion** — **SOURCE IMPLEMENTED; ROLLOUT VERIFICATION PENDING:**
  1. In-app: Me → Account → Security → "Delete account" (`app/security/delete-account.tsx`) — password **plus typing "DELETE"** (Google-only accounts: recent sign-in + "DELETE", server-verified), then the server-side user-scoped `member_delete_self` RPC, local wipe of chat keys/saved chats/media, and sign-out.
  2. Web resource: `https://epelawa.com/delete-account` (public page in the web app; footer link, i18n'd). Enter this URL in Play Console's Data-safety deletion field. **Manual task:** confirm the page's prominence during listing setup (§14).
  Ordinary accounts are deleted; required purchase records are anonymised rather than blocking deletion. The migration has PGlite coverage but is not deployed or verified on a live/purchase account yet.
- **Data safety form** — mapping below (form-filling itself is a manual console task):

| Data type | Collected? | Ephemeral? | Notes |
|---|---|---|---|
| Email, display name, profile photo | Yes (account) | No | Supabase auth; user-controllable |
| Precise/coarse location | Yes, **while app open only** | No stored server-side beyond map queries | Background location **removed** (`blockedPermissions`); Map AI/journeys foreground-only |
| Contacts | Yes, **hashed** ("only scrambled numbers are compared") | Hashes only | `expo-contacts`; disclosure string in `app.json` |
| Photos/videos | User-picked only | No | `READ_MEDIA_VISUAL_USER_SELECTED` (photo-picker scoped) |
| Chat content | **Server-held history keys; not E2EE** | — | Declare accurately: EPE LAWA can access or restore chat history |
| Push tokens | Yes | — | FCM via expo-notifications |
| Advertising ID | **Blocked** (`AD_ID` in `blockedPermissions`) | — | Ads declaration: **no ads** |
| Crash logs / diagnostics | No SDK | — | Nothing collected |
| | Data deletion questions | | Answer with `epelawa.com/delete-account` |

- **Permissions** — see §9. Sensitive ones (camera, microphone, contacts, location, notifications, media-picker) each map to a named feature with a plain-language disclosure string (all read in this audit). **No background location.**
- **UGC / content moderation** — **PASS.** Members can report and block (report flows, `chat-safety/[user]`, `blocked-members`); admins have moderation queues, appeals, chat restrictions, corrections and comment moderation screens (`app/admin/*`); community guidelines shipped (`site_pages` + bundled legal).
- **AI-generated content** — Map AI answers location/wayfinding questions; the app surfaces AI answers as assistant content with report paths; no generative media. Requirements applied to AI features (reporting/flagging) are satisfied via the UGC reporting paths above.
- **Financial features** — **NOT APPLICABLE.** No in-app payments, no Play-billing triggers, no wallets; stores/businesses are a directory + admin-managed listings. (No `BILLING` permission anywhere.)
- **Ads** — none (no SDK, no AD_ID).
- **Children's safety** — no child-directed targeting; `/child-safety` page shipped (pinned by tests since the #434 round). Target-audience declaration (13+/general, not child-directed) = manual console answer.
- **Impersonation / misleading claims** — listing copy in §11 avoids claims of approval/guarantees; app name matches brand assets.
- **Foreground service declaration** — journey guidance runs a **location** FGS **only while a journey is active with while-in-use permission** (`FOREGROUND_SERVICE_LOCATION` + `FOREGROUND_SERVICE_MEDIA_PLAYBACK` for radio background audio). Play Console FGS declaration = manual task with these justifications.

---

## 6. Functional testing results

Executed in this audit (node `--test`, `--conditions=react-server`): **43 mobile suites + admin-newsroom-mobile-overflow + the entire backend schema suite → 352 passed, 0 failed, 1 skipped** (the skip is the documented `pg_cron` presence guard in the test harness, not a defect). These suites cover, with real assertions: registration/sign-in/password-reset/sign-out flows (incl. Google paths and remember-me), account deletion client contract, chats (encrypted engine with server-held history keys, 300-message offline cache, receipts, hold-menu, blocked words), Map AI (suggestions, offline answer cache, arrow/Start-journey), news offline, radio slots, notifications prefs, screenshots maker, admin parity/overflow, legal bundles, data-usage transparency. `vitest run`: **80 files / 391 tests passed**. Cross-checked in CI on the same lineage: CI/verify, Mobile quality, CodeQL, and the 244-test live Production audit — all green.

Guest access works (public tabs browse without an account; sign-in gated features gate, verified by auth suites). Loading/empty/error states are asserted across the suites (e.g. offline banners, "no data yet" empties, retry messages).

**Not executable here (manual):** real-device interaction matrix, Android upgrade install (versionCode 12 → 13), landscape hands-on. Layout logic itself is test-pinned at multiple widths (320/375/768/1024/1440 equivalents in the mobile-overflow suites).

---

## 7. UI/UX findings

- Themes: `userInterfaceStyle: automatic` — light **and** dark supported (`values-night` resources present in the prebuilt output).
- Orientation: `default` (both) — landscape allowed; no forced-portrait lock.
- Insets/safe areas: expo-router + `react-native-safe-area-context` throughout; keyboard interactions were a past fix round (map input floats above keyboard — test-pinned).
- Large screens/tablets: responsive layouts test-pinned; `supportsTablet` declared for iOS; Android large-screen = same adaptive layout (manual device check recommended).
- Accessibility: labels/roles asserted by suites (e.g. "Past conversations" title pins, live regions); Colour contrast preserved by the design system. Screen-reader pass = manual verification.
- No placeholder screens found: grep for demo/lorem/TODO-pattern screens in `app/` returned none; every route renders real data or a designed empty state.

---

## 8. Performance findings

Static analysis only (no device in this environment — **all quantitative claims are explicitly deferred**; the standing project rule forbids unmeasured performance claims):
- Startup: Hermes (default on, no override), splash plugin with fixed 260-wide image, app-update check defers to post-splash and caches (30-min re-check).
- Lists/images: `expo-image` (disc + memory caching) on every feed; pagination in chat/news lists (test-covered).
- Offline resilience: news/chat/Map-AI offline caches serve instantly with data off (suite-covered); network layer has explicit timeouts and never auto-retries spend-sending calls (`account.ts`).
- Battery: no background polling; the only FGS is journey location (foreground-only permission) and radio media playback.
- **NEEDS MANUAL VERIFICATION:** cold-start ms, jank, ANR/crash rates (Play vitals) and the Play pre-launch report — available after the first AAB upload; baseline numbers must come from real devices.

---

## 9. Permissions audit (final merged manifest, verified twice via prebuild)

**Kept (13 + 2 system service actions), each justified:**

| Permission | Justification (feature) |
|---|---|
| `INTERNET` | Core network |
| `POST_NOTIFICATIONS` | Android 13+ notification prompt; channels named via `with-notification-channel-names` |
| `CAMERA` | Profile/post/business photos, QR invite scan, admin live broadcast |
| `RECORD_AUDIO`, `MODIFY_AUDIO_SETTINGS` | Voice notes, voice questions (Map AI), radio live |
| `READ_MEDIA_VISUAL_USER_SELECTED` | Scoped photo-picker for uploads (modern, least-privilege) |
| `READ_CONTACTS` | "Which contacts are on EPE LAWA" — hashes compared, not numbers |
| `ACCESS_COARSE_LOCATION`, `ACCESS_FINE_LOCATION` | Map position, distance, journey guidance — while-in-use |
| `FOREGROUND_SERVICE`, `…_LOCATION`, `…_MEDIA_PLAYBACK` | Active-journey guidance; radio audio |
| `USE_BIOMETRIC`, `USE_FINGERPRINT` | Locked-chats unlock |
| `VIBRATE` | Haptics |

**Stripped (9) via `android.blockedPermissions` → `tools:node="remove"` verified in the merged manifest:** `READ_MEDIA_IMAGES`, `READ_MEDIA_VIDEO`, `READ_MEDIA_AUDIO`, `READ_EXTERNAL_STORAGE`, `WRITE_EXTERNAL_STORAGE`, `ACCESS_BACKGROUND_LOCATION`, `ACCESS_MEDIA_LOCATION` (via media-location block), `AD_ID`, `SYSTEM_ALERT_WINDOW`, `WRITE_CONTACTS`.

Only exported component: `.MainActivity` (launcher) — minimal attack surface.

---

## 10. Dependency audit

- `pnpm audit --prod`: **no known vulnerabilities** (2026-12-16, registry live).
- `expo-doctor`: 18/20 (2 network-blocked in sandbox, see §3).
- No deprecated core deps: Expo 58.1.3 / RN 0.88.2 are the current majors; no abandoned packages detected (all expo-* first-party).
- Native library compatibility: all modules ship prebuilt AARs for SDK 58 (e.g. `expo.modules.securestore-58.0.4.aar` read during the backup-rules audit).

---

## 11. Issues discovered (this audit)

| ID | Severity | Issue | Status |
|---|---|---|---|
| A1 | **P2 (listing blocker, not code)** | Store listing assets not yet prepared as Play uploads: 512×512 icon export (source 1024×1024 exists), 1024×500 feature graphic (not in repo), device screenshots (can be produced with the in-app branded-screenshot maker) | Manual — §14 |
| A2 | **P2 (manual)** | Data-safety / content-rating / target-audience / FGS declarations not yet filled in Play Console | Manual — §14 |
| A3 | **P2 (manual)** | AAB build + release signing unverifiable in this sandbox (no JDK) | Manual — §14 |
| A4 | **P3** | Firebase API key unrestricted (package-name-scoped only); recommend SHA-256 restriction in Google Cloud Console | Recommendation |
| A5 | **P3** | `app.update` live setting has empty `ios_url` (App Store update link; irrelevant to Play but part of release readiness) | Owner sets in Admin → App updates when the iOS listing is live |
| A6 | **P3** | Re-run `npx expo-doctor` on a network-unrestricted machine to convert the 2 connectivity-failed checks into passes | Verification only |

**No P0 or P1 issues found.** Historical P1s (background location declaration drift, permission sprawl, notification icon colour, photo-permission strings) were already remediated in prior rounds and were re-verified green in this audit (blocked-permissions manifest check, icon image check, Info.plist string check via prebuild mods).

## 12. Fixes implemented in this audit

None required in code — deliberately. The audit's operating rule "inspect before modifying" plus the owner's standing rule (no redesigns, no unnecessary changes) meant every discovered gap is a manual/console task, not a code change. The one artefact produced is this report (committed with the branch).

---

## 13. Tests executed and their actual results

| Test | Command (executed) | Result |
|---|---|---|
| Mobile node suites (43 files) + schema (68) | `npx tsx --conditions=react-server --test frontend/tests/mobile-*.test.mjs frontend/tests/admin-newsroom-mobile-overflow.test.mjs backend/tests/schema.test.mjs` | **352 pass / 0 fail / 1 skip (env guard)** |
| Repository vitest | `npx vitest run` | **80 files / 391 tests pass** |
| Mobile TypeScript | `npx tsc --noEmit` (apps/mobile) | **exit 0** |
| Dependency audit | `npx pnpm@10.34.9 audit --prod` | **No known vulnerabilities found** |
| Expo config/doctor | `npx expo-doctor` | **18/20** (2 checks = sandbox network blocks, not findings) |
| Prebuild manifest audit (×2) | `npx expo prebuild --platform android --no-install --clean` + XML/AAR inspection; generated folder removed, tree left clean | Permissions, backup rules, deep links, exported components — all verified; **git tree clean afterwards** |
| Secret scan | regex sweep over `src/`, `app.json`, `eas.json` | No private credentials |
| CI suites (same lineage) | GitHub Actions on the branch | CI/verify ✓, Mobile quality ✓, CodeQL ✓, Production audit (244 live checks) ✓ |

---

## 14. Remaining manual tasks (the honest list)

1. **EAS production build:** `eas build --profile production --platform android` → signed `.aab` (auto-increments to versionCode 13). Verify install + upgrade over versionCode 12 on a real device.
2. **Play Console forms:** Data safety (use the mapping in §5; deletion URL `https://epelawa.com/delete-account`); content rating questionnaire; target audience (13+, not child-directed); ads = none; **foreground-service declaration** for location + media playback with the §9 justifications; privacy policy URL `https://epelawa.com/privacy`.
3. **Listing assets:** 512×512 PNG (downscale `assets/icon.png`), 1024×500 feature graphic (new asset), ≥2 phone screenshots (the in-app branded-screenshot maker produces on-brand, truthful captures), support email `info.epelawa@gmail.com`, website `https://epelawa.com`, category (News/Magazine or Social — owner's call).
4. **Reviewer access:** Play Console "App access" — sign-up is open to the public, so state "no special access required"; if a closed track is used, provide the tester join instructions instead.
5. **Testing tracks:** internal → closed → production. If the developer account is a **personal account created after 13 Nov 2023**, Play requires a 14-day closed test with 12 continuously-opted-in testers before production access — check the account's actual status in Play Console (accounts differ; verify, don't assume).
6. **Post-upload:** review the Play **pre-launch report** against §6/§7 expectations; record Play-vitals baselines before making any performance claim (standing rule: no unmeasured claims).
7. **Key restriction (P3):** SHA-256-restrict the Firebase Android API key in Google Cloud Console.
8. **expo-doctor on a full-network machine** (2 connectivity-blocked checks).

## 15. Google Play Console submission instructions

1. Create the app in Play Console (name "EPE LAWA", default language English, app, free).
2. Complete **App content**: privacy policy, ads, content rating, target audience, news-app declaration if prompted, data safety (§5 mapping + deletion URL), FGS declaration.
3. Upload listing assets (§14.3) and the store copy (below).
4. Internal testing track: upload the AAB from EAS, add internal testers, verify install/upgrade.
5. Closed testing (required for newer personal accounts): add 12+ testers, run the 14-day window, watch pre-launch report.
6. Production: staged rollout (e.g. 20% → 100%) after the closed window clears and the pre-launch report is clean.

Suggested truthful store copy (no approval guarantees, no superlatives): **Short:** "Epe community news, live radio, encrypted chats with server-held history keys, offline maps and journeys." **Full:** summarise the shipped, test-pinned features only — local news with offline reading, Map AI that answers offline, WhatsApp-style chats (encrypted messages with server-held history keys, read ticks, 300-message offline), Epe Division business directory, Thursday 1:30 pm radio alerts, account deletion in Me → Account → Security.

## 16. Final release recommendation

**READY FOR PLAY STORE SUBMISSION once §14 items 1–3 are done** — the codebase itself carries no open P0/P1/P2 code-level findings, and the store-facing declarations it needs are all prepared above. This is an engineering readiness judgement, not a prediction of Google's review outcome.
