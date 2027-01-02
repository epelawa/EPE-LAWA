# App Store listing pack — EPE LAWA (iOS)

> **Current correction (2027-01-02):** Do not use the historical E2EE wording below. Chat messages are encrypted, but history keys are server-held, so EPE LAWA can access or restore chat history; these chats are not end-to-end encrypted. See `docs/mobile/GOOGLE_PLAY_READINESS_AUDIT.md`.

Everything App Store Connect asks for during submission, prepared and truthful (matches audited, test-pinned features only — no approval guarantees, no superlatives). Screenshots must come from the real app on devices (see §Screenshots below); every other field can be pasted as-is.

**App information**
- Name: `EPE LAWA` (30-char limit: 8 used)
- Subtitle (30 max): `News, map, chats, radio` (24)
- Bundle ID: `com.epelawa.mobile` · SKU: `epelawa-mobile`
- Primary language: English (Nigeria also fine)
- Category: News (primary) · Magazines & Newspapers or Social Networking (secondary)
- Content rights: does not contain third-party content
- Age rating questionnaire: real answers — 17+ only if the UGC chat controls question forces it; answer honestly (unrestricted web access: **none** — WebViews are origin-locked; gambling: none; UGC with blocking/reporting: yes, which the questionnaire expects)

**Promotional text** (170 max, editable without review)
> Your town, live in your pocket. Read Epe Division's news with no data, ask the map for any place, chat with encrypted messages and server-held history keys, and catch the Thursday 1:30 pm radio show live.

**Description** (4000 max)
> EPE LAWA is Epe Division in your pocket: local news you can read with no data, a map that answers when you ask, chats that work like home, and the radio, live.
>
> NEWS, EVEN WITH NO DATA — Stories from Epe, Ibeju-Lekki and Eredo stay on your phone after you read them. Open the News page with your data off and everything is there straight away; anything new arrives when you are back online.
>
> A MAP THAT ANSWERS — Ask for any place in plain English ("How do I get to Epe General Hospital?") and the map shows your position as an arrow, the route and a Start button. Answers you asked for before work offline too.
>
> CHATS LIKE HOME — Private chats and groups use encrypted messages with server-held history keys; EPE LAWA can access or restore chat history. Read receipts you control, up to 300 of the latest messages saved offline, hold-a-message menu, blocked words, report and block on every profile.
>
> THE RADIO, LIVE — Epe Lawa Radio with an Up next guide, and a Thursday 1:30 pm alert so you never miss Epelawa on Radio Lagos.
>
> FOR THE COMMUNITY — Businesses and stores, events, itan (history) stories, emergency numbers, branded screenshots, and dark mode.
>
> Privacy: https://epelawa.com/privacy · Terms: https://epelawa.com/terms
> Delete your account any time in the app (Me → Account → Security) or at https://epelawa.com/delete-account

**Keywords** (100 max, comma-separated)
`epe,lawa,news,nigeria,lagos,community,radio,chat,map,local,directory,events,itan,market`

**Privacy ("App Privacy" answers)** — mirror the Play Data safety mapping (production.md §9.7): email/name/photo (account), precise location (app function, while using), contacts (hashed), user content (encrypted in transit; chat history keys are server-held), identifiers (push token); **no tracking, no advertising, no third-party data sharing**. Data deletion questions: in-app deletion + `https://epelawa.com/delete-account`.

**Export compliance** — the app uses standard HTTPS plus open-source encryption (libsignal) for chat, with server-held history keys; it is not end-to-end encrypted. Answer the App Store Connect encryption question truthfully at upload (the workflow warns if it is pre-declared; there is deliberately no blanket "false" claim in the plist). If France/US rules require it, file the annual self-classification report.

**Screenshots (must be real app UI, not mockups)**
- 6.7" iPhone (1290×2796): Home feed · News article · Map AI with Start card · Chat list with ticks · Radio player · Me
- 6.5" iPhone (1242×2688): same set from the same screens
- iPad Pro 12.9" (2048×2732): Home · News · Map (side-rail layout is test-pinned)
- Use the in-app branded screenshot maker for consistent framing; the app name must be visible.

**Review notes** — sign-up is open to the public (state "no special access required"); if a demo account is preferred, create one in the app and note the credentials in the review notes box. Mention: chats use encrypted messages with server-held history keys; Map AI needs location permission only while the map/journey is open.

**Before you press Submit (owner checklist, from production.md §21)**
1. Apple Developer membership (organisation) + ASC app `com.epelawa.mobile`
2. `eas credentials --platform ios` (cert, profile, APNs key, ASC API key)
3. Supabase → Apple provider enabled with client ID `com.epelawa.mobile`
4. Vercel `APPLE_TEAM_ID` (universal links) + repo variable `ASC_APP_ID`
5. Actions → **iOS release build** → run (tick *testflight* for the first TestFlight build)
6. Set the update link in Admin → App updates → `ios_url` once the app is live
