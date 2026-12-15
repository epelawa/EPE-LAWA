# EPE LAWA — Consolidated Master Plan

**Single source of truth** for scope, architecture, database conventions, security, design system, integrations, roadmap and verification gates. Every status line names its evidence (a merged PR, a commit, a migration ledger row or a test file). "Built" means the code is in the repository and tested; it does not mean it is deployed or used, unless that is stated with evidence.

The previous edition (last updated 2026-12-01, with the full phase-by-phase changelog) is kept unchanged at [`docs/archive/00-master-plan-2026-12-01.md`](archive/00-master-plan-2026-12-01.md). Older snapshots are in `docs/archive/` and git history.

**Last updated:** 2026-11-26 (Lagos) · branch `arena/a9088c8d-epe-lawa` (PR #407, open) · owner: Epe Lawa (hello@epelawa.com) · operator named in the legal pages: Toyin Kawojue Communications.

---

## 1. Product and scope

EPE LAWA ("The voice of Epe Division") is a community platform for Epe Division, Lagos State: news, heritage, chats and groups, radio, tourism, maps and local business. It has three surfaces:

| Surface | Where | State (evidence) |
| --- | --- | --- |
| Website | `frontend/apps/main`, `https://epelawa.com` on Vercel | Live. Public pages, member dashboard, `/admin` same-origin staff layer. |
| Staff app | `frontend/apps/admin` (re-exported under `/admin` on the website) | Live with the website. |
| Android app | `frontend/apps/mobile`, package `com.epelawa.mobile` | Built and installable. Last production build: commit `103e211`, version 1.0.0, build 12. **Not publicly listed on Google Play** (see §9). |

### Areas (website and app)

1. **News** — editorial workflow (draft → review → publish → unpublish), revisions, tags, bylines, comments with votes, breaking news, AI-written stories from listed outlets that say so (§6, AI).
2. **Itan Ilu Mi** — town and history stories. **Only staff publish**; members read, listen and share (PR #403).
3. **Square** — chats and groups, replacing the old forum (forum removed, PR #404 / migrations `20270115090000`–`092000`). The **General Group** is admin-owned and every member joins it automatically; members can mute it but not leave. Private chats and groups are encrypted per device with Signal, **and** each chat also has a server-held history key (migration `20270129091000`) so history can be restored on a new phone — so they are **not** end-to-end encrypted and EPE LAWA can access that history (§4). Calls are phase 2 (not built). The website's `/forum` explains that the Square is in the app.
4. **Map** — app: Map AI (ask how to get anywhere: routes, fares, places; journeys with turn-by-turn speech). Website: live map with pins, routes and the same Map AI (commit `8cc4496`). Routing uses public OSRM servers (§6).
5. **Discover / Business directory** — listings with photos, opening hours, claims, reviews, contact tracking; paid listing plans (§1, Listings); sponsored carousel and Featured. The website directory matches the app's Discover tab (commit `0786086`).
6. **Tourism** — historical sites and destinations with review.
7. **Radio** — live player, schedule with `.ics`, archive, song requests. The live stream depends on the Guts FM rights decision (O12) and an official stream URL.
8. **Who is Who** — community profiles; verification badges need recorded human review.

Cross-cutting: sign-up with email verification and a legal-acceptance checkbox (version and time recorded), separate staff sessions with capability checks for admin mode (no password step-up since 2026-12-15), notifications inbox and push (§6), support tickets, 14 admin-editable legal pages, events calendar, site poll, newsletter/digest composer, moderation appeals, audit trail, maintenance mode.

### Listings and payments (owner decisions)

- Business owners buy **pay-per-duration listing plans** (with add-ons and promo codes). Payment is **manual**: bank transfer, cash or POS, recorded by staff with proof; the bank details and the admin WhatsApp number come from Admin Settings. There is **no card checkout** (no Paystack/Flutterwave) — never claim one. Price changes apply to new orders only; the server's Lagos time is the source of truth (migration `20270114090000`).
- Owners' edits to a live listing go live straight away and are audited; edits to a declined listing go back to review (migration `20270116090000`, test in `backend/tests/schema.test.mjs`).
- A live listing order puts the business in the sponsored carousel (slot 500, source `listing`) and Featured until it ends. Staff-chosen carousel slots are numbered 0, 1, 2… with no gaps (migration `20270117090000`, applied live; `backend/tests/ad-slot-positions.test.mjs`).

### Out of scope / not built

Calls in the Square (phase 2); iOS release (phase F, last); event ticketing, scholarship/job board, e-learning; full Yorùbá translation of page bodies; offline maps; card payments.

---

## 2. Architecture and toolchain

- pnpm 10.34.9, Node ≥22 <25. Typecheck per app: `cd frontend/apps/<main|admin|mobile> && ../../../node_modules/.bin/tsc --noEmit -p .`.
- **Website** `frontend/apps/main` (Next.js, webpack build). `/admin/*` re-exports pages from the staff app.
- **Staff app** `frontend/apps/admin` — canonical place for new staff pages; `adminHref()` resolves base paths.
- **Android app** `frontend/apps/mobile` — Expo ~58.1, expo-router ~58.0, React Native 0.88, Reanimated 4.7. Seven sections: Home, News, Square, Itan Ilu Mi, Discover, Radio (in a floating bar that adapts to screen size and text size, with a More sheet and a Customize screen) and Me (round button outside the bar). Admin mode lives in the same app (`app/admin/*`, 39 screens).
- **Shared UI** `frontend/packages/ui`.
- **Migrations** `backend/supabase/migrations` — forward-only, never rewritten. Latest: `20270120090000_business_open_chat.sql`.
- **Tests** `frontend/tests` (node `--test` via tsx), `frontend/vitest`, `backend/tests` (PGlite with the full migration chain), Playwright browser smoke in CI only.
- Route manifest `frontend/apps/main/public/manus-routes.json` — update it whenever website routes change.

### App builds and versions

- Builds run on **Expo's servers**, started by hand from GitHub Actions (never automatic): `android-production.yml` (signed AAB for Google Play + APK to install), `android-preview.yml` (preview APK), `android-release.yml` (on a `mobile-vX.Y.Z` tag or by hand). Expo project id `fb4d4a49-d87f-433a-96bf-bd7c4620c66b`. Signing keys stay in EAS credentials.
- **Versions are automatic (semantic versioning, MAJOR.MINOR.PATCH)** — `frontend/apps/mobile/scripts/release-version.mjs`, commit `3d65270`: each production build takes the newest `mobile-vX.Y.Z` tag and raises the chosen part (patch by default; minor for new features; major for big changes), writes it into that run's `app.json`, and tags the commit when the build is accepted. `app.json` stays at the base version (1.0.0) and is not edited by hand. The build number (versionCode) is raised by EAS on every build (`appVersionSource: remote`, `autoIncrement`). The next production build will be **1.0.1** (the newest tag is `mobile-v1.0.0`).
- No over-the-air updates (`expo-updates` is not installed): every app change needs a new build.

---

## 3. Database conventions

- RLS on every table; `revoke all … from anon, authenticated`, then targeted grants. Security-definer functions use `set search_path = ''`.
- Capabilities via `public.has_capability('…')`; full admin via `public.staff_full_admin()`.
- Rate limiting: `form_rate_allowance(scope, limit)`; a new scope needs the `form_rate_buckets_scope_check` constraint widened.
- Admin Settings values live in `public.app_settings` (public rows readable by everyone) and change only through `staff_setting_set`, which validates each key: `listing.admin_whatsapp`, `listing.bank`, `listing.payment_note`, `app.update` (migrations `20270114090000`, `20270118090000`).
- Apply migrations to project `igqmybuiovaxqmrteebd` one statement at a time, then **insert and verify the ledger row** in `supabase_migrations.schema_migrations`. Never bulk-replay historical migrations; use new unique versions.
- Every migration through `20270120090000` is applied live and recorded (ledger checked 2026-11-26).

---

## 4. Security and permissions

- Authorization is enforced on the server and in RLS — hiding a button is not authorization. Staff actions re-check capabilities per action. Admin mode on the phone opens for every account that has admin access (Owner, a staff role or grants), whatever the sign-in method; the server checks that access on every call and there is no password step-up (owner, 2026-12-15). Builds that still ask for a step-up get an immediate token, so they never show the prompt.
- **System and admin alerts reach only the Owner, Super admin and Developer accounts** (`ops_alert_recipients`, migration `20270116090000`), never regular members, and never contain technical error text (`plain_alert_text`).
- **Chat encryption** (Square): Signal protocol via `@privacyresearch/libsignal-protocol-typescript` for per-device delivery in private chats and groups (pairwise fan-out), safety numbers with QR. **This is not end-to-end encryption as a whole**: migration `20270129091000` adds a server-held `chat_history_keys` row per encrypted conversation, and the phone uploads one copy of each message sealed with that key, so EPE LAWA holds both the key and the ciphertext and can restore (and therefore access) that history. User-facing wording must say so. The General Group and channels are labelled "encrypted in transit and at rest" (not end-to-end). **An independent encryption audit has not been done.** Do not describe these chats as end-to-end encrypted anywhere.
- **Audit trail** (`public.audit_events`) is append-only in the database itself (triggers, migration `20270119090000`): no update, delete or truncate, even by the database owner. The only exceptions are detaching a deleted account (`actor_id` becomes empty) and the 24-month retention. The Danger-zone wipe keeps it and records what it removed. Deleting a member first records a SHA-256 of the email (never the email), the account date and what was handed over or cleared.
- App privacy: app lock (mandatory for admins), chat lock, hidden in the app switcher, Android screenshot blocking.
- Legal: 14 pages under the NDPA 2023, operator Toyin Kawojue Communications; editable in Admin Settings with version history; the details still marked as placeholders must be completed by the owner (§8).
- Fixed light theme only.

---

## 5. Design system

- **Palette:** Midnight `#0A1023`, Navy `#17264A`, Royal Steel `#294B91`, Cobalt `#477FE0`, Ice Blue `#A7C5F5`, Cloud `#F1F4FA`, Silver `#A6B2C5`, Border `#293650`. `#FAF9F5` must never be added to the app's `tokens.ts`.
- **Type:** Plus Jakarta Sans (website, self-hosted); Playfair for the splash credit; body ≥16px; the app respects the phone's font size plus its own text-size setting.
- SVG/vector icons only, no emoji; 44px touch targets; visible focus; WCAG 2.2 AA target; reduced motion respected.
- App specifics: floating navy bar where only the active section shows its label; Itan Ilu Mi is a normal tab whose only difference is its book icon (no ring, border, halo, glow, pulse or accent); splash credit "TOYIN KAWOJUE COMMUNICATIONS" and footer "The voice of Epe Division".

---

## 6. Integrations and provider truth

| Concern | Status (evidence) |
| --- | --- |
| Hosting | Vercel, `https://epelawa.com`; preview per PR. Deployment of a given commit must be confirmed in Vercel, not inferred from green checks. |
| Database / auth | Supabase `igqmybuiovaxqmrteebd` (eu-west-3). |
| Images | Cloudflare R2, server-side WebP optimisation (PR #249). |
| Email | One Resend sender `EPE LAWA <hello@epelawa.com>`; domain verification and Vercel variables are owner steps — not verified in this edition. |
| App push | Expo/FCM (`main/lib/expo-push-send.ts`, `fcm-send.ts`); channels for news, listings, support, admin and admin-urgent. Delivery depends on the phone. |
| Website push | Web push sender and service worker exist (`web-push-send.ts`); turning it on needs VAPID variables in Vercel — not verified in this edition. |
| Maps | App and website: OpenStreetMap-based tiles (light, street, satellite) with Leaflet 1.9.4 bundled on the website; routes from the public OSRM demo (driving) and routing.openstreetmap.de (walking). Only start and end points are sent; positions are not stored. Journey times are free-flow estimates (no traffic). |
| AI | OpenRouter free models only, chosen per job by administrators (migrations `20261129080000`, `20261130090000`). Jobs: news from listed outlets, enquiry and support replies that say the AI wrote them, business verification, ad rotation, comment moderation, admin-activity explanations, Map AI. Cached Map AI answers are shared per question type and deleted after 30 days. |
| Payments | Manual only (§1). No payment provider in the code or the environment. |
| Backups | Custom-format PostgreSQL archives to R2, restore guarded by a required-reviewer GitHub environment. The weekly restore test failed on 6 and 13 Dec 2026 (`must be owner of event trigger pgrst_drop_watch`: the old restore replayed Supabase's own objects as `postgres`, and so would the live restore). Fixed by `scripts/ops/restore_db.sh`, the one restore path for live and the test (see `docs/scale-and-recovery.md`). Verified 15 Dec 2026 in branch runs of the test against the newest backup on `supabase/postgres:17.11.0.011`: 230 tables, 13,023 rows, 0 mismatches. **No passing test is recorded from `main` yet** (§8). |
| Analytics | Admin analytics from real queries; "no data yet" is never shown as zero. Forum figures are shown as archived. |

---

## 7. Staff destinations

Website `/admin`: Newsroom, Itan Ilu Mi, business review and listings (orders, plans, add-ons, promo codes, revenue), Ads, Support tickets, Moderation (comments, Square), Corrections, Appeals, Events, Radio, Broadcast, Media, Members, Users, People, Roles, Settings (maintenance, app updates, system status), Site pages, Legal pages, Backups, AI processes / scheduler / chat, Logs, Analytics, Danger zone (owner only).

Phone admin mode mirrors these (`frontend/apps/mobile/app/admin/*`), including App updates (latest version, must-update minimum, "What's new").

---

## 8. Remaining work (current, in order)

Work list as agreed on 2026-11-26 (turn 106 numbering). Done items are listed with evidence; the rest are open.

**Done on PR #407 (merged as `460efdf`; browser smoke green on `c8fd1cd`):** 4 admin browser-smoke fixture (`5760fa6`, completed by `6ee4227`); 7 website live map (`8cc4496`); 8 website directory (`0786086`); 9 gapless ad line-up (`1455790`, migration applied live); 10 auto-approved edits check and 12 backend tests for `20270116090000` (`0940068`); 13 contact/About and More-sheet wording (`3104453`); 14 app update popup + one-time pointing tour (`b4e87d0`, migration `20270118090000` applied live); automatic versions (`3d65270`).

**Open:**

1. **11 — Device checks of the adaptive bar and notifications** on a real phone. Needs the next production build installed.
2. **D** — 15 truthful plan: done (`4fc3e14`). 16 durable audit evidence: done (migration `20270119090000`, applied live; tests in `backend/tests/schema.test.mjs`; evidence index `docs/evidence/README.md`). 17 archived forum media and counts: done (migration `20270119091000`, applied live: profiles no longer report archived forum counts, forum categories can no longer be followed; the forum never stored media).
3. **Done on the turn-115 PR ("all at once"):**
   - **Android Google sign-in:** native sheet only, never a browser. The token is requested for the Firebase project's web client (`751874381073-…`), where the fingerprints are registered; the installed build's SHA-1 shows under Account → long-press the version. Owner: add that client ID in Supabase (production.md §16).
   - **E — account flows:** sign-in messages point to the real recovery (6-digit codes; "joined with Google" hint); sign-up, verify, reset and Google profile creation checked end to end.
   - **G — small phones (320–380 dp):** buttons keep whole labels, dialogs stack long actions, chat voice/poll bubbles fit, the group invite scrolls above the keyboard; every screen scrolls.
   - **H — review and tests:** `frontend/tests/phase-efgh.test.mjs`, backend test for `20270121090000`; full suites green.
   - **F — iOS:** permission texts for every native feature, background audio + journey location, privacy manifest, Face ID, APNs through Expo push, **Sign in with Apple** (guideline 4.8), iPhone Google URL scheme when an iOS client is set, **store-policy switch** (migration `20270121090000`, applied live: listing prices and bank details hidden on iPhone until the owner turns them on in Admin Settings), manual `ios-release.yml` (EAS build, optional TestFlight).
4. **Not now:** calls in the Square.

**Owner tasks (cannot be done from the repository):**

- Start a **new production app build** (the phone build `103e211` predates the update popup and the tour; the 2026-12-15 admin-mode, sign-in field and Map AI keyboard fixes also need a new build).
- Public **Google Play listing**: until it exists, the website's app buttons honestly say the app is not on the Play Store, and Admin → App updates should stay empty (its "Update now" opens the Play Store listing).
- **Restore drill** for backups; **branch protection** on `main`; **final legal details**; an independent **E2EE audit**; **store accounts and listings**; the **payments store-policy decision** for iOS.
- **Sign-in setup:** Supabase → Google → Client IDs add `751874381073-pjh9847itoo5u8dsmkbmdf5aadms69c1.apps.googleusercontent.com`; Supabase → Apple → enable with Client ID `com.epelawa.mobile`; Firebase Android app: every signing SHA-1 (EAS keystore and Play App Signing).
- **iOS (when the Apple Developer account exists):** `eas credentials --platform ios` once, repository variable `ASC_APP_ID`, then Actions → iOS release build; answer the export-compliance question in App Store Connect.
- Radio: Guts FM stream rights (O12) and the official stream URL; Resend domain and VAPID variables in Vercel (if website email/push are wanted).

---

## 9. Known honest limitations

- **Store availability:** the Android app is installed from build files, not from a public Play Store listing. On real store availability: never report a waitlist success unless a verified persistent storage route saves the submission, and never link to a store listing that does not exist.
- The update popup compares version names; builds made before it (1.0.0, including `103e211`) do not have it and cannot be prompted.
- E2EE is unaudited (§4). Square calls are not built.
- Listing payments are recorded by staff; seeded plans are priced 0 until an admin sets prices.
- Map AI times have no traffic data; routing uses free public servers that can be slow or unavailable (the app falls back to a straight line and says so).
- Email digest sending and website push depend on owner-side provider setup (§6).
- Appeals cover bans only; content-hide actions are staff-internal.
- Deployment status of any branch is confirmed from Vercel evidence after merge, never inferred.

---

## 10. Verification gates (repo rules)

1. Type checks for main, admin and mobile; `next build --webpack` for main and admin; the node test suites (`frontend/tests`, `backend/tests`) and vitest — on the exact head before any merge or claim.
2. Browser smoke (Playwright) runs in CI; any new RPC the `/admin` layout calls must be added to the smoke stub.
3. No secret values in code, fixtures or commit messages; environment names are documented in `.env.example`.
4. Delivery: feature branch → PR → checks → merge. Never push implementation commits to `main`.
5. Live database changes: one statement at a time, ledger row inserted and verified, never re-applied.

---

## 11. Changelog (recent)

- **T149 (2026-12-15: email sign-in, no admin step-up, any admin recognised, map areas, map keyboard):** *Sign-in:* `auth.admin.updateUserById({ password_hash })` was silently ignored, so new email accounts kept the random password made at sign-up and "email or password is incorrect" followed. New migration `20270204090000_signup_password_apply.sql` (**not yet applied live**) adds `auth_signup_password_apply(user, hash)` (service role only), which sets the password only when it is a bcrypt hash equal to the one stored on that account's sign-up code used in the last hour; `markConfirmed` calls it. The migration also repairs never-signed-in email accounts from their used sign-up code. Password fields no longer let a caller switch off secure entry by accident. *Admin:* the 12-hour "Confirm it's you" step-up is removed everywhere (server `staff-step-up.ts`, the app's `step-up.ts` and `StepUpGate`); the `staff_step_up_sessions` table is kept but unused. Admin access is checked with retries (`checkAdminAccessForToken`). A check that could not finish returns 503 "try again" (queued phone changes are kept); an expired session returns 401 "sign in again"; only a real non-admin gets 403. *Map:* 19 more Epe Division places in the area picker (both `EPE_TOWNS` lists; Imokun was already there), and with an empty search the picker lists every area. The Map AI question box and its sheet now float just above the keyboard (`useKeyboardInset`, same as the chat composer). Evidence: `frontend/tests/login-admin-map-fixes.test.mjs`, the updated `release-blockers`, `owner-role-full-access`, `mobile-turn104` and `mobile-admin` tests, and a new `backend/tests/schema.test.mjs` test for `20270204090000`.
- **T143 (Map AI knowledge, rotation, steps, stores):** Map AI gets EPE LAWA's Epe Division reference guide (`frontend/apps/main/lib/epe-knowledge.ts`: Epe and Ibeju-Lekki wards, about 60 towns, areas, roads, junctions and landmarks, each tagged sourced [S] or verify [V], with look-alike cautions). The places named in a question go to the model with the map data; known places are answered directly (Itamarun, "Epe local government" = the Secretariat at Itamarun) and the "Board at …" park shows only with a journey. Cached answers older than the guide are not replayed. Phones turned sideways fill the full width again; only tablets (shortest side ≥ 600 dp) keep the centred column. Every sheet scrolls inside its height cap with its buttons pinned in a footer; long forms are steps (`StepSheet`: Add product in 3 steps, store checkout in 2). Stores: directory cards with photo, logo, starting price, quick WhatsApp/call, category filters and a "Lowest price" sort; store pages with a banner, facts (products, price range, categories), in-store search, sort, "In stock" filter and low-stock badges; owners get stock counts, sharing and a quick availability switch. Evidence: `frontend/tests/map-ai-t143.test.mjs`. No database changes.
- **T143 follow-up (Epe Division Map AI Knowledge Bank 1.0, 2026-12-10):** the owner's bank is kept unchanged in `frontend/apps/main/lib/data/epe-knowledge-bank.json` (142 settlements in four traditional districts, all MAPPED_SECONDARY, one coordinate; 42 answers; 11 sources; master prompt). `lib/epe-gazetteer.ts` retrieves only the settlements and answers a question needs (exact, alias, joined and near-miss spellings; look-alike cautions such as Ojota/Oregun/Ketu; everyday words like "take" need a place cue) and sends them as `EPE_GAZETTEER`; the 8 behaviour answers became system-prompt rules (traditional districts are not wards or LCDAs, plain-language confidence, spelling matches, Ibeju-Lekki separate, Iraye Oke ≠ Iraye, "nearest" only from data). Current LASIEC wards (Epe, Epe East, Epe West, Ibeju-Lekki) now sit beside the older 19/11 ward names; the Secretariat's street address is marked unverified. 108 settlements were added to the web and app area pickers. Saved answers carry `KNOWLEDGE_VERSION` (2); older ones are not replayed. Not done (needs a database and outside data): PostGIS gazetteer tables, admin review/import tools, GIS/GRID3 ingestion and facility datasets. Evidence: `frontend/tests/map-ai-knowledge-bank.test.mjs`. No database changes.
- **T145 (gazetteer, admin tools, GIS import, staff roles, self-locating Map AI, spelling):** Odomola is in the **Epe** traditional district (owner). Misspelt place names are recognised everywhere the Map AI looks (`lib/place-spelling.ts`: sound keys and 1–2 slips; under-5-letter names and everyday words never fuzzy-match; guesses are tagged for the model), including the reference guide, aliases and both area pickers. Database gazetteer (`20270131090000_map_gazetteer.sql`, seed `20270131091000`): `gazetteer_places` (PostGIS point + GiST index on Supabase, haversine fallback elsewhere), `gazetteer_import_batches` with source lineage, staff-only RLS, security-definer RPCs for save, review (publish, hide, confirm or clear a location, retire, merge), locate, import, stats and nearest-facility search, all audited; two new capabilities `map.places.manage` (every admin role, Community manager) and `map.places.import` (admin roles). The Map AI reads published places (cached 5 minutes, bundled bank as fallback), looks up a named place with no point on OpenStreetMap inside Epe Division and saves a convincing match unconfirmed for staff (`lib/ai/map-gazetteer.ts`), and answers "nearest hospital/police/school…" from the gazetteer with straight-line distances. Admin → Map places (website and app): filter and spelling-tolerant search, edit, review, merge, "find missing locations", CSV/GeoJSON upload, ArcGIS fetch from the bank's Digital Mapping Group 6 and GRID3 hosts (Epe box only, WGS84), CSV/GeoJSON export. The gazetteer is reference data, so "Delete all data" keeps it. Evidence: `frontend/tests/map-ai-t145.test.mjs`, `frontend/tests/map-places-admin.test.mjs`, gazetteer test in `backend/tests/schema.test.mjs`. Applied live 26 Nov 2026 in chunks with ledger rows (PostGIS 3.3.7 enabled; 142 places; grants verified).
- **T146 (website tidy-up, 25 improvements):** Homepage: the business directory shows each business's logo with category, area, Verified and Open now (`getHomeBusinesses(7)`; phones show four plus "List your business"); a new "Shop local" band (`getHomeStores(4)` via `stores_list`; a store with only a logo shows the whole logo on a cloud panel); a Map AI band whose questions open `/map?ask=…` and are asked automatically; a hero search that opens the site search dialog (`components/hero-search.tsx`; `/search` redirects to `/?open=search&q=`); Top stories fills the right column with radio and history cards when there are only one or two side stories; Explore tiles keep their gradients (client request, pinned) with new book and market-stall icons. Map: rebuilt like the app's Map AI (light map, white controls, From/To chips, dark side sheet on desktop and a dark bottom sheet with a handle on phones, "Find the nearest" category buttons, single-column suggestions, pill composer); all map literals pinned by `map-navigation.test.mjs` kept. Design: every left-edge accent stripe on cards removed (advertise, dashboard, legal glance, Who is Who, tourism, featured business, news, layout variations, toasts); heavy navy section rules removed from the homepage and news; the yellow Subscribe button and the yellow live badges/labels are now blue (`#477FE0` / ice blue `#A7C5F5`); the dotted page background is kept but quieter (pinned); one card style with a calm hover; tinted notices with a status icon (`ep-ui-alert--*`, `ui-notice`); solid empty states with a next step; news photo zoom on hover; brand-coloured text selection and smooth anchors (`data-scroll-behavior="smooth"`); a back-to-top button; the directory banner and news clock moved from teal to navy; the desktop Support pill is compact (label on hover/focus) and no longer covers page links. Copy: About, Tourism (page and metadata), Ìtàn Ilú Mi, Who is Who, homepage community/radio lines and the advertise card rewritten in plain local language; Yorùbá for the new strings in `lib/yo/part-9.ts`; the app's bundled About page regenerated (`legal:build`). Evidence: `frontend/tests/design-polish.test.mjs`, `map-navigation.test.mjs`, `sponsor-carousel.test.mjs`, `home-motion.test.mjs`, `tourism-photo-gallery.test.mjs`; both `next build --webpack` builds pass; `?ask=` verified in a production build in Chromium.
- **T147 (Explore after the hero; page-by-page bug fixes and upgrades):** Homepage: "Explore EPE LAWA" now sits directly after the hero; the other sections keep their order. Business directory (list, profile, submit): duplicate-id and chip-key bugs fixed; stats panel, category icons with counts, a no-JS "Open now" filter, numbered pages, empty state with suggestions; profile groups phones, de-duplicates WhatsApp, highlights today's hours, adds share, Open now and an "Ask Map AI for the way" card; report links prefill `/support?topic=business&subject=…`; the submit form names each step and adds hints, counters and a "What happens next" aside. News: relative times, search count, topic chips, reading progress bar on articles, related "All news" link. Events: day groups, category chips, date tiles, .ics download, directions, share/copy link, "Read more". Stores: search with clear and submit, "how ordering works" strip, count, card categories and CTA, failure "Try again", a "Sell from your business listing" callout; store pages add a breadcrumb, a stats line (count, price range, in stock), share, directions, category chips and "Only N left". Village Square (`/forum`) and the shared `GetTheApp` block rewritten with feature cards and website links; prose no longer restyles buttons. Tourism: uniform photo captions, quick searches, clear search, result count, "Listed" dates, Ask Map AI per destination, empty-state actions, pagination fixed (an A–Z list no longer says "Newer/Older"), a "What makes a good suggestion" aside, field hints, and the form reopens after a failed submission. Who is Who: community keys show readable names (bug), community chips, removable filter chips, "Now" on current roles, at most two roles per card, a "Suggest a person" callout. Ìtàn Ilú Mi: category chips, clear search, Lagos-time dates, long accounts fold behind "Read the full account", light photo frame, source counts, a three-step "how a contribution is published" strip. Support: topic cards that preselect the form, a Quick answers panel, and an "About: …" line for prefilled subjects; sign-in links to account help. Map: the composer placeholder no longer wraps onto a clipped second line (the rest of the map stays as the T146 owner brief set it). Shared: softer empty-state frame. Evidence: `directory-pagination.test.mjs` (now "More destinations"), `design-polish.test.mjs`, the business smoke spec; node 1058 pass, vitest 391 pass, both `next build --webpack` builds pass.
- **T148 (Owner role is complete; several Owners; no password step-up for Google; business ownership transfer):** Migration `20270201090000_owner_role_full_access.sql` (applied live with a ledger row). New internal helper `is_owner_account(uuid)`: an active, email-confirmed staff account that is one of the two founding emails or holds the role named "Owner" (any number of accounts). `has_capability` gives Owners every capability (including `staff.roles.manage` and any added later); `staff_roles_authorized` is now the Owner check, so roles, staff users, grants, danger zone, settings, cron token, AI desk, broadcasts and the email queue open for every Owner; `staff_user_set_grants`, `staff_enquiry_authorized`, `ops_alert_recipients` and `staff_notify` no longer name an email; `staff_my_capabilities` is de-duplicated. The Owner role cannot be renamed away, deleted or duplicated (`owner_role_protected`, `owner_role_exists`). The one kept safeguard: the two founding accounts (`is_primary_administrator`, email-based) still cannot be demoted, deactivated or deleted, and `ops_self_heal` still re-activates them. Step-up: `staff_step_up_sessions.method` allows `google`; `issueStepUp` issues straight away for accounts with a linked Google identity or a session opened with Google (`amr` oauth/id_token); the app's `StepUpGate` retries silently whenever the confirmation is missing and never renders the password field for Google accounts. Businesses: `staff_business_owners(uuid[])` and `staff_business_transfer(business, email|@handle|account id, reason)` (business.review; audit `business.owner_transfer`; both accounts notified; the store follows the listing); admin Business submissions shows the linked account (staff/member badge) on live and queued listings with a "Give this listing to another account" form. Admin copy says "Owner" instead of "primary administrator". Evidence: `backend/tests/schema.test.mjs` (new 20270201090000 test), `frontend/tests/owner-role-full-access.test.mjs`.
- **T149 (Delete a store completely; store names never buried under the cover; Telegram-style chat selection):** Migration `20270202090000_store_delete.sql` (applied live with a ledger row). Internal `store_purge(business)` removes the store row, every product (products still referenced by an `order_items` line are soft-deleted instead, because that link is RESTRICT) and unpaid fee orders; paid fee orders stay as the payment record and the business listing is untouched, so a new empty store can be opened later. `store_delete(business)` (owner via `store_owned`; refused with `store_suspended` so a suspension can't be undone by deleting; audit `store.delete`, actor member) and `staff_store_delete(business, reason)` (`staff_can_stores()`, reason required, audit with the reason). App: a "Delete store" danger card at the end of Your store (confirm, explains what goes and what stays) and a reason-gated "Delete store" on each card in Admin → Stores. Store directory cards and the store page: only the logo overlaps the cover; the name (2–3 lines) and area sit fully below it, the product count is a pill beside the logo, the contact buttons wrap instead of hiding off-screen, and the duplicate Share button is gone (Share stays in the top bar). Square: long-press selects a chat (tick on the picture, tinted row), taps add or remove chats, and the header becomes Telegram's selection bar — ✕ and the count on the left, Mute/Unmute, Archive/Unarchive, Delete (leaves groups) and ⋮ on the right; ⋮ opens a top-right dropdown (`TopMenu`, icon + label rows) with Pin/Unpin, Mark as read/unread, Move to / remove from locked chats, View contact/info (one chat), Clear chat and Select all; muting asks for the length in the same dropdown; Android back ends the selection; bulk changes use `Promise.allSettled`. The Square's own ⋮ menu uses the same dropdown. Evidence: `backend/tests/schema.test.mjs` (storefront test extended), `frontend/tests/mobile-t149.test.mjs`.
- **Vercel compute optimisation (PR #431 perf commits) + follow-up review:** thumbnail resizer encodes at WebP effort 4 and every answer (including fallback redirects) is CDN-cacheable; the proxy skips four public GET endpoints (`api/media/thumb`, `api/live/now`, `api/live/home`, `news/<slug>/cover`); homepage ISR 60 s -> 300 s with on-demand refresh on staff changes; privacy-safe `perfLog` timing lines. Review fixes: the resizer refuses query shapes no caller sends (CDN cache-key amplification), tourism changes and owner edits of live listings refresh the homepage. Evidence: `docs/performance/` (incl. `PR431_REVIEW.md`), `frontend/tests/perf-*.test.mjs`.
- **Public pages refresh after app-side store and listing changes (migration `20270203090000_public_page_refresh.sql`):** row triggers on `stores`, `products`, `businesses` and `business_photos` insert one mark per transaction and area; the database posts a single-use code (pg_net, after commit, same pattern as the live sweep, no shared secret) to `POST /api/public/refresh`, which spends it via service-role-only `public_refresh_consume` and marks `/`, `/stores`, `/stores/[slug]` and the business directory pages stale. Closes the gap where Android store edits, staff actions in the app and the daily store job waited for the page timer (up to 5 min homepage, 15 min listings). Bounded: each area is sent at most once every 20 s (first change at once, later ones by the minute job, which keeps the same limit), so at most 3 calls a minute per area; a transaction touching both areas (e.g. staff deleting a business with a store) can send one call per area. Never waits on a lock (try-lock; senders only see committed marks, so a change still in flight is picked up by a later send). In Production the minute work rides on the existing `epe-live-auto-end` job (no new cron job); a database without that job gets a separate `epe-public-refresh` job (one more cron history row a minute). **Rollout order: deploy the website before applying the migration** — a call that reaches a missing endpoint is not retried, so those pages would wait for their timers. Daily capacity estimate: `docs/performance/DAILY_USAGE_ESTIMATE.md`. Tests: `frontend/tests/public-page-refresh.test.mjs`, schema test (send path with a pg_net stand-in).
- **Guide and Map AI (turn 114):** the app tour now has animated hand previews (swiping, News, Radio, business pages) with Back and Skip, one sentence per tip (tour v2, shown again once). Map AI finds the phone's position by itself (permission asked once; GPS, Wi-Fi and mobile signal, rounded to about 11 m; the privacy policy says so) and never asks where you are coming from when it has both your position and the destination you picked. If location is refused: choose an area or press and hold the map. Business pages gained Message (Square chat with the owner, migration `20270120090000`, applied live) and Directions (Map AI).
- **Item 17** (migration `20270119091000`): archived forum no longer feeds profile counts or follows.
- **Item 16** (migration `20270119090000`): append-only audit trail, Danger-zone wipe keeps it, member delete records its evidence first.
- **PR #407** (`460efdf`): see §8 "Done on PR #407"; also fixed the website map on small phones and the admin smoke fixture.
- **PR #406** (`932d939`): Map AI rebuilt (streamed answers, destinations, auto-pins, shared 30-day answer cache).
- **PR #405** (`69d4950`): rotating AI status text, "Confirm it's you" fix (426 `update_app`), Home header without glass pills.
- **PR #404** (`104b6d7`): forum removed and replaced by the Square chat hub; E2EE; legal pages; adaptive navigation and notifications; ops alerts for super admins only; listings into ads and Featured.
- **PR #403** (`d434f4a`): splash, listing photos, admin review gating, admin-only Itan Ilu Mi, pay-per-duration plans, support tickets, text size, light map, Map AI journeys.
- Earlier phases: [`docs/archive/00-master-plan-2026-12-01.md`](archive/00-master-plan-2026-12-01.md) §11.
