# EPE LAWA — Production launch checklist (Android / Google Play + website)

Last audited: 26 Nov 2026 · app `com.epelawa.mobile` · version **1.0.0** · Expo SDK 58 / React Native 0.88
EAS project `fb4d4a49-d87f-433a-96bf-bd7c4620c66b` (owner `epelawacom`) · website `https://epelawa.com`

> **Moved to a new Expo project (Nov 2026).** Slug `epelawamobile`, same owner. Before the first build on it:
> 1. Copy the Android upload keystore into it: `eas credentials -p android` on the **old** project → *Download*; then on the new one → *Upload* (Play rejects any other key).
> 2. Upload the FCM V1 service-account key to the new project (Credentials → Android → Push notifications) or Android alerts stop.
> 3. The `EXPO_TOKEN` GitHub secret must belong to `epelawacom` (or a robot user with access to the new project).
> 4. Build numbers start from `app.json` `versionCode` 12, so the first build is 13 (Play already has 12). Check with `eas build:version:get -p android`.
> Phones on older builds keep working; the server splits pushes between the two projects.

Tick each box as you go. **[YOU]** = only you can do it (needs your accounts, money, ID or devices).
**[DONE]** = already done in the repo; just confirm it.

---

## 0. Honest status

| Area | Status |
|---|---|
| App features (News, Radio, Square/forum, Directory, People, Map AI, Weather, Live News, Emergency, Saved, Account) | **Done and merged** (PRs up to #394; member social + forum upgrade in the PR after it, §20) |
| Typecheck, unit and node tests, CI | Green (4 node tests fail **only in the sandbox**: 300, 302–304) |
| Target API level | **targetSdk 36** (Play requires 36 for new apps since 31 Aug 2026), minSdk 24, compileSdk 37 ✅ |
| Account deletion in the app | ✅ Password members: password + type DELETE. **Google members (fixed this audit):** sign in again, then delete within 15 minutes |
| Account deletion on the web (Play requires this) | ✅ `https://epelawa.com/delete-account` (new in this audit) |
| Privacy policy covers the Android app | ✅ Section 2.6 added to `https://epelawa.com/privacy` |
| Permissions trimmed for Play policy | ✅ Storage, READ_MEDIA_*, SYSTEM_ALERT_WINDOW and **AD_ID blocked**. Image pickers use the system Photo Picker |
| AI-generated content: users can report answers (Play AI policy) | ✅ "Report answer" flag on every Map AI answer (new in this audit) → admin › Map corrections |
| UGC reporting (Play UGC policy) | ✅ Forum posts can be reported (`forum_reports`); admin › Moderation › Forum reviews them. Members can **block** each other (Square, profiles and private messages) |
| Upload key | ❌ **Yours to create** with `eas credentials` (section 2). None is stored in the repo or workspace |
| Play Console / store listing / testers | ❌ **Not started — all on you (sections 1, 5–9)** |
| Live on Home, past-show downloads, Data usage + Data Saver, App Links, Retry recovery | ✅ In this release (sections 15–18); pass/fail/manual list in section 19 |
| Android native Google sign-in | ⚠️ Native sheet only (no browser). Owner: add the Firebase web client to Supabase → Google → Client IDs and make sure every signing SHA-1 is on the Firebase Android app (§16). |
| Push notifications on Android (FCM V1) | ✅ FCM V1 key uploaded to EAS (you, Nov 2026). Confirm with a test push on the first build (section 10) |
| Website Firebase web-push vars, Cloudflare Stream, R2 direct uploads | ✅ Set in Vercel by you (Nov 2026): Firebase web config, Stream subdomain/token, R2 CORS + `R2_DIRECT_UPLOADS=1` (section 11) |
| Secret rotation | ✅ Done by you (Nov 2026). Repository secret scan: clean (section 11.1) |
| Crash reporting | ✅ Built in: app crashes are reported to admin (no third-party SDK) |

**Bottom line:** the code is ready for a Play **closed test**. Secrets, Vercel settings, R2 and the FCM key are done.
What is left is all yours: the Play Console account and app (§§1, 5), the store listing and declarations (§§7, 9),
the first signed build (§4 — one workflow run gives the AAB **and** the APK), 14 days of closed testing with 12+
testers (§8), and the phone checks (§§4, 19).

---

## 1. Accounts you need  [YOU]

- [ ] **Google Play Console developer account** (US$25, one-time) at https://play.google.com/console/signup
  - **Personal account:** needs government ID and phone verification. Accounts created after 13 Nov 2023 **must run a closed test (12+ testers for 14 days) before production** (section 8).
  - **Organization account:** needs a **D-U-N-S number** (free from Dun & Bradstreet, can take up to ~28 days) and a website verified in Google Search Console. No 12-tester rule.
  - If EPE LAWA is a registered business, an **organization account** is recommended: it avoids the 14-day test and looks more trustworthy for a news app.
- [ ] **Android developer verification.** Apps on Play are registered automatically; check the Play Console **Home** page for any verification task. Enforcement started 30 Sep 2026 in Brazil, Indonesia, Singapore and Thailand, and goes global in 2027.
- [ ] **Payments profile.** Only needed for paid apps or in-app purchases. EPE LAWA is free with no purchases, so you can skip it.
- [ ] **Expo account** `epelawacom` (owns the EAS project). Turn on 2FA.
- [ ] **Firebase project** `epelawa2026` (sender `751874381073`). The Android app `com.epelawa.mobile` is already registered there (`google-services.json` matches).
- [ ] **Google Cloud project** for the Play publishing service account (section 6). It can be the same project as Firebase.

---

## 2. App signing  [YOU, about 15 minutes]

EPE LAWA uses **an upload key you own + Play App Signing**:

```
Upload key (yours, kept by EAS or your password manager) ──signs──▶ .aab ──▶ Play Console ──re-signs with──▶ App signing key (Google) ──▶ users
```

No keystore, password or fingerprint is stored in this repository or the workspace (by your decision, 4 Dec 2026).
`.gitignore` blocks `*.jks`, `*.keystore`, `android-signing/` and `credentials.json` so one can never be committed by accident.

- [ ] Create or upload your key: `cd frontend/apps/mobile && eas credentials -p android` → profile **production** → *Keystore*:
  **Generate new keystore** (EAS stores it safely; download a backup from the same menu) **or** upload one you made yourself.
  If EAS already holds a keystore for `com.epelawa.mobile`, keep using that one.
- [ ] Note its **SHA-1** and **SHA-256** (shown by `eas credentials`).
- [ ] First upload: Play Console enrols the app in **Play App Signing** (required for AAB). Accept the Google-generated app signing key.
- [ ] Then copy the **App signing key** SHA-1 and SHA-256 from **Play Console → Test and release → App integrity → App signing**
  (they only exist after the first AAB upload). They are needed for:
  1. **Google sign-in (native):** Google Cloud → APIs & Services → Credentials → *Create OAuth client ID* → **Android**,
     package `com.epelawa.mobile`: one client with the **App signing** SHA-1, one with your **upload key** SHA-1 (internal/preview builds).
     Add both SHA-1 fingerprints to the Android app in Firebase, then download the refreshed `google-services.json` into `frontend/apps/mobile/` so it contains the Android OAuth client(s) as well as the existing web client.
     No secret is involved; the app keeps using the existing web client ID. Until these exist, native Google sign-in cannot complete.
  2. **App Links:** Vercel → env `ANDROID_CERT_SHA256` = `<upload SHA-256>,<App signing SHA-256>` (comma-separated) → redeploy.
     `https://epelawa.com/.well-known/assetlinks.json` then lists both. Until it is set, links open the website.
- [ ] If the upload key is ever lost or leaked: Play Console → App integrity → **Request upload key reset**. The app signing key stays safe with Google.

---

## 3. Version and build numbers

- [DONE] `app.json` → `"version": "1.0.0"`. This is the **versionName** users see. Bump it for each public release (1.0.1, 1.1.0 …).
- [DONE] `eas.json`: `appVersionSource: "local"`, no auto-increment. Version numbers live in `app.json`: `expo.version` (1.0.0) and `expo.android.versionCode` (starts at 1). The AAB and the APK of one release carry the same numbers.
- [ ] Before every later release, raise `android.versionCode` in `app.json` by one (and `version` for a new version). Never lower it; Play rejects a versionCode it has already seen.

---

## 4. Build the release AAB

Pick one option:

- **A. From your computer:** `cd frontend/apps/mobile && eas build -p android --profile production`
- **B. From GitHub:**
  1. [ ] Add the repository secret **`EXPO_TOKEN`**: expo.dev → Account → Access tokens → create; then GitHub → Settings → Secrets and variables → Actions.
  2. [ ] Create the GitHub environment **`epe-lawa-android-release`** with required reviewers (Settings → Environments).
  3. [ ] Run **Actions → "Android release build" → Run workflow** on `main` (mode **single**, the default).
     One EAS build (profile `production-release`) makes the **signed AAB** for Play and the **signed APK** for phones,
     both version **1.0.0 (build 1)** and signed with the same upload key. The run summary lists both links; the APK
     comes as a `.tar.gz` — unpack it to get `app-release.apk`. Mode **separate** runs the old two builds
     (`production` + `production-apk`) if you ever need them apart. Pushing a tag `mobile-v1.0.0` also works (single mode).
- **Preview APK for phones (no Play needed):** Actions → **android-preview** (manual), or `eas build -p android --profile preview`.

Checks before you upload:
- [ ] Install the **preview APK** on a real low-end Android phone (Android 8–10) and on a recent one (Android 15/16).
  Go through every tab, radio with the screen locked, Map AI voice, push permission, Google sign-in, image upload, Live, Emergency, and Delete account (test it on a throwaway account).
- [ ] Rotate to landscape on a **tablet or foldable emulator (≥600dp)**. API 36 ignores portrait lock on large screens, so the layout must not break.
- [ ] Edge-to-edge (forced on API 36) and predictive back gesture: check that headers and bottom bars do not sit under the system bars.
- [ ] **16 KB memory pages:** required for app **updates from 1 Feb 2027**. Expo SDK 58 / RN 0.88 libraries are 16 KB-aligned.
  - Confirm in Play Console → *App bundle explorer* → "Memory page size: supports 16 KB" after upload.
  - Or run `zipalign -c -P 16 -v 4 app.apk`.

---

## 5. Create the app in Play Console  [YOU]

- [ ] **Create app**: name **EPE LAWA** · default language **English (United Kingdom)** or (United States) · **App** · **Free** · accept the declarations.
- [ ] **First upload must be manual.** The Play API cannot create the first release, so upload the first `.aab` by hand:
  1. Download it from the EAS build page.
  2. Go to Play Console → Test and release → Testing → **Internal testing** → Create release → upload.
- [ ] Release name `1.0.0 (versionCode)`. Release notes, for example: "First release of EPE LAWA — news, radio, community and local discovery for Epe Division."

---

## 6. Automatic uploads with `eas submit` (optional, after the first manual upload)

- [ ] Google Cloud Console → IAM → **Service accounts** → create `play-publisher` → create a **JSON key**.
- [ ] Play Console → **Users and permissions** → Invite the service-account email → app permissions: *Release to testing tracks* (and *Release to production* later).
- [ ] `eas credentials -p android` → **Google Service Account → Upload key for Play Store submissions** (stored by EAS, **never committed**).
- [ ] Then: `eas submit -p android --profile production --latest`.
  `eas.json` submits to the **`internal`** track. Change `submit.production.android.track` to `alpha` (closed testing) or `production` when you move up.

---

## 7. Store listing  [YOU]

Play Console → Grow users → Store presence → **Main store listing**.

| Item | Requirement | Suggestion / where to get it |
|---|---|---|
| App name | ≤ 30 characters | `EPE LAWA` |
| Short description | ≤ 80 characters | `News, radio, community and local guide for Epe Division, Lagos.` |
| Full description | ≤ 4,000 characters, no keyword stuffing, no "best/#1" claims, no emoji spam | What it is, the features (News, Live, Radio, Square, Directory, People, Map AI, Weather, Emergency), and who runs it, with a contact email |
| App icon | **512×512 PNG**, 32-bit, ≤ 1 MB, no rounded corners (Play adds them) | Export from `frontend/apps/mobile/assets/icon.png` (1024²): `npx sharp-cli -i assets/icon.png -o icon-512.png resize 512 512` |
| Feature graphic | **1024×500** JPG/PNG, no alpha | Needs designing (logo plus a skyline / Epe lagoon on brand colours) |
| Phone screenshots | **2–8**, PNG/JPG, 16:9 or 9:16, each side 320–3840 px; **4+ at ≥1080 px is recommended** for featuring | Home, News article, Radio, Square thread, Directory, Map AI, Live, Weather |
| 7" and 10" tablet screenshots | Optional (needed to be featured on tablets) | Take them on a tablet emulator |
| Video | Optional YouTube link | — |
| Category | **News & Magazines** | Tags: News, Local, Radio |
| Contact details | Email **required**; website and phone optional | `hello@epelawa.com`, `https://epelawa.com` |
| Privacy policy URL | **Required** | `https://epelawa.com/privacy` |

- [ ] Screenshots must show the real app. No fake device frames with false claims, and no other brands' logos.

---

## 8. Testing tracks and the road to production

1. [ ] **Internal testing** (up to 100 testers, available in minutes, no review). Use it for the first smoke test with your team.
2. [ ] **Closed testing** (track "Alpha" or a custom name). This is required for new **personal** accounts:
   - [ ] **≥ 12 testers continuously opted in for 14 days straight.** Internal testing does **not** count.
     If someone opts out, the count drops, so recruit **15–20**.
   - [ ] The easiest way is a **Google Group** (for example `epelawa-testers@googlegroups.com`) added as the tester list. Share the opt-in link and ask testers to install **and use** the app.
   - [ ] Ship **at least one update** during the 14 days and collect feedback (Google asks about this).
   - [ ] Testers' devices: aim for a mix of Android versions and brands (Tecno, Infinix, itel and Samsung are common in Lagos).
3. [ ] **Apply for production access** (Dashboard → "Apply for production"). You answer 3 sections:
   - **About your closed test:** how you recruited testers, how engaged they were, what feedback you got and what you changed.
   - **About your app:** audience and value.
   - **Production readiness:** how you know it is ready.
   Review takes **about 7 days**. Rejections usually say "test more", which restarts the clock.
4. [ ] **Production:** start with a **staged rollout** (for example 10% → 50% → 100%). Watch **Android vitals** (crash rate < 1.09%, ANR < 0.47%) and reviews.
5. [ ] **Pre-launch report** (automatic on test tracks):
   - Read the crashes, accessibility and security warnings.
   - Give the robot a test login: App content → App access.

Organization accounts can skip step 2's 12-tester rule, but a short closed test is still strongly recommended.

---

## 9. Play Console → Policy → **App content** (all required before review)  [YOU]

### 9.1 Privacy policy
- [ ] URL: `https://epelawa.com/privacy` [DONE]. It covers the Android app in section 2.6, deletion, push, location, voice and the categories of service providers.

### 9.2 App access
Posting, profile and Square need sign-in; reading does not.
- [ ] Choose **"All or some functionality is restricted"**. Create a **reviewer account** (email + password, not Google), for example `play-review@epelawa.com`. Put the email and password in the form with instructions such as: "Sign in from Account → Sign in. Reading news, radio, directory and Map AI work without an account."
- [ ] Keep this account **active forever** and never 2FA-lock it. Reviewers use it for every update.

### 9.3 Ads
- [ ] **"No, my app does not contain ads."** [DONE] No ads SDK, and AD_ID is blocked in the manifest.

### 9.4 Content rating (IARC questionnaire)
- [ ] Category: **"News, education, reference, or utility"**. Then answer honestly:
  - Violence / sexual content / drugs: news may *report* on crime or accidents → answer as news reporting (usually a low rating).
  - **Users can interact / share content: YES** (Square forum, replies, reactions, business submissions).
  - Shares user location with other users: the app only does so if the user taps **Emergency → Send my location**, which opens the phone's share sheet. Answering **Yes** is the safe choice.
  - Unrestricted internet access / web content: **Yes** (articles link out).
  - Digital purchases / gambling: **No**.

### 9.5 Target audience and content
- [ ] Age groups: select **13–15, 16–17 and 18+** (or 18+ only). **Do not select under 13**: the privacy policy says the service is not directed at children under 13, and including them triggers the Families policy.
- [ ] "Could your store listing unintentionally appeal to children?" → **No**.

### 9.6 News apps declaration
- [ ] "Is your app a news app?" → **Yes**. The listing category must then be **News & Magazines**.
  - Requirements: publisher and owner info, a contact method, and original or properly attributed content.
  - Our sources: `https://epelawa.com/about`, `/contact` and `/guidelines`. Articles show author, date and source.
  - Be ready to give your **publisher name / organisation** and a link to the editorial or ownership page.

### 9.7 Data safety form
Base it on privacy section 2.6. **Collected** = sent off the phone to our servers. **Shared** = given to a third party *other than* service providers acting for us. Using our own hosting, email, push and AI providers is **not** "sharing".

General answers:
- Does the app collect or share user data? **Yes, collects; does not share.**
- Is all data encrypted in transit? **Yes** (HTTPS only).
- Can users request deletion? **Yes**, with deletion URL `https://epelawa.com/delete-account`.
- Independent security review: **No** (optional).

| Data type (Play name) | Collected | Optional? | Purpose(s) | Notes |
|---|---|---|---|---|
| Personal info → **Name** | Yes | Optional (account) | Account management, App functionality | Display name / username |
| Personal info → **Email address** | Yes | Optional (account) | Account management, Developer communications (only if subscribed) | Sign-in, account emails, newsletter only if confirmed |
| Personal info → **User IDs** | Yes | Optional | Account management, App functionality | Account ID |
| Location → **Precise location** | Yes, **processed ephemerally** | Optional (permission) | App functionality | Rounded to ~110 m on the phone and sent with a Map AI question; not stored with the account. Weather uses fixed places |
| Messages → **Other in-app messages** | Yes | Optional | App functionality | Square posts and replies (public by design) **and private member-to-member messages** (encrypted, and a history key is held by EPE LAWA so history can be restored on a new phone; kept until deleted or the account is deleted) |
| Photos and videos → **Photos** | Yes | Optional | App functionality | Profile picture and business logo you choose (Photo Picker) |
| App activity → **Other user-generated content** | Yes | Optional | App functionality | Business submissions, reports, Map AI questions and answer reports |
| App activity → **App interactions** | Yes | Optional | App functionality, Analytics | Reactions, poll votes, Live likes, thread read marks, thread follows, member follows, article and thread view counts |
| Device or other IDs | Yes | Optional (alerts) | App functionality | Expo / FCM **push token** when alerts are turned on |
| Audio → Voice or sound recordings | **No** | — | — | Voice questions are turned into text on the phone by Android's speech service; only the text reaches us (it is listed above as Map AI questions) |
| Financial, Health, Contacts, Calendar, Files, Web history, SMS | **No** | — | — | — |
| App info and performance → **Crash logs** | Yes | Not optional (automatic, release builds only) | App functionality (fixing bugs) | Built-in reporter: error line, trimmed stack, app version and screen; **no** name, email or account id. Sent to our own website (Admin → App problems), not a third party |

Saved articles, reading history, streaks, recent searches and Map AI history stay **on the phone only**. They are not collected.

### 9.8 Account deletion
- [ ] Data safety → "Delete account URL": **`https://epelawa.com/delete-account`** [DONE]. It explains the in-app path, the email path for people without the app, what is deleted and what is kept.
- [ ] In-app path: **Account → Security → Delete account** [DONE]. This works for password **and Google** members.

### 9.9 Government apps / Financial features / Health
- [ ] Government app: **No**.
- [ ] Financial features: **"My app doesn't provide any financial features."**
- [ ] Health: **"My app does not have any health features."** Emergency numbers are information, not a health service.

### 9.10 Foreground service permissions (required: the radio plays in the background)
- [ ] The manifest has `FOREGROUND_SERVICE_MEDIA_PLAYBACK` (expo-audio `AudioControlsService`, used by Radio and lock-screen controls).
- [ ] Declare: **Media playback**. Description, for example: "EPE LAWA Radio keeps playing the live radio stream when the user leaves the app or locks the screen, with play/pause on the lock screen and in the notification. Playback starts only when the user presses Play and stops when they press Pause/Stop."
- [ ] **Video link (required):** a 30–60 second screen recording uploaded unlisted to YouTube or Drive. Show: open Radio → press Play → go home and lock the phone → audio keeps playing → lock-screen controls pause it.

### 9.11 Other permission declarations
Final permission list in the release manifest:

| Permission | Why | Play declaration? |
|---|---|---|
| INTERNET | Everything | No |
| ACCESS_COARSE_LOCATION, ACCESS_FINE_LOCATION | Map AI "near me", Emergency (foreground only, asked when used) | No (not background) |
| RECORD_AUDIO | Map AI voice questions (asked when the mic button is tapped) | No |
| CAMERA | Take a profile or logo photo | No |
| POST_NOTIFICATIONS | Alerts the user opts into | No |
| FOREGROUND_SERVICE, FOREGROUND_SERVICE_MEDIA_PLAYBACK | Radio in the background | **Yes (9.10)** |
| MODIFY_AUDIO_SETTINGS, VIBRATE, RECEIVE_BOOT_COMPLETED | Audio focus, haptics, notification library | No |
| ~~READ/WRITE_EXTERNAL_STORAGE, READ_MEDIA_IMAGES/VIDEO/AUDIO~~ | **Blocked.** Uses the system Photo Picker | Avoids the Photo & Video Permissions declaration |
| ~~SYSTEM_ALERT_WINDOW~~ | **Blocked** | — |
| ~~com.google.android.gms.permission.AD_ID~~ | **Blocked** (no ads, no advertising ID) | Answer "No" to the Advertising ID question |

- [ ] Play Console → App content → **Advertising ID** → "Does your app use advertising ID?" → **No**.

### 9.12 User-generated content and AI (policy checks, no form)
- [DONE] Users must accept Terms and Guidelines. Sign-in and sign-up link to Terms, and the Guidelines ban abuse.
- [DONE] In-app **report** on forum posts → admin moderation queue.
- [DONE] In-app **report** on AI (Map AI) answers → admin › Map corrections.
- [DONE] **Block member** in the Square, on member profiles and in private messages (blocked members cannot message you and their posts are hidden for you). Account → Security → Blocked members to undo.
- [ ] Moderate reports regularly (within 24 hours is a good target). Remove illegal or hateful content and suspend repeat offenders.

---

## 10. Push notifications (FCM V1)  [YOU]

- [OPEN] Historical `google-services.json` was removed from current `main`, but the repository is public and historical copies remain retrievable. Keep it out of git, supply any replacement through the EAS file variable `GOOGLE_SERVICES_JSON`, and complete provider restriction/rotation review before closing the incident.
- [OPEN — verify] FCM V1 service-account key: historical notes say it was generated and uploaded to EAS (Nov 2026). Re-verify restrictions, usage and rotation evidence; never commit the JSON.
- [ ] Test on the first signed APK: turn alerts on in the app → Admin → send a test push. Also send yourself a private
  message and follow yourself from a second account — both arrive as pushes (channel *Community*) and open the right screen.
- [DONE] The push token is removed on sign-out (guest alerts keep working).

---

## 11. Secrets and environment variables  [YOU — do these first]

### 11.1 Rotate the leaked or shared secrets — **OPEN; historical completion claims are not current evidence**
Historical notes below are not closure evidence. Re-verify, replace or revoke each provider credential and update Vercel/GitHub secrets before closing the incident:
- [ ] **Firebase Admin key** (historical id starting `932c40f…`): verify provider restrictions and usage, then rotate/revoke as required. Update Vercel `FIREBASE_CLIENT_EMAIL` and `FIREBASE_PRIVATE_KEY` without creating duplicates.
- [ ] **Google OAuth client secret** (historical client `471449644624-e046…`): reset/rotate and update **Supabase → Auth → Providers → Google** after provider review.
- [ ] Supabase `service_role` / `sb_secret_…` key: rotate if it was ever exposed, then update Vercel and GitHub secrets.
- [ ] Any Resend, OpenRouter, Cloudflare or R2 key that was shared in chat: rotate after usage/audit review.

### 11.2 Vercel (project `prj_iCr02kZMXVOclp2cww6KDPcdimPM`)
- [DONE] Replace the **7 placeholder** values (were `REPLACE_ME…`) with the real Firebase **web app** config (Firebase → Project settings → Your apps → Web app):
  `NEXT_PUBLIC_FIREBASE_API_KEY`, `_AUTH_DOMAIN`, `_PROJECT_ID` (`epelawa2026`), `_STORAGE_BUCKET`, `_MESSAGING_SENDER_ID` (`751874381073`), `_APP_ID`, `_VAPID_KEY` (Cloud Messaging → Web Push certificates).
  Then **redeploy**.
- [DONE] Admin app, for Live News: set `CLOUDFLARE_STREAM_CUSTOMER_SUBDOMAIN` (required) and a Cloudflare API token with **Stream:Edit** (`CLOUDFLARE_STREAM_API_TOKEN`, or reuse `CLOUDFLARE_API_TOKEN`).
- [ ] Confirm the following are set for **Production**: `DATABASE_URL`, Supabase URL and keys, `RESEND_*`, `AI_KEYS_SECRET`, `OPENROUTER…`, `PUSH_DISPATCH_SECRET`, `WEB_PUSH_VAPID_PRIVATE_KEY`, `EMAIL_HEALTH_TOKEN`, `RESEND_WEBHOOK_SECRET`, `BACKUP_*`. They were confirmed present in this audit.

- [VERIFY] R2 direct uploads: re-verify bucket CORS for `https://epelawa.com`, the R2 S3 keys and `R2_DIRECT_UPLOADS=1` before release.

### 11.3 GitHub repository secrets
- [ ] `EXPO_TOKEN` (for the Android workflows).
- [ ] Check that the backup workflow secrets exist (db-backup / db-restore).

### 11.4 EAS (expo.dev → project → Environment variables)
- [ ] Optional: `GOOGLE_SERVICES_JSON` as a **file** variable, if you prefer not to keep the file in git.
- [ ] Not needed: the public Supabase URL and publishable key and the site URL are already in `app.json → extra.publicConfig`.

---

## 12. Website go-live checks (epelawa.com)

- [ ] Open `https://epelawa.com/privacy`, `/terms`, `/guidelines`, `/contact` and **`/delete-account`** on a phone. All must load without sign-in. Play's reviewer opens the deletion and privacy URLs.
- [ ] `hello@epelawa.com` receives mail. It is used for deletion requests, the Play contact and News policy.
- [ ] Supabase Auth: `site_url` is `https://epelawa.com`, and the redirect allow-list contains `epelawa://auth/callback` [DONE].
- [ ] Google Search Console: verify `epelawa.com` (needed for organization verification and for News).
- [ ] After launch, optionally add a Play badge and link on the website.

---

## 13. Launch-day runbook

1. Historical runbook only: re-run the open credential checks in §11.1 and the FCM key review in §10 before release.
2. `eas credentials` → keystore (2), if EAS has not made one yet.
3. **Actions → Android release build → Run workflow** (single) → AAB + APK 1.0.0 (build 1) → install the APK on your phones → upload the AAB by hand to **Internal testing** (5).
4. Complete **every App content item** (9) and the store listing (7).
5. Promote the same build to **Closed testing** → 12–20 testers for **14 days** (8) → ship one update during the test.
6. Apply for production → about 7 days → **staged rollout** → watch vitals and reviews.
7. For every later release: bump `version` in `app.json` → build → `eas submit` → promote.

---

## 14. Open items / recommended (not Play blockers)

- [DONE] **Crash reporting**, built in (no third-party SDK). The Data safety form lists Crash logs (§9.7).
- [DONE] **Block member** (see 9.12).
- [DONE] **Backup retention period** stated in the privacy policy.
- [DONE] Remove the push token on sign-out.
- [DONE] A cron job for the Live auto cut-off (`live_end_overdue`, audited as `live.ended` with reason `time_limit`).
- [ ] Offline fallbacks for Map AI routes (nice to have).
- [DONE] **Forum pages refresh after moderation:** hiding, restoring, locking, pinning or removing in admin (web and the phone's admin mode, including queued offline actions) refreshes the cached forum, category, thread and Following pages straight away.
- [DONE] **Live News review leftovers**, all five:
  - strict audit: going live, pausing, ending, recordings and replays are written to the audit log **before** success is reported (the action fails if the audit write fails);
  - the ticker bar resyncs while a page stays open (on reconnect, every few minutes and when the tab comes back);
  - the end-of-broadcast race: a stale "go live" / "end" from an older page is refused with a clear "this show changed — refresh" message;
  - the admin Live page stays fast when Cloudflare is down (short timeouts; the page shows the saved state and a warning);
  - expired headlines drop off open pages and the app at their end time, without a reload.
- [ ] `allowBackup="true"` is kept so users keep settings when they change phones. Secure-store data (session tokens) is excluded by the backup rules, so this is fine for review.
- [ ] Consider an organization developer account and a D-U-N-S number if EPE LAWA becomes a registered company.

---

## 15. Deep links: Android App Links and iOS Universal Links

- Links to `https://epelawa.com/news/…`, `/forum/thread/…`, `/business-directory/…`, `/who-is-who/…`, `/live`, `/radio`, `/map` open the **app** when it is installed, and the **website** otherwise.
- Android: `app.json` intent filter with `autoVerify` (host `epelawa.com` only, never www) + `https://epelawa.com/.well-known/assetlinks.json`
  (lists the keys in Vercel env `ANDROID_CERT_SHA256`: your upload key and the Play App Signing key, §2).
- iOS: `associatedDomains: applinks:epelawa.com` + `/.well-known/apple-app-site-association`, served only once Vercel env `APPLE_TEAM_ID` (10 characters) is set.
- The maintenance gate never blocks `/.well-known/`.
- [ ] After the first Play install, check verification on a phone: `adb shell pm get-app-links com.epelawa.mobile` → `epelawa.com: verified`.
  If it says `none`/`1024`, the SHA-256 in assetlinks.json does not match the installed build.

## 16. Google sign-in and sessions

- Android: **native Google account sheet only** (`@react-native-google-signin/google-signin`) → Google ID token → Supabase `signInWithIdToken`. **No browser, ever** (owner, turn 115): if the sheet cannot finish, the member sees a plain message and can use email.
- **Why it kept opening the browser (found 2026-11-26):** Google completes the native sheet only when the Android OAuth client (package + SHA-1) is in the **same Google Cloud project** as the web client the app asks a token for. The app asked for the website's client (`471449644624-e046…`, project 471449644624), but the fingerprints were added in **Firebase project `epelawa2026` (751874381073)**, so Google answered DEVELOPER_ERROR and the app fell back to the browser. A package + SHA-1 pair can be registered in only one project, so the app now asks for the **Firebase project's web client** `751874381073-pjh9847itoo5u8dsmkbmdf5aadms69c1.apps.googleusercontent.com` (the `client_type: 3` entry in `google-services.json`).
- **Owner step (required, 1 minute):** Supabase → **Authentication → Sign In / Providers → Google → Client IDs**: keep `471449644624-e046658u384c0qjmo5qd1uc6rpibu60t.apps.googleusercontent.com` first and add `,751874381073-pjh9847itoo5u8dsmkbmdf5aadms69c1.apps.googleusercontent.com` after it, then Save. Without it Supabase refuses the token ("Google confirmed your account but EPE LAWA could not finish signing you in").
- **Fingerprints:** in Firebase → Project settings → Android app `com.epelawa.mobile`, add the SHA-1 of **every key that signs a copy people install**: the EAS keystore (APKs downloaded from Expo) and, once on Play, the **Play App Signing** key. The installed app shows its own fingerprint: **Account → long-press the version line at the bottom** (needs the next build). If it is not in Firebase, add it; it takes effect within minutes, no new build needed.
- Needs the next app build (1.0.1) for the new client ID and the fingerprint screen.
- iOS: the native sheet once an iOS OAuth client is set (`EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID`, phase F); until then Apple's in-app sign-in sheet (PKCE). Expo Go cannot use Google sign-in.
- Sessions: members stay signed in until **7 days without opening the app** (same rule as the website's member session). Each launch renews it.
  Signing out because of inactivity only affects that phone.

## 17. Live News: Home autoplay, past-show downloads and data

- **Admin only:** `https://epelawa.com/admin/live` now exists (it was a 404 — the page was not mounted in the main site) and needs **admin access**
  (`admin.access` **and** `article.publish`); it is hidden from other staff in the menu.
- **Home:** while live, a card at the top of Home plays the broadcast **muted**, with Pause, Sound and Full-screen buttons; it disappears when the broadcast ends.
  It plays only while Home is visible and the app is open; a reader who presses Pause is not autoplayed again for that broadcast.
  ⚠️ Every autoplay is billed by Cloudflare as minutes watched. Watch Stream usage the first week.
- **Past shows (downloads):** admin › Live › Recent broadcasts › **Offer as download** (only for broadcasts recorded with "Keep recording" on, within 29 days).
  Cloudflare makes an M4A audio file; it appears in the app under **Live › Past shows** and **Account › Past shows** for 30 days.
  Listeners download once (progress, size, cancel, delete, delete all) and play **offline**. Downloads stay until the listener deletes them.
  ⚠️ Cloudflare bills each download as minutes served (duration × downloads). There is no storage cost.
  Labels in the app: "Live needs data. Downloads are recordings."
- **Low-data radio (32 kbit/s mono):** the stations publish only 128–192 kbit/s MP3 (checked on their AzuraCast APIs), so a relay is needed:
  `infra/radio-relay/` (Icecast + FFmpeg HE-AAC 32k, one small VPS). Then build the app with `EXPO_PUBLIC_RADIO_LOW_DATA_BASE=https://<relay host>/low`.
  Without it, Data Saver plays the normal streams. **Rights:** relaying needs each station's written permission (§9.12).

## 18. Data usage and Data Saver — measured results

**How the app measures:** Android's own per-app counters (`TrafficStats` for EPE LAWA's UID, `modules/epe-traffic`), split by what was running
(live video › radio › reading › background), plus exact byte counts from the downloader. The **Data usage** screen shows today / this month / last 7 days / by month,
mobile-data share, and a Reset. A **saving is shown only after this phone has measured the same activity for ≥ 10 min (reading) or ≥ 5 min (radio, live) with Data Saver off and on.**
Estimates (iOS, Expo Go) are labelled and never used for savings.

**What Data Saver changes:** pictures from our resizer (`/api/media/thumb`, WebP q45, 320/480/720 px, CDN-cached 30 days, falls back to the original);
no video autoplay except Live on Home at the **lowest rendition**; radio from the low-data relay when configured; 15-minute cache freshness and
no refetch on focus/reconnect; no 5-minute Trending refresh.

**Measured in the sandbox (`node_modules/.bin/tsx frontend/apps/main/scripts/measure-data-saver.ts`)** — 15 EPE LAWA photos, as stored by the upload pipeline vs what Data Saver downloads:

| Picture width | Before | After | Saving |
|---|---|---|---|
| 320 px (avatars, rows) | 4,651 KB | 109 KB | **97.7%** |
| 480 px (cards) | 4,651 KB | 218 KB | **95.3%** |
| 720 px (article pictures) | 4,651 KB | 443 KB | **90.5%** |

Quality trade-off: WebP q45 at phone width is sharp on a phone screen; fine detail is softer when zoomed. Story text and JSON are unchanged.

**Not measured yet (needs a real phone and the live services, which the sandbox cannot reach):**
- News reading per hour (pictures are the bulk; the text part is unchanged) — measure on a device with Data usage.
- Live video: lowest Cloudflare rendition vs adaptive. The trimmed playlist keeps only the lowest rendition; the actual kbit/s depends on the broadcast.
- Radio: 192/128 kbit/s → 32 kbit/s is an **83% / 75% lower bitrate by specification**, not a measurement; measure once the relay runs.
- The app never displays a figure for these until the phone has measured it.

## 19. Play readiness — pass / fail / manual (checked 26 Nov 2026)

| Requirement | Status | Notes |
|---|---|---|
| Signed AAB + APK | ⚙️ Manual | One run of **Android release build** (single mode) makes both, 1.0.0 (build 1), same upload key (§4) |
| Package name `com.epelawa.mobile` | ✅ Pass | Permanent once published |
| Versioning | ✅ Pass | `version` 1.0.0 and `android.versionCode` 1 in app.json (`appVersionSource: local`); raised by hand for each release |
| Target API 36 (required since 31 Aug 2026) | ✅ Pass | targetSdk 36, compileSdk 37, minSdk 24 |
| 16 KB memory pages (updates from 1 Feb 2027) | ✅ Pass (expected) | RN 0.88 / Expo 58 ship 16 KB-aligned libraries; the new modules add no native `.so`. Confirm in Play Console → App bundle explorer after the first upload |
| Edge-to-edge / predictive back (API 36) | ✅ Pass | Expo SDK 58 default; screens use safe-area insets |
| Minimal permissions | ✅ Pass | §9.11. No new permissions: downloads use the app's private folder; the data meter needs none |
| Background audio declaration | ⚙️ Manual | Foreground service: Media playback + video (§9.10). Now also covers offline past-show playback |
| Privacy policy | ✅ Pass | `https://epelawa.com/privacy` (2.6 Android app) |
| Data safety form | ⚙️ Manual | §9.7 — now includes **Crash logs** and **private messages** (updated for this release) |
| In-app and web account deletion | ✅ Pass | §9.8 |
| Content rating (IARC) | ⚙️ Manual | §9.4 (news, UGC, unrestricted internet, location sharing in Emergency) |
| News app declaration | ⚙️ Manual | §9.6 |
| UGC moderation | ✅ Pass | Reports + admin queue, member blocking (§9.12). Private messages: block, mute, report via the member's posts; messages are never public |
| Rights to broadcast and offer downloads | ⚠️ Manual | Live News and past shows are your own content: OK. Third-party music/clips inside a broadcast need licences before offering the download. Relaying Radio Lagos / Guts FM / Eagle FM at low bitrate needs each station's written permission |
| Icon, feature graphic, screenshots, descriptions | ⚙️ Manual | §7. Add screenshots of Live on Home, Past shows and Data usage |
| Reviewer login | ⚙️ Manual | App access (§9.2): a test member account; Google sign-in is optional |
| Testing track and tester rules | ⚙️ Manual | §8: personal account → closed test 12+ testers × 14 days |
| Crashes / freezes | ✅ Pass (code) / ⚙️ | Error boundaries on every screen, crash guard, Retry clears caches and reloads without signing out or deleting downloads, max 2 reloads in 3 min (no loop). Watch Android vitals |
| Slow networks / offline | ✅ Pass (code) | Offline snapshot (dropped when the app build changes), offline banner, timeouts, offline past shows |
| Low-end devices | ✅ Pass (code) / ⚙️ | Blur only on Android 12+, Data Saver, small images. Test on a 2–3 GB RAM Tecno/itel during the closed test |
| Submitted to Play | ❌ Not done | Waiting for your approval — nothing is submitted automatically (`android-release.yml` has no submit step) |

---

## 20. Member social and forum upgrade (this release)

Website **and** app. Database: migrations `member_social_and_forum_upgrade`, `live_news_audit_complete` and `social_wipe_and_fk_indexes` (all applied to production).

**Members**
- [DONE] **Public profiles** — `epelawa.com/members/<username>` and the app's member screen: photo, bio, verified tick,
  join date, followers / following / discussions / replies / answers, and their latest discussions. Names and photos in
  the forum link to them.
- [DONE] **Follow / unfollow**, follower and following lists (paged), and a "Follows you" label. A follow sends the
  other member a notification (if they allow it).
- [DONE] **Private messages** — inbox with unread counts, live conversation (new messages, edits and "Seen" arrive
  instantly over private realtime channels, with a fallback refresh), edit within 24 hours, delete, mute, archive,
  block. Push and in-app alerts for new messages respect mute and the notification settings.
  Alerts never contain the message text ("<name> · Sent you a message"), and signing out of a browser
  unlinks that browser from the member's personal alerts (news/radio alerts keep working there). Browsers that
  subscribed before the device cookie existed get it on their first visit after the push-sync v2 release; until
  that visit, and if the 2-second unlink at sign-out fails, the browser can still receive personal alerts.
- [DONE] **Who can message me**: Everyone / People I follow / Nobody. Blocked members and members who opted out
  cannot start a conversation; the reason is shown plainly.
- [DONE] New notification settings: *Social* (follows, mentions) and *Messages*, in-app and push, on web and phone.
- [DONE] App: Messages button with an unread dot on the Square tab; *Your public profile* and *Messages* in Account;
  links `epelawa.com/members/<username>` and `/messages` open the app (App Links).

**10 new forum features**
1. [DONE] Six reactions (👍 ❤️ 😂 💡 😢 🙏), one per member — tap for 👍, long-press (app) or the picker (web) to choose.
2. [DONE] Edit your own post, with an "edited" marker (staff keep the earlier versions).
3. [DONE] Quote reply.
4. [DONE] @mentions with a notification to the member mentioned.
5. [DONE] Follow or mute a discussion, and a **Following** feed.
6. [DONE] Mark solved: the starter (or staff) picks the answer; the thread shows *Solved* and the answer badge.
7. [DONE] **Trending** sort.
8. [DONE] View counts.
9. [DONE] Member profile links from every byline.
10. [DONE] Messages link with an unread badge in the member bar and dashboard.

**Phone checks for the closed test** (with two accounts)
- [ ] Follow each other → both get the follow alert; counts change on both profiles.
- [ ] Send, edit and delete a message; the other phone updates without refreshing; "Seen" appears.
- [ ] Set *Who can message me* → Nobody; the other account sees the explanation instead of the Message button.
- [ ] Block from a profile → the conversation shows as blocked and cannot receive new messages.
- [ ] React with each emoji, change it, take it back; the counts match on the website.
- [ ] Tap a push for a message → the conversation opens.

---

## 21. iPhone (phase F)  [mostly YOU, once the Apple Developer account exists]

Everything that can live in the repository is done; the remaining steps need Apple accounts.

**In the app (done)**
- Permission texts for location (while using + "Always" for journey guidance), camera, photos, microphone, speech, Face ID and contacts; background audio (radio) and background location (journeys); privacy manifest (no tracking).
- **Sign in with Apple** above Google on iPhone (App Store guideline 4.8 requires it when Google sign-in is offered). Native sheet, nonce-checked by Supabase.
- Push: Expo push tokens, so APNs works as soon as the push key is in EAS.
- **Store-policy switch:** Admin Settings → *App Store payments (iPhone)* (website) or Admin → App updates → *App Store payments* (app). Off by default: iPhones send listings without a plan or price and never show amounts or bank details; the admin agrees the plan with the owner. Android and the website are unaffected. Turn it on only once you are sure it meets the App Store rules (paid placement shown inside an app can count as a digital service that needs Apple's in-app purchase).

**Owner steps, in order**
1. Apple Developer Program membership (organisation account for Toyin Kawojue Communications) and an App Store Connect app with bundle ID `com.epelawa.mobile`.
2. Supabase → Authentication → Sign In / Providers → **Apple** → enable; **Client IDs:** `com.epelawa.mobile`. No secret is needed for the in-app (native) sign-in.
3. On a computer with the Expo CLI: `eas credentials --platform ios` → let EAS create the distribution certificate, provisioning profile and **push key (APNs)**, and add an **App Store Connect API key** (for TestFlight uploads).
4. Optional, for Google's native sheet on iPhone: create an **iOS OAuth client** in Google Cloud project **751874381073** (bundle ID `com.epelawa.mobile`), add its ID to Supabase → Google → Client IDs and set it as the EAS environment variable `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID`. Without it, iPhones use Apple's in-app web sheet for Google.
5. Vercel env `APPLE_TEAM_ID` (10 characters) so Universal Links work (§15).
6. GitHub → Settings → Variables → `ASC_APP_ID` = the app's Apple ID (App Store Connect → App Information).
7. Actions → **iOS release build** → Run workflow (tick *testflight* to upload). It uses the same version as the newest Android release; EAS raises the build number.
8. App Store Connect: export compliance (the app uses standard encryption, including encrypted chats with server-held history keys; chats are not end-to-end encrypted), App Privacy answers (match the Play Data safety form, §9.7), screenshots (6.7" and 6.5" iPhone; iPad as the app supports tablets), review notes with a demo account, then TestFlight testers and review. Every listing field (name, subtitle, description, keywords, privacy answers, screenshot list) is pre-written in `docs/app-store-listing.md` — paste, adjust, upload real screenshots.

### Reference facts
- Package: `com.epelawa.mobile` · scheme `epelawa://` · portrait (ignored on tablets on API 36)
- Supabase project `igqmybuiovaxqmrteebd` · Firebase `epelawa2026` · Vercel team `team_ieJzsCiKtLUIFGGHZKTX9apW`
- Builds: `eas.json` profiles `development`, `preview` (APK), `preview-aab`, `production` (AAB, versionCode from app.json, channel `production`), **`production-release`** (one build: signed AAB + signed APK artifact), `production-apk` (signed APK, same numbers)
- Workflows: `.github/workflows/android-preview.yml` (manual APK), `android-release.yml` (tag `mobile-v*` or manual; default single build → AAB + APK), `ios-release.yml` (manual only; App Store build, optional TestFlight)
- Play rules used here: target API 36 (from 31 Aug 2026); 16 KB pages for updates from 1 Feb 2027; 12 testers for 14 days for personal accounts created after 13 Nov 2023; developer verification rolling out in 2027.
