# Play Console submission guide — EPE LAWA Android

Practical, evidence-based guide for completing the Google Play Console submission.
Answers here are derived from the code in this repository. Where the code could not
confirm an answer, the row says **VERIFY** — do not guess in the Console.

Package: `com.epelawa.mobile` · version `1.0.0` · versionCode `12` · Expo SDK 58 · RN 0.88.2

---

## A. App details

| Field | Value / guidance |
| --- | --- |
| App name | EPE LAWA |
| Package | `com.epelawa.mobile` |
| Version name / code | `1.0.0` / `12` (`frontend/apps/mobile/app.json:5,12`) |
| Category | **News & Magazines** is the closest single fit (news, radio, community). **News & Magazines** declaration applicability is answered in §E. |
| Short description | News and community for Epe Division: stories, radio, the Village Square, map, businesses. |
| Target audience | 13+. The privacy policy states the service is not directed at under-13s and that 13–17s need guardian permission. Select **13–17 and 18+**. Do not select under-13 — it triggers Families policy and none of the Families requirements are implemented. |
| Ads | **No ads.** No ad SDK is present; `AD_ID` is blocked in `app.json`. |
| Content rating | Complete the questionnaire honestly. Expect: user-generated content shared with other users (yes), users can interact/chat (yes), location sharing (yes), no gambling, no sexual content intended, no violence beyond news reporting. News content may include graphic real-world events — declare it. |

---

## B. Data safety

Mapped from the code. Existing partial table: `production.md` (Data safety section).

| Category | Collected | Shared | Optional | Purpose | In transit | At rest | Deletion | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Name | Yes | No | No | Account, app functionality | TLS | Provider-encrypted | Account deletion | Display name |
| Email | Yes | No | No | Account, sign-in, notices | TLS | Provider-encrypted | Account deletion | |
| Phone number | Yes | No | Yes | Finding you by number | TLS | Stored as a hash only | Removable in Settings | Only a scrambled hash is sent |
| Address | Yes | No | Yes | Business listings | TLS | Provider-encrypted | Account deletion | Business address, published by choice |
| Precise location | Yes, ephemeral | No | Yes (permission) | Map, journeys | TLS | **Not stored** | n/a | Rounded to ~110 m for website Map AI; journey location stays on the phone |
| Approx. location | Yes, ephemeral | No | Yes | "Near me" | TLS | Not stored | n/a | |
| Contacts | **No** (list never uploaded) | No | Yes | Finding people | TLS | Only hashes, 3-day lookup counter | 3 days | Contact names/numbers never leave the phone |
| Messages (UGC) | Yes | No | No | Chat | TLS | Encrypted; **EPE LAWA holds the history key** | Account deletion | **Do not answer "visible only to the two members"** — that is false |
| Photos/videos | Yes | No | Yes | Profile, posts, listings, chat | TLS | Provider-encrypted | Account deletion | System photo picker |
| Voice/audio | Yes | No | Yes | Voice notes | TLS | Encrypted as messages | Account deletion | |
| Push token | Yes | No | Yes | Notifications | TLS | Provider-encrypted | Token deleted when alerts are off | |
| App activity / UGC | Yes | No | Yes | Posts, comments, listings, reports | TLS | Provider-encrypted | Account deletion | |
| Crash logs | **VERIFY** | No | — | Diagnostics | TLS | Provider-encrypted | 60 days per policy | The policy claims 60-day deletion; confirm the actual pipeline exists before answering "collected" |
| Purchase history | Yes | No | No | Orders | TLS | Provider-encrypted | **Retained** | Retained for legal/accounting; see §G |
| Advertising ID | **No** | — | — | — | — | — | — | Blocked in the manifest |

Website visit counting (`site_visits`: random browser key + UTC date, no IP, no account
link) is **not collected in the app** and should not be declared for the Android listing.
It is disclosed in the privacy policy for the website.

**STATE CLEARLY IN THE CONSOLE:** messages are encrypted and EPE LAWA holds a history key
so history can be restored. Answering "visible only to the two members" is a false
declaration and is itself a policy violation.

---

## C. Permissions

Full inventory and justification: `docs/mobile/ANDROID_PERMISSION_AUDIT.md`.

| Permission | Essential | Runtime | Play declaration | Notes |
| --- | --- | --- | --- | --- |
| `ACCESS_FINE_LOCATION` | No | Yes | Location | Journeys, Map AI |
| `ACCESS_COARSE_LOCATION` | No | Yes | Location | Distances, near me |
| `FOREGROUND_SERVICE` | No | No | Foreground service | Journey guidance |
| `FOREGROUND_SERVICE_LOCATION` | No | No | Foreground service | Required Android 14+ |
| `POST_NOTIFICATIONS` | No | Yes | None | Alert + journey notification |
| `CAMERA` | No | Yes | Camera | Photos, QR, staff live |
| `RECORD_AUDIO` | No | Yes | Microphone | Voice notes, spoken Map AI |
| `READ_CONTACTS` | No | Yes | **Contacts — review** | Optional contact matching |
| `INTERNET` | Yes | No | None | Network |

**`ACCESS_BACKGROUND_LOCATION` is not requested.** Do not declare background location.
The manifest is generated, so confirm with `expo prebuild` before submitting.

---

## D. Foreground services

One declaration: `LocationTaskService`, `foregroundServiceType="location"`, used only
during a user-started journey.

- Visible notification while active: "Journey in progress" / "Guiding you to {destination}.
  Open EPE LAWA to stop."
- Stops on arrival and immediately on Stop.
- Does not survive the user killing the app.

Play Console → App content → Foreground service permissions: declare the `location` type
and state that it runs only during a journey the user starts, with a visible notification
and a stop control. This is foreground-only — do not describe background access.

---

## E. Reviewer access

Google Play reviewers must be able to reach signed-in features. Do not commit real
credentials.

Play Console → App content → **App access** → "All functionality is available without
special access" is **false** here — chat, listings and posting need an account.

Provide, in the Console only:
- A dedicated reviewer account: `reviewer+<submission-id>@epelawa.com` (placeholder — create it, never commit the password).
- The password, entered directly into Play Console's masked fields.
- Instructions: sign in with email and password; if an email verification step blocks
  sign-in, state that the reviewer account is pre-verified and must not be asked to confirm
  by email — or confirm the mailbox is monitored during review.
- Notes on which features need which permission, so the reviewer can exercise journeys and
  chats without hunting.

Never put passwords, API keys or reviewer logins in the repository, PR, or a README. If a
reviewer account must exist in the database, create it as a normal member, not staff.

---

## F. Child safety

Public standards page: `https://epelawa.com/child-safety`

- **Status: PENDING DEPLOYMENT.** The page exists in this branch at
  `frontend/apps/main/app/child-safety/page.tsx` and is public (no auth). It is not live
  until this branch is merged and deployed. Verify the URL returns 200 before entering it
  in Play Console.
- Play Console → App content → **Child safety standards** requires this URL for apps with
  UGC/social features. Enter it only after confirming it resolves.

---

## G. Account deletion

- **In-app path:** Account → Security → Delete account. Requires the password, or a fresh
  Google sign-in, then typing `DELETE`.
- **Public URL:** `https://epelawa.com/delete-account` (exists in the repo).
- **What is deleted:** sign-in, email, password, display name, handle, profile photo, push
  registrations, saved stories/reading history.
- **What is anonymised:** Village Square posts and replies remain but lose name, handle and
  photo.
- **What is retained:** purchase records only as anonymised financial evidence for as long as
  tax/accounting law requires; names, contact and delivery details are removed. Security and
  moderation records are retained for a limited period.
- **Source implementation:** `member_delete_self` deletes ordinary accounts and anonymises
  purchase accounts; the mobile route calls it with the member's own JWT. The migration has
  passed the PGlite schema tests, but it is not deployed or production-verified yet. Apply and
  verify it before submission; do not claim live deletion until that rollout and a throwaway
  purchase-account test are complete.
- Staff accounts are closed by an administrator and cannot self-delete; this is correct and
  should be stated.

Reviewer verification: the reviewer can sign in with the reviewer account, delete it, and
confirm sign-out. Use a throwaway account, not the shared reviewer account.

---

## H. Submission checklist

**Store listing**
- [ ] App icon 512×512 PNG (32-bit, no alpha)
- [ ] Feature graphic 1024×500
- [ ] At least 2 phone screenshots (16:9 or 9:16); include Home, Village Square, Map, Radio
- [ ] Short description ≤ 80 chars; full description ≤ 4000
- [ ] **No end-to-end encryption claim anywhere in the listing** — it is not true for these chats

**App content**
- [ ] Privacy policy URL: `https://epelawa.com/privacy`
- [ ] Account deletion URL: `https://epelawa.com/delete-account`
- [ ] Child safety URL: `https://epelawa.com/child-safety` (after deployment)
- [ ] Data safety form (§B) — do not claim "visible only to the two members"
- [ ] Content rating questionnaire completed
- [ ] Target audience 13+
- [ ] Ads: No
- [ ] App access: reviewer credentials supplied in Console (§E)
- [ ] Foreground service declaration (§D)
- [ ] Location declaration — foreground only, no background
- [ ] Contacts declaration, if `READ_CONTACTS` remains
- [ ] News & Magazines: see below

**News & Magazines applicability**
The app carries news reporting. The declaration applies where an app presents itself as a
news source. If the listing is categorised as News & Magazines, confirm that articles show
a publisher, a publication date and a way to contact the publisher. If that cannot be
evidenced for every article, categorise the app under a different category (for example
Social) rather than making a declaration the product does not support. This needs an owner
decision.

**Release**
- [ ] AAB built (`eas build -p android --profile production`), versionCode incremented
- [ ] 64-bit capable (Expo SDK 58 default: yes — confirm in the AAB)
- [ ] Signed with the upload key; keys never committed
- [ ] Release notes written
- [ ] Internal testing track run first; then closed testing; then production

---

## Blocking before any submission

1. Deploy and verify `member_delete_self`, including a throwaway purchase-account deletion test (P1 rollout gate).
2. `site_pages` legal override cleared or updated, or the corrected legal text will not be
   visible to users or reviewers.
3. `/child-safety` deployed and verified.
4. Merged manifest verified via `expo prebuild`.
5. Physical-device journey test.
6. End-to-end encryption claim removed from the store listing and any remaining copy.
