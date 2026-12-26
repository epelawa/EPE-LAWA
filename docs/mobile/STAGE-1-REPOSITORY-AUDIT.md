> Historical snapshot: Eagle FM was subsequently removed at the owner’s request.
> See `docs/platform-upgrade/DELIVERY_TRACKER.md` for current delivery status.

# STAGE 1 — Repository Audit (EPE LAWA Android)

**Status:** Complete. Read-only audit; no production data changed, no mobile features implemented.
**Audited at:** commit `d4e4fe0` (after PR #354). Branch `docs/mobile-stage1-audit-54122e`.

---

## 1. Architecture report

The repository is a pnpm + turbo monorepo (Node >=22 <25, pnpm 10.34.9):

```
frontend/apps/main      Next.js 16 / React 19 public site (epelawa.com), webpack build
frontend/apps/admin     Next.js 16 admin workspace, basePath /admin (epelawa.vercel.app)
frontend/apps/mobile    Expo 58 scaffold (NEW — see §2)
frontend/packages/ui    @epelawa/ui shared components (Panel, SubmitButton, EmptyPanel)
frontend/packages/image-optimizer
backend/supabase/migrations   146 forward-only SQL migrations
backend/tests           PGlite per-migration tests (node:test)
frontend/tests          source-pin tests (node:test), browser-smoke (Playwright)
frontend/vitest         unit tests
backend/packages        auth, editorial, http-security helpers
```

**Server model.** Both Next apps are server-centric: pages are React Server Components, writes go through Server Actions and direct Supabase queries using either the cookie-session user client (`lib/supabase.ts`, `@supabase/ssr createServerClient`) or `SUPABASE_SERVICE_ROLE_KEY` for trusted server-side operations. There is **no REST layer for clients** — server actions are not mobile APIs (§12).

**Data model.** Single Supabase project (`igqmybuiovaxqmrteebd`), 131 public tables, **all with RLS enabled**. Privileged tables (ai_*, staff_*, web_push_devices, support tickets, private data) are revoked from `anon`/`authenticated` and used only server-side via service role.

**Cron.** pg_cron in the database drives AI autopilot ticks (every 15 min → `ai_tick_dispatch()` → `/api/ai/tick` with single-use nonces), push scheduling, and stream status checks. Admin settings-cron page surfaces `cron_job_history`.

**Key shared conventions:** forward-only migrations; `revoke … from public, anon, authenticated` + explicit grants; `set_updated_at()` trigger on every table with `updated_at`; capability model (`has_capability()` = staff_capability_grants × staff_profiles) gates staff RPCs; `audit_event(actor_kind, action, object_type, object_id, result, details)`; source-pin tests that fail when pinned source files change.

## 2. Existing mobile scaffold (important discovery)

`frontend/apps/mobile` **already exists** (merged PR #354). It is a deliberately screen-free scaffold:

| Fact | Value |
|---|---|
| Package | `@epelawa/mobile`, pnpm workspace member |
| Expo SDK | `~58.1.0` (current stable at scaffold time) |
| react-native | `0.88.1`, react `19.3.0`, TypeScript `6.0.3` (devDep) |
| Entry | `index.ts` → `App.tsx` which returns `null` (screen-free) |
| app.json | slug `epe-lawa-mobile`, scheme **`epelawa`** (deep links already reserved), portrait, light userInterfaceStyle |
| Scripts | start / android / ios / typecheck (`tsc --noEmit`, wired into root turbo) |
| Missing | Expo Router, navigation, design tokens, Supabase client, assets (icon/adaptive/splash), EAS config, any feature code |

**Implication:** Stage 3 starts from a real, workspace-integrated Expo 58 app, not from scratch. Expo Router and all feature dependencies still need to be added with Expo-compatible versioning (`npx expo install`).

## 3. Feature inventory (web)

**Public site (`frontend/apps/main`):**
- **News**: feed, article pages (`/news/[slug]`), categories, tags/hashtags, breaking news, authors, search (`/api/search`, `search_published_news`), article likes (member + guest votes), comments (member + guest with moderation), views tracking, bookmarks (`saved_articles`), corrections (guest-submittable), topic follows, newsletter.
- **Digital Village Square** (`/forum`): categories (seeded), threads, posts, reactions, polls, read-tracking/unread, reporting, staff moderation. All writes authenticated.
- **Business directory**: listing + detail pages, submissions + claims + review moderation, reviews, featured slots, ads (`business_ad_slots`), contact-click tracking, verification badges, `business_discovery_search` RPC.
- **Marketplace**: `products`, `orders`, `order_items`, `payments`, `payment_events`, `delivery_requests`, `marketplace_order_request` + `order_advance` RPCs. **Currently empty in production (0 products)** — discovery-ready, no checkout maturity; MVP should stay read-only per master prompt.
- **Who Is Who** (`/who-is-who`): people directory with offices, sources, verifications, guest correction requests. Editorially managed only (matches prompt requirement).
- **Radio** (`/radio`): station directory, web player, programme schedule in WAT, `/api/radio/schedule.ics`, song requests, on-air reminders.
- **Itan Ilu Mi** (`/itan-ilu-mi`): community history records + guest contributions + correction workflow.
- **Tourism** (`/tourism/[slug]`): published destinations with coordinates, opening hours, submission queue.
- **Events**: listing, member submission queue, ICS feeds.
- **Map AI** (`/map`): chat-first assistant, voice input, location permission, correction queue. See §10.
- **Support**: ticket create + private ticket view by reference+hash (`/support/ticket/[reference]`).
- Misc: gallery, broadcasters, careers, jobs, advertise, contact, legal pages (editable `site_pages`), polls, site-wide search, EN/YO translation dictionary (`lib/yo/*`).

**Admin (`/admin`, capability-gated):** newsroom (create/edit/publish/unpublish/delete, breaking, tags, reedit), moderation (comments + forum), people, business review, events, tourism, history review, radio authoring + song requests, broadcasters, careers, media/assets, ads, members (list/delete/message/ban), roles & capability grants, support tickets, AI suite (chat with auto-confirm, scheduler, processes/runs), analytics, emails, storage, backups, settings (incl. cron), logs, map-corrections review, site pages, legal pages.

## 4. Database inventory

**146 migrations**, forward-only. Production ledger head verified: `20261201061500 ai_provider_gateways` (Supabase assigns its own version numbers), then `ai_tick_15_minute_schedule` applied.

**131 public tables, every one RLS-enabled.** Grouped:

- **Editorial**: articles, article_versions, article_version_tags, article_views, article_likes, article_correction_reports, authors, categories, tags, comments (+ votes/reports/guest votes), media_assets, site_pages, site_polls, episodes.
- **Forum**: forum_categories, forum_threads, forum_posts, forum_reactions, forum_polls(+options/votes), forum_reports, forum_thread_reads.
- **Directory/commerce**: businesses (+ categories, photos, reviews, claims, verifications, featured, ad_slots, contact_clicks, review_moderation_history), people (+ offices, sources, verifications, corrections), products, orders, order_items, payments, payment_events, delivery_requests, events, tourism_destinations/submissions, history_records (+contributions, correction_requests, sources), broadcasters, job_postings/applications, gallery photos (media).
- **Members**: profiles, member_bans, saved_articles, topic_follows, notification_preferences, notifications, reader_presence.
- **Staff/auth**: staff_profiles, staff_roles, staff_role_assignments, staff_role_capabilities, staff_capability_grants, capabilities, auth_email_tokens/queue/events, auth_signin_throttle, auth_rate_limit_buckets.
- **Support**: support_tickets (EPE-XXXXXX references, access_hash), support_ticket_messages, private_enquiries (legacy — being routed into tickets).
- **Radio**: radio_schedule, radio_rights_records, radio_song_requests, stream_config, stream_status_checks, programmes.
- **AI**: ai_settings, ai_provider_keys (AES-256-GCM vault), ai_runs, ai_model_calls, ai_job_models, ai_activity, ai_admin_chat_* (messages/actions/prefs), ai_news_seen, ai_tick_nonces.
- **Map**: map_verified_knowledge, map_correction_submissions, map_assistant_answers.
- **Push**: push_subscriptions (web push/VAPID), web_push_devices (guest, encrypted), push_scheduled_sends, push_schedule_settings.
- **Ops**: audit_events, admin_activity_log/summaries, site_visits, form_rate_buckets, cron_job_history, storage_jobs/compressed, maintenance, newsletter_*.

**Key RPCs (public schema):** ~150 custom functions including editorial workflow (`article_create/publish/unpublish/revise/review/set_breaking`, `newsroom_article_delete`), member actions (`forum_create_thread`, `forum_vote`, `forum_react_toggle`, `comment_vote_toggle`, `article_like_toggle`, `topic_follow_toggle`, `member_request_song`, `member_event_submit`, `member_business_claim`, `member_file_correction`, `bootstrap_verified_member_profile`, `member_handle_availability`), business (`business_submit`, `business_discovery_search`, `business_track_click`), support (`private_enquiry_submit`, `staff_support_*`), push (`push_subscription_register`, `push_scheduled_claim`, `push_radio_tick`, `web_push_devices_reap`), staff gates (`has_capability`, `require_capability`, `staff_roles_authorized`, `is_primary_administrator`), map (`map_assistant_answer_record`, `map_correction_decide`), analytics (`record_article_view`, `record_site_visit`, `staff_analytics_*`), marketplace (`marketplace_order_request`, `order_advance`), newsletter, signin throttle, form rate limiting.

**Row counts (production snapshot, read-only):** articles 3, forum_threads/posts 1/1, businesses 3, tourism_destinations 4, support_tickets 3, web_push_devices 3, notification_preferences 1; people/products/orders/events/radio_schedule/push_subscriptions/saved_articles = 0. Content is sparse — the mobile app must have excellent empty states.

## 5. API inventory (HTTP endpoints)

`frontend/apps/main/app/api/**` (30 routes): `ai/tick` (nonce-gated autopilot), `analytics/visit`, `auth/email-queue`, `auth/send-email`, `business-directory/track`, `cron/database-ping`, `cron/history`, `events/calendar.ics`, `events/[slug]/ics`, `forum/react`, `forum/read`, `health`, `health/email`, `live/home` (edge-cached 15s), `live/forum`, `live/presence`, `live/queues`, `map/assistant` (NDJSON stream), `map/corrections`, `map/popular`, `news/view`, `notifications/fcm`, `notifications/subscribe` (+ `/status`), `push/dispatch`, `push/scheduled`, `radio/guts`, `radio/schedule.ics`, `search`, `webhooks/resend`. Admin has one: `/api/live/queues`.

Feeds/pages: `/feed.xml`, `/sitemap.xml` (ISR 1h), `/robots.txt` (disallows /admin, /api/, /login, /auth, /dashboard).

**Mobile-relevant read paths already exist as tables/views with RLS for anon** (published articles, published businesses, forum reads, tourism, people). The mobile app can read most public content directly from Supabase with the anon key.

## 6. Authentication audit

- **Members**: email/password (`auth/actions.ts`: signUp with custom email codes via `auth_email_tokens` + Resend — Supabase Auth never sends mail; signInWithPassword), **Google OAuth** (`signInWithOAuth({ provider: "google" })`), password reset, session via `@supabase/ssr` cookie storage. Handles via `member_handle_availability`/`bootstrap_verified_member_profile`. Member bans + signin throttle (multi-migration atomic admission system).
- **Staff**: same Supabase auth, Google PKCE sign-in (`admin/lib/supabase-access.ts`), `staff_profiles` + `staff_roles_authorized()` (hardcoded primary admin emails) + `has_capability()` grants. Admin session cookies read in proxy for logging.
- **Guests**: full read access via RLS; guest comments/votes with rate limits; guest push devices (encrypted `web_push_devices`).
- **Mobile implications**: use `@supabase/supabase-js` with **Expo SecureStore** as the storage adapter (sessions at rest), PKCE flow for Google on Android, deep-link return for OAuth callbacks under scheme `epelawa` (already reserved in app.json). Password recovery links must be configured to land in the app (or a web handoff). No second auth system needed — all member capabilities the app needs exist.

## 7. Security findings

- ✅ RLS on all 131 tables; service-role only for privileged tables (revoked from anon/authenticated).
- ✅ Proxy (`proxy.ts`): per-request CSP nonce, maintenance gate (503s with no-store), cross-site API write guard (403 `cross_site_request`), admin request logging via `waitUntil` (field redaction, never blocks).
- ✅ Rate limiting: `form_rate_limit` (HMAC-keyed buckets, scoped), auth email codes hashed with optional pepper, single-use links, signin throttle, single-use AI tick nonces, human-check removed (PR merged) replaced by throttle lanes.
- ✅ Provider keys encrypted at rest (AES-256-GCM, `AI_KEYS_SECRET`); `.env.example` is thorough, documents every var, marks never-client vars; no secrets in client bundles found in audit.
- ✅ Staff actions audited (`audit_event`), primary-admin immutability enforced, restore workflow reviewer-gated.
- ⚠️ Findings for the mobile build: (a) `staff_roles_authorized` hardcodes primary admin emails — a known wart, not a mobile blocker; (b) capability-grant bug ("granted access doesn't work") is a live web issue being fixed separately — **must be resolved before staff features exist on mobile**, though mobile MVP needs no staff features; (c) web push keys are in env — mobile push (FCM) needs its own Firebase project wiring; `lib/fcm-send.ts` (HTTP v1) and `lib/fcm-client.ts` already exist but are dormant until Firebase env vars are set.
- Mobile-specific requirements carried into Stage 2+: SecureStore, validated deep links, server-side validation of every privileged operation, no privileged keys in the app bundle, location least-privilege.

## 8. Radio integration findings

Stations are **hardcoded in `frontend/apps/main/lib/`**, not in the database:

| Station | Source file | Stream URL |
|---|---|---|
| Radio Lagos 107.5 | `lib/radio-lagos.ts` | `https://azstream.elektranbroadcast.com/listen/radiolagos1075/radio.mp3` |
| Guts FM 104.9 | `lib/guts-radio.ts` | `https://stream.voltsradio.com/listen/cfm/radio.mp3` |
| Eagle FM 102.5 | `lib/eagle-radio.ts` | `https://stream.zeno.fm/tqfux3rznv8uv` (public Zeno.fm relay of Eagle's own player) |

- `lib/radio-store.ts` is the single-player state machine (one active `<audio>` element, station switching stops the previous stream — the exact model the mobile player service must replicate).
- **Eagle FM availability**: the Zeno relay has been intermittently unavailable; the web player shows a compact error with a link to Eagle's Zeno page (`radio-player.tsx` lines ~85–90). The app must represent this accurately — error state + external fallback link, never a fabricated stream.
- `stream_config` + `stream_status_checks` tables exist (cron-checked stream status); `radio_schedule` table exists but is empty — programmes shown on web come from editorial data; schedule.ics is generated.
- `push_radio_tick` RPC powers on-air reminders (Thursday 1:30 pm WAT behaviour).
- Mobile plan: background-capable player (`expo-audio`/`react-native-trackplayer` decision in Stage 2), Android media notification, one active player, stream status surfaced from `stream_status_checks` where useful.

## 9. Existing AI capabilities

`frontend/apps/main/lib/ai/`:
- **Providers**: 7 gateways (openrouter, kilo, gemini, groq, cerebras, mistral, nvidia) with a per-provider on/off toggle (`ai_settings.disabled_providers`, PR #351), encrypted key vault, model catalogue with free-tier discovery.
- **Runner**: `runAutopilotPass` + jobs: news (ingest/draft/publish), support (tickets), businesses, moderation, ads, admin-logs, enquiries exports, news-reedit. 15-minute pg_cron heartbeat, live progress, per-job model picker (admin scheduler page).
- **Admin chat**: executes admin actions (publish/unpublish/delete articles, delete members, messages) with auto-confirm toggle (PR #342).
- **Map AI**: see §10.
- **Push integration**: `ai_breaking_save`, breaking-news push through web push + dormant FCM.

**Mobile relevance:** the AI orchestration is server-side behind `/api/map/assistant` and admin actions. The mobile Map AI should call a server endpoint (new authenticated route or the existing one) — never the provider APIs directly — reusing the same provider-adapter layer so gateway toggles apply to mobile too.

## 10. Map AI readiness

Existing web implementation (`app/map/`, `lib/ai/map-assistant.ts`, `lib/map-location.ts`, `lib/map-aliases.ts`, `lib/epe-area.ts`):
- Chat-first UX: NDJSON streaming (`/api/map/assistant`), typed reveal, voice transcription (Web Speech API), location permission card, follow-ups, popular questions (`/api/map/popular`, cached in `map_assistant_answers`).
- **Grounding pipeline**: verified local data first (`published_businesses`, `tourism_destinations`, `map_verified_knowledge` — staff-curated, `verified_at` stamps), then **OpenStreetMap Nominatim** (bounded to `EPE_DIVISION_BOUNDS`, countrycodes=ng, allow-listed host, 6s timeout), then Wikipedia. All coordinates validated with `insideEpeDivision()` — nothing fabricated outside verified sources; `grounded`/`unsure`/`fallback` flags exist on every reply.
- **Fares/transport**: `AssistantOption[]` (mode/cost/time/note) sourced from verified knowledge with `verified.fares/hours` stamps; disclaimers for estimates.
- **Map rendering**: currently Google Maps **links + embeds** (`google.com/maps/dir/`, `/search/`) — not an interactive SDK map. Corrections flow: guest submissions → `map_correction_submissions` → staff `map_correction_decide`.
- **Readiness verdict:** the hard part (grounded answer engine, structured replies, verified place data, language handling EN/YO, answer caching) exists and is reusable server-side. **Missing for mobile:** native interactive map rendering, device location (Expo Location), route geometry visualisation, external navigation handoff (native intent), background-safe streaming. Provider-adapter architecture (map render / geocode / places / route as swappable interfaces) is a Stage 2–5 build; Nominatim/OSM is already an implicit provider for geocoding, Google for handoff — evaluate Mapbox vs Google SDK for rendering per master prompt §11.5.

## 11. Push notifications readiness

- **Web push (live)**: VAPID (`NEXT_PUBLIC_VAPID_PUBLIC_KEY`), `/api/notifications/subscribe` (+status), `push_subscriptions`, guest devices encrypted (`web_push_devices`, `PUSH_DATA_KEY`), scheduled sends (`push_scheduled_sends`, `push_schedule_settings`), dispatch endpoints, `notification_preferences` table (1 row) for member preferences.
- **FCM (dormant, wired)**: `lib/fcm-send.ts` (HTTP v1, node crypto), `lib/fcm-client.ts` (browser SDK), `/api/notifications/fcm`, breaking-news routing with web-push fallback. Blocked only on Firebase env vars.
- **Mobile**: FCM is the natural Android path but Expo Notifications (with EAS push credentials) is the Expo-native route — decide in Stage 2. **No native device-token table exists yet** (`push_subscriptions` holds web endpoint subscriptions; `web_push_devices` holds web FCM tokens). A `mobile_devices` table or extension of `web_push_devices` will be required, per master prompt §15's "only if equivalent does not exist" rule — equivalents exist for web but not for native Android.

## 12. Missing functionality for mobile (gap list)

1. **No mobile API layer** — server actions are not callable from React Native. Needed: explicit authenticated endpoints (or Supabase direct reads + a small set of route handlers for writes) for forum writes, comments, reactions, bookmarks, profile, push registration, Map AI streaming.
2. **Expo Router + navigation** absent from scaffold; deep-link wiring for scheme `epelawa` not yet configured in app.json (`intentFilters`/`expo-router`).
3. **No design tokens** — palette (#123B2B, #E8E3D7, #FAF9F5, #262B28) exists only in the master prompt; must be built as a token system.
4. **No assets** — app icon, adaptive icon, splash, and the brand logo asset need to be sourced from the repository/public assets or requested from the owner.
5. **No EAS config** (`eas.json`), no package identifier, no versioning strategy.
6. **Native device registration for push** (see §11).
7. **Member auth on mobile** — SecureStore adapter, Google OAuth return-to-app handling, password-reset flow decision.
8. **Bookmarks** — `saved_articles` exists and is reusable; needs mobile endpoints (currently only reachable via web server actions).
9. **Empty-data reality** — most tables are near-empty in production; UI must not assume content.
10. **CI/coverage** — no mobile test infra yet; plan in Stage 2 (jest/RNTL or similar, Expo-compatible).

## 13. Required dependencies (Stage 2 plan input; install with Expo-compatible tooling)

Core: `expo-router`, `@supabase/supabase-js` (+ SecureStore adapter), `@tanstack/react-query`, `zustand`, `react-hook-form`, `zod`, `expo-image`, `expo-notifications`, `expo-secure-store`, `expo-location`, `expo-splash-screen`, `react-native-reanimated`, `@react-native-community/netinfo`, `react-native-safe-area-context`, `react-native-screens`, `react-native-gesture-handler`. Map: native SDK candidate (react-native-maps + Google provider, or Mapbox RN) — evaluation required per §11.5/§10. Audio: `expo-audio` vs `react-native-track-player` (background playback + media notification requirement likely favours track-player; decide by actual testing per master prompt §10). Nothing is installed yet — do not pin versions here.

## 14. Stage 1 verdict

The platform is genuinely ready to host a first-party Android client: shared Supabase auth, RLS-protected public reads, existing tables for every app module (news, forum, businesses, marketplace, people, radio, tourism, events, history, bookmarks, notifications), a proven grounded Map AI engine server-side, and an Expo 58 scaffold already in the workspace with the `epelawa` scheme reserved. The main engineering work is the mobile API/write layer, the design system, navigation, native radio playback, native map rendering, and push device registration — none require schema duplication; at most one new table (native push devices) plus well-scoped RLS.

**Recommended Stage 2 order:** foundation (router, tokens, Supabase client, auth) → news read-only → discover (businesses/marketplace/people/tourism) → village square (auth + writes) → radio player → Map AI → push → hardening/release.
