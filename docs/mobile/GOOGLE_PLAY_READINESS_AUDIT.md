# Google Play Readiness Audit — Android

Branch: `fix/google-play-readiness`
Package: `com.epelawa.mobile`
Date: 13 December 2026
Release gate: **POLICY REVIEW REQUIRED** (see §7 — not submission-ready)

This document records what was inspected, what was changed, and what remains
unverified. Changes are evidence-backed; nothing here is claimed as tested unless
a command was actually run and passed.

---

## 1. Risk summary

| ID | Risk | Finding | Status |
| --- | --- | --- | --- |
| P0-1 | P0 | Chat screens claimed chats were "end-to-end encrypted … not even Epe Lawa". Migration `20270129091000` keeps a server-held `chat_history_keys` row and the phone uploads a copy sealed with it. The claim was false in the APK, on the website and in the privacy policy. | Fixed |
| P0-2 | P0 | `ACCESS_BACKGROUND_LOCATION` requested; Google Play restricts background location to core features and requires a declaration + review. Journey guidance does not need it. | Fixed |
| P0-3 | P0 | No public child-safety (CSAE) standards page. | Fixed |
| P1-1 | P1 | Privacy policy stated "No analytics or tracking scripts … are used", but `record_site_visit` records a visit per browser per UTC day. | Fixed |
| P1-2 | P1 | Privacy policy described background location on Android as a live capability, including "Allow all the time". | Fixed |
| P1-3 | P1 | `isAndroidForegroundServiceEnabled` was implicit. It defaults to the value of `isAndroidBackgroundLocationEnabled`, so disabling background location would have silently removed `FOREGROUND_SERVICE_LOCATION` and broken screen-locked journeys. | Fixed |
| P1-4 | P1 | Account deletion refused users with purchase records (`api/auth/mobile`). The new `member_delete_self` RPC deletes ordinary accounts and anonymises purchase accounts; source and PGlite tests are complete, but deployment and live verification remain. | **Source fixed; rollout pending** |
| P1-5 | P1 | `site_pages` DB override replaces the legal page entirely. Corrected source text is invisible while a stale row exists. | **Needs owner action** |
| P2-1 | P2 | Android `targetSdkVersion` not confirmed (CNG prebuild not run). Contacts/target-SDK investigation incomplete. | **Unverified** |
| P2-2 | P2 | `docs/legal/encryption.md`, referenced by `crypto/e2ee.ts:13`, does not exist. | Open |

---

## 2. Background location — Android

### Decision
Remove `ACCESS_BACKGROUND_LOCATION`. Keep journey guidance working with the
screen locked by relying on the location foreground service.

### Evidence it is safe
1. **expo-location 58.0.24 source** — `android/src/main/java/expo/modules/location/LocationModule.kt:316-334`. The background-permission check is gated behind the foreground-service check:
   - `val shouldUseForegroundService = options.foregroundService != null`
   - `if (!shouldUseForegroundService && isMissingBackgroundPermissions()) throw LocationBackgroundUnauthorizedException()`
   - `if (shouldUseForegroundService && !hasForegroundServicePermissions()) throw ForegroundServicePermissionsException()`
   Passing `foregroundService` swaps the requirement from background location to foreground-service permissions.
2. **expo-location manifest** declares only `ACCESS_COARSE_LOCATION`, `ACCESS_FINE_LOCATION` and a `<service android:foregroundServiceType="location">`. It never declares `ACCESS_BACKGROUND_LOCATION`; the plugin adds it only when asked.
3. **Android platform docs** (developer.android.com/develop/sensors-and-location/location/permissions, retrieved 13 Dec 2026): the system treats an app as using *foreground* location when "your app is running a foreground service … Your app retains access when it's placed in the background, such as when the user presses the Home button … or **turns their device's display off**." The same page lists "turn-by-turn directions" as a foreground example.

### Changes
- `frontend/apps/mobile/app.json` — `isAndroidBackgroundLocationEnabled: false`; `isAndroidForegroundServiceEnabled: true` kept **explicitly** (it would otherwise default to `false`); `android.permission.ACCESS_BACKGROUND_LOCATION` added to `blockedPermissions` so a transitive dependency cannot reintroduce it.
- `frontend/apps/mobile/src/features/journey/store.ts` — the background grant, its disclosure dialog and its permission request are skipped on Android; iOS is unchanged. `startBackground()` only requires the background grant on iOS.
- Effect on the merged manifest: drops `ACCESS_BACKGROUND_LOCATION` and `RECEIVE_BOOT_COMPLETED`; keeps `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_LOCATION`, `POST_NOTIFICATIONS`.

### Limits, stated plainly
- This covers **screen locked / app backgrounded while the journey foreground service is running** (case a). It does **not** survive the user killing the app: `killServiceOnDestroy: true`, and Android will not restart a terminated app for a location event.
- **UNTESTED on a physical Android device.** No device was available. Emulator or static inspection is not equivalent and is not claimed here.
- `POST_NOTIFICATIONS` (Android 13+) is a runtime permission. If denied, the service still runs but the progress notification is hidden. Not verified on device.

---

## 3. Chat encryption wording

### Actual architecture (evidence)
- Signal per-device delivery is genuinely client-side: identity private keys stay in the phone store (`src/features/chat/crypto/e2ee.ts`).
- **But** migration `backend/supabase/migrations/20270129091000_chat_cloud_history_tools.sql:16-20` creates `chat_history_keys(conversation_id, key)` with the key stored **in cleartext**, generated by the database (`:48-51`).
- The phone imports that key and uploads one sealed copy of every message: `src/features/chat/cloud-history.ts:29,40-43,59`, called on every send at `engine.ts:203`.
- EPE LAWA therefore holds both key and ciphertext, so it **can** access and restore this chat history. These chats are not end-to-end encrypted.
- The `e2ee` flag is structurally constrained (`20270115090000:156`): `dm`, `group`, `saved` are flagged; `general` and `channel` are stored as readable plaintext and were already honestly labelled "encrypted in transit and at rest".

### Changes
Replaced every user-facing E2EE claim with wording stating: messages are encrypted; EPE LAWA holds the history key and can restore/access that history; general chat and channels are not encrypted that way.

- Mobile: `app/chats/[id].tsx` (intro note, header label, subtitle), `app/chat-info/[id].tsx`, `app/chat-safety/[user].tsx` (×2), `app/chat-new.tsx`, `app/chat-privacy.tsx`, `app/(tabs)/square/index.tsx`, `app/admin/moderation.tsx`, `src/features/chat/export.ts`.
- Website: `app/privacy/page.tsx` (×6), `app/chats/page.tsx`, `app/forum/page.tsx` (×2), `app/page.tsx`, `app/get-the-app/page.tsx`, `app/about/page.tsx`.
- Admin: `app/(protected)/moderation/chats/page.tsx`.
- Docs: `docs/00-master-plan.md` §3 and §4; `production.md` Data safety row.
- CI enforcement removed: `frontend/tests/square-chat-hub.test.mjs:30` asserted the `/chats` page contained "end-to-end encrypted"; it now asserts "encrypted".

`export.ts` mattered most: the false claim was written into the `.txt` file users share with third parties.

### Deliberately unchanged
The encryption implementation. No keys, key management, RLS or session handling was touched.

---

## 4. Privacy accuracy — visit recording

### What the code actually does
- `backend/supabase/migrations/20261203170000_site_visitor_analytics.sql` — `site_visits(visitor_key, visited_on)` with `unique (visitor_key, visited_on)`; key constrained to `^[a-f0-9]{32}$`.
- `record_site_visit` is `security definer`, executable by `anon`, and ignores a repeat visit for the same browser and UTC day.
- The key is generated in the browser (`lib/visitor-key.ts`, `crypto.randomUUID()`), stored in `localStorage`. It is **not** an IP address and **not** linked to an account.
- Mounted for the whole public site at `frontend/apps/main/app/layout.tsx:128`. Live.
- Reads are aggregate only: `staff_analytics_visitors` / `staff_analytics_visitor_total`, capability-gated to `article.publish`, `business.review` or `moderation.review`.
- **No retention or cleanup policy exists** for `site_visits`. The policy therefore makes no retention claim.
- **No third-party analytics SDK** is present in `main`, `mobile` or `admin` (checked package.json files for posthog, segment, mixpanel, gtag, amplitude, sentry, bugsnag, firebase/analytics).

### Changes
`frontend/apps/main/app/privacy/page.tsx`: the "no analytics" summary bullet and the cookies paragraph now describe the visit counter accurately — what is stored (random key + date), what it is not (IP, account, name), who can read it (permitted staff, aggregates only), and the once-per-browser-per-day rule. Article view counting is disclosed as using the same key.

### Not claimed
No anonymisation, aggregation or retention claim is made beyond what the code enforces.

---

## 5. Child safety (CSAE)

Created `frontend/apps/main/app/child-safety/page.tsx` — a public, signed-out page using the existing `InformationPage` design system, with: EPE LAWA identification; explicit CSAE prohibition; reporting paths that exist in the product; how reports are reviewed and material removed; authority reporting; and `hello@epelawa.com`.

Every reporting route named was verified in code:
- message → `app/chats/[id].tsx:719` ("Report")
- comment → `src/features/news/comment-section.tsx:295`
- person → `app/chat-info/[id].tsx:202` ("Report <name>")
- support page and email

Blocking also exists (`blockMember`, `app/chat-info/[id].tsx:199`, `app/security/blocked-members`) but is not claimed on that page.

Linked from: `app/guidelines/page.tsx` §9 and the in-app Account screen (`app/account.tsx`, opens `/child-safety`).

**Route is not deployed.** `https://epelawa.com/child-safety` returns 404 until this branch is merged and deployed. Play Console must not be given the URL before then.

---

## 6. Account deletion — source implementation added

`backend/supabase/migrations/20270210093000_member_delete_self.sql` adds the user-scoped
`public.member_delete_self(text)` RPC. It requires the member JWT and `DELETE`, rejects staff,
revokes sessions, deletes ordinary auth accounts, and falls back to anonymisation when purchase
or other required records prevent deletion. Purchase contact, delivery, payment-access and
profile identity fields are removed or replaced; financial totals and audit evidence remain.

`frontend/apps/main/app/api/auth/mobile/route.ts` now calls this RPC through a client carrying
the member's bearer JWT, rather than calling `auth.admin.deleteUser` directly. The app and web
deletion/privacy copy describe the anonymised purchase-record behavior.

The PGlite schema suite passes both ordinary deletion and purchase-record anonymisation. No
production migration, production deletion, deployment or physical-device test has been run.
Apply the migration and verify both paths with throwaway accounts before submission.

Staff-account deletion remains blocked, as required.

---

## 7. Release gate

**POLICY REVIEW REQUIRED.** Not ready for production submission.

Blocking items:
1. Deploy and verify the self-delete RPC, including purchase-record anonymisation (P1-4 rollout gate).
2. `site_pages` legal override — stale DB rows would keep the old E2EE and background-location wording visible (P1-5).
3. Physical-device journey verification (untested).
4. `/child-safety` not deployed.
5. Android target SDK and merged-manifest verification (`expo prebuild` not run).

A successful build alone would not mean Play compliance; Google makes the final
decision.
