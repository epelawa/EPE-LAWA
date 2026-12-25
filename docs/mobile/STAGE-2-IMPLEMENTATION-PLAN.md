> Historical snapshot: Eagle FM was subsequently removed at the owner’s request.
> See `docs/platform-upgrade/DELIVERY_TRACKER.md` for current delivery status.

# STAGE 2 — Mobile Implementation Plan (EPE LAWA Android)

**Status:** Plan complete; no implementation in this PR.
**Input:** `docs/mobile/STAGE-1-REPOSITORY-AUDIT.md` (PR #355), the master development prompt, and the existing Expo 58 scaffold in `frontend/apps/mobile`.

---

## 1. Final folder structure

Built inside the existing `frontend/apps/mobile` workspace package (`@epelawa/mobile`). Expo Router replaces the screen-free entry; `index.ts` becomes the Router entrypoint.

```
app/
  _layout.tsx              Root: providers (Query, auth, player), fonts, splash gate
  intro.tsx                Cinematic first-launch brand introduction (guest-safe)
  (auth)/
    sign-in.tsx  sign-up.tsx  forgot-password.tsx  reset-password.tsx
  (tabs)/
    _layout.tsx            Five tabs: home, news, square, discover, radio
    home/index.tsx         Editorial dashboard (§6 of master prompt)
    news/index.tsx         Feed + categories + search entry
    square/index.tsx       Village Square categories + feed
    discover/index.tsx     Businesses / marketplace / who-is-who / tourism hub
    radio/index.tsx        Station directory + schedule
  article/[slug].tsx       (shared between news + home routes)
  businesses/[slug].tsx    marketplace/[id].tsx     people/[slug].tsx
  tourism/[slug].tsx       events/index.tsx
  square/thread/[id].tsx   square/new.tsx
  map-ai/index.tsx         Flagship Map AI (also linked from Home + Discover)
  map-ai/location.tsx      Location onboarding / manual selection
  player/index.tsx         Expanded Now Playing
  notifications/index.tsx  profile/index.tsx  settings/index.tsx
  auth/callback.tsx        OAuth / deep-link return handler (scheme epelawa)

src/
  components/  ui/ cards/ modals/ navigation/ feedback/   (design-system widgets)
  features/    home/ news/ community/ businesses/ marketplace/ people/
               radio/ map-ai/ notifications/ profile/
  services/    api/ auth/ media/ notifications/ maps/ ai/
  stores/      zustand stores (player, location, onboarding flag)
  hooks/  schemas/  types/  theme/  constants/  utils/  lib/
```

Rules carried over: screens stay thin; features own data access through `services/`; no business logic in UI files.

## 2. Dependency plan

All installed with `npx expo install` (SDK-matched versions) at Stage 3; versions are **not pinned in this plan** — verified at install time against Expo 58.

| Purpose | Package | Notes |
|---|---|---|
| Navigation | `expo-router` (+ `react-native-screens`, `react-native-safe-area-context`, `expo-linking`) | Scheme `epelawa` already in app.json |
| Data | `@supabase/supabase-js` | Reads via RLS; writes via existing RPCs (§5) |
| Secure storage | `expo-secure-store` | Supabase session storage adapter |
| Server state | `@tanstack/react-query` | Pagination, dedupe, cache |
| Client state | `zustand` | Player, location, onboarding flag |
| Forms | `react-hook-form` + `zod` | Validation mirrors server rules |
| Media | `react-native-track-player` (candidate A) / `expo-audio` (candidate B) | A chosen if background playback + media notification + interruption handling test cleanly on SDK 58; else B + custom notification. Decision gate: real Android build test, not Expo Go (master prompt §10) |
| Maps | `react-native-maps` (Google provider) | Rendering only. The Android map key is **public-by-design** (restricted by package name + SHA-1); geocoding/places/routing/AI stay server-side |
| Location | `expo-location` | Permission-first onboarding, least precision |
| Push | `expo-notifications` + EAS push credentials (FCM) | Server records tokens (§6) |
| Images | `expo-image` | Caching, sized thumbnails |
| Motion | `react-native-reanimated` | Intro, transitions; respects reduced motion |
| Network | `@react-native-community/netinfo` | Offline banners, retry gating |
| Sharing | `expo-sharing` + `expo-web-browser` | Canonical epelawa.com links |

Not installed: payment/checkout libs (MVP is read-only marketplace), analytics SDKs, WebView wrappers.

## 3. Screen implementation order

| # | Milestone (Stage) | Screens/work |
|---|---|---|
| 1 | Foundation (S3) | Router shell, tokens, Supabase client, auth session store, QueryClient, error boundary, offline banner |
| 2 | Intro + Home (S4) | Cinematic first-launch, short relaunch, Home dashboard with per-section states |
| 3 | News (S4) | Feed, categories, search, article detail, related, share, bookmarks |
| 4 | Auth (S4) | Sign in/up, password recovery, guest→member handoff preserving intent |
| 5 | Discover (S4) | Businesses → marketplace (read-only) → who-is-who → tourism/events |
| 6 | Village Square (S4) | Feed, categories, thread detail, create/comment/react/report (auth-gated) |
| 7 | Radio (S5) | Player service, mini-player, Now Playing, schedule, background playback |
| 8 | Map AI (S5) | Location onboarding, chat, structured cards, route drawing, handoff |
| 9 | Push + deep links (S5) | Device registration, preferences, validated deep-link routing |
| 10 | Profile/settings (S5) | Profile, notification prefs, sign-out, account deletion |
| 11 | Hardening (S6) | Security tests, device matrix, perf, EAS builds, release prep |

## 4. Design system

Tokens in `src/theme/`:

- Color: `forest #123B2B`, `sand #E8E3D7`, `ivory #FAF9F5`, `charcoal #262B28`, plus derived surfaces (white cards on ivory, forest-on-ivory text, sand borders `1px` hairlines) and semantic states (error/success/buffering).
- Type scale: editorial headline hierarchy (display/headline/title/body/caption), charcoal on light; system font stack first (perf on Nigerian networks), no webfont download before first paint.
- Spacing: 4-pt grid; radii restrained (cards 12–16, buttons 10); shadows subtle (elevation ≤ 4).
- Components: Button (primary forest / secondary outline / ghost), Input, Card, ArticleCard, BusinessCard, PersonCard, StationCard, StructuredAnswerCards (place/route/transport/general per master prompt §11.4), Modal, BottomSheet, Skeleton, EmptyState, ErrorState, Badge, MiniPlayer, TabBar.
- Motion: purposeful only — intro sequence, tab transitions, route drawing, player state morph, bookmark feedback, skeleton shimmer; all gated behind `prefers-reduced-motion`.

## 5. Backend integration map

**Reads — direct Supabase with anon key (RLS-protected public data):** `articles`+`article_versions` (published), `categories`/`tags`, `businesses` (+ `business_discovery_search` RPC), `products`, `people`, `tourism_destinations`, `events`, `forum_*`, `radio_schedule`, `broadcasters`, `stream_status_checks`, `site_polls`. Pagination via `.range()`; no full-table downloads.

**Member writes — existing RPCs called with the authenticated session (no new API layer needed):** `forum_create_thread`, `forum_vote`, `forum_react_toggle`, `forum_thread_read_mark`, `comment_vote_toggle`, `article_like_toggle`, `topic_follow_toggle`, `member_request_song`, `member_event_submit`, `member_file_correction`, `member_handle_availability`, `bootstrap_verified_member_profile`, `saved_articles` (owner RLS), `notification_preferences` (owner RLS), `record_article_view`.

**New server endpoints (Next.js route handlers in `frontend/apps/main/app/api/`, same repo):**
- `POST /api/mobile/push/register` + `DELETE …` — authenticated; records device token (§6).
- `POST /api/mobile/map/assistant` — streams the Map AI reply (reuses `lib/ai/map-assistant.ts`); accepts origin + question; validates server-side; returns NDJSON events identical to the web route. Mobile never talks to AI providers.
- `GET /api/mobile/map/popular` — popular questions cache.

**Never mobile-reachable:** staff RPCs, admin actions, provider keys, service role. Existing server actions are not called from the app.

**Deep links:** scheme `epelawa` → `epelawa://article/[slug]`, `…/square/thread/[id]`, `…/map-ai`, `…/player` etc. Incoming links validated against a route allowlist before navigation; unknown targets fall back to Home.

## 6. Database changes required (only one)

1. **`mobile_devices`** — `id uuid pk`, `user_id uuid not null references auth.users on delete cascade`, `expo_push_token text not null unique`, `platform text default 'android'`, `app_version text`, `enabled boolean default true`, timestamps. RLS: owner-only select/update/insert; revoke anon; service-role manage. `set_updated_at()` trigger. Registered via authenticated direct insert (RLS owner check) — no privileged endpoint needed for registration itself; the dispatch endpoint (`/api/push/dispatch` extension) resolves tokens server-side with service role.
2. No other schema changes. Bookmarks, preferences, forum, comments, reactions all exist. Any future change follows the forward-only migration + PGlite test + MCP apply-to-production convention.

## 7. Testing plan

- **Unit/logic (vitest, monorepo-native):** theme tokens, answer-card parsing, deep-link allowlist validation, location bounds (`insideEpeDivision` reuse), stream URL constants (pin the three real URLs — no fabricated streams), fare-estimate disclaimer presence.
- **Component (jest-expo + React Native Testing Library):** auth flows (guest→auth intent preservation), news pagination + empty/error states, forum permission gating (guest sees read-only), Discover cards, player controls, notification permission-denied path.
- **Integration (against local/preview Supabase, never production data):** RLS proof — anon cannot read drafts or staff tables; member can only touch own rows; `mobile_devices` owner-only.
- **Map AI:** location granted / denied / manual; invalid destination; provider failure → clear error + no fabricated results; follow-up without re-asking origin; external handoff URL correctness.
- **Device matrix (manual, real Android):** background radio playback, media notification + lock-screen controls, audio interruption (call), network recovery, back behaviour, small screens + font scaling, offline startup.
- **CI:** `pnpm --filter @epelawa/mobile typecheck` + jest/vitest suites wired into existing turbo pipeline; no test marked passing without execution (master prompt §19).

## 8. Risks and decisions to confirm at implementation time

- `react-native-track-player` vs `expo-audio` compatibility with SDK 58 → decided by the Stage 5 device test gate.
- Google Maps Android SDK key quota/registration (owner must create the key; it is not a secret but must be SHA-1 restricted).
- Firebase project for FCM push credentials (owner console step; server `FIREBASE_*` vars already documented in `.env.example`).
- Eagle FM Zeno relay instability → represented honestly; status surfaced from `stream_status_checks` where available.
- Logo/splash assets: locate the approved logo in repo/public assets or request the original from the owner before Stage 4 (intro animation needs it; nothing will be redesigned).

## 9. Stage 3 entry checklist (immediately next)

1. Add Router + core deps via `expo install`; rewire entrypoint.
2. `src/theme` tokens + baseline UI kit (Button, Card, Screen, Skeleton, Empty/Error states).
3. Supabase client (SecureStore adapter) + auth session store + guest mode.
4. QueryClient provider, error boundary, offline banner.
5. `(tabs)` shell with five tabs and reserved feature routes (stubs, no fake data).
6. Typecheck + tests green through root turbo; keep website untouched.
