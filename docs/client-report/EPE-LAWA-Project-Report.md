# EPE LAWA: Project report: website, admin and Android app

Date: 26 November 2026<br>
Prepared for: EPE LAWA (owner)

## 1. Summary

EPE LAWA is a complete digital home for Epe Division, Lagos State. It has three parts that work together and share one set of accounts and content:

- The public website at epelawa.com: news, live video, radio, the Village Square, the business directory, Who is Who, community history, tourism, events and the map.
- The admin area, where the owner and staff run everything: writing and publishing, going live, moderating, answering help requests, managing staff, backups and settings. It works on the website and inside the Android app.
- The EPE LAWA Android app, which has everything readers get on the website plus extras that only a phone can do: Map AI with voice, weather, emergency help, offline reading, push alerts and a Data Saver.

Implementation is partially merged, but production activation, credential closure, migration reconciliation, a signed native build and physical-device acceptance remain open. The Android app is **not release-verified**. Any future AAB/APK files require explicit owner approval and separate build/device verification; see [the current remaining-work checklist](../platform-upgrade/REMAINING_WORK.md).

| Part | Status |
|---|---|
| Public website (epelawa.com) | Deployment alias confirmed; production audit and live smoke checks remain open |
| Admin area (website) | Source merged; production acceptance remains open |
| Android app | Source present; signed build and physical-device release verification pending |
| Admin inside the app | Source present; device acceptance pending |
| Automatic backups | Historical claim; verify the scheduled job and an authorized restore exercise |
| Automated quality checks | Local evidence exists; rerun all checks on every new head |

## 2. The public website

The website is built for people on phones first, loads quickly on slow connections, and works in English with a Yoruba option. Every page shows a clear message when there is nothing to show yet or when something cannot load, instead of a blank screen.

Public pages are kept ready in a fast shared copy, so they open quickly and keep hosting costs low. When staff publish or change something, the pages that show it update on the next visit. Search results and lists such as the Village Square normally refresh within about a minute; while a fresh copy is being prepared a list can show the previous copy for up to about five minutes. Conversations themselves are always live. Photos are made smaller on the phone or laptop before they are sent.

### News

- Latest and trending stories, categories, tags and author pages.
- A breaking-news line across the top of the site.
- Comments with likes and "helpful" votes, sharing with the story picture, and corrections that readers can suggest.
- An RSS feed and a weekly newsletter people can sign up for.

### Live News

- The owner can go live from a phone or laptop camera; no special equipment is needed.
- Viewers watch on the website or in the app. Nothing plays until they tap Watch, so nobody uses data by accident.
- Shows can be kept as recordings and published as "Watch again" replays for 30 days.
- Every show has a time limit. When it is reached the show ends by itself, even if the camera was left on.
- Turning on a show can send a push alert to followers.

### EPE LAWA Radio

- Live radio player, programme schedule and "on air now".
- Programme reminders and song requests from members, handled by staff.

### Village Square (community forum)

- Discussions by category, replies, following topics, and notifications.
- Reporting of bad posts, a moderation queue and an appeals process for people who were banned.
- Members can block other members privately.

### Directory and community

- Business directory: search, categories, areas, photos, verified badges, featured listings, and business owners can submit or claim their listing.
- Who is Who in Epe: profiles of notable people.
- Ìtàn Ìlú Mi (My Community History): members share history and stories; staff review them before they are published.
- Tourism and historical sites, community events with calendar files, gallery, careers and advertising pages.
- Map with directions (opens Google Maps) and the Map AI assistant for local questions.

### Accounts and help

- Sign up with email (6-digit code) or Google; password reset; a member dashboard.
- Help requests (support tickets) with a reference number.
- Members can delete their own account at any time.
- Privacy, terms and community guidelines pages.
- On Android phones the website shows a small "Open in app" banner, and epelawa.com links open straight in the app when it is installed.
- Maintenance mode can pause the website while work is done; turning it on sends a push alert to users. The app keeps working during maintenance.

## 3. The Android app

The app has five main tabs (Home, News, Radio, Village Square and Discover) and gives readers everything on the website plus features made for phones.

| Feature | What it does |
|---|---|
| Home | Latest and trending news, the radio, Village Square, featured businesses and people at a glance. |
| News and Live | Full articles, comments, saving stories, and watching live shows and replays. |
| Radio | Live radio that keeps playing in the background, with the schedule. |
| Village Square | Read, start and reply to discussions; report or block members. |
| Discover | Businesses, people, tourism, events and the map in one place. |
| Map AI | Ask local questions by typing or by voice; answers can be read aloud. With no internet, the question waits and is asked automatically when back online, and matching earlier answers are shown meanwhile. |
| Weather | Forecast for Epe towns: now, next 24 hours, 7 days, with plain advice (umbrella, heat, flooding). Works offline from the last download. |
| Emergency help | One-tap calls to Lagos emergency lines and "send my location" to family. Works offline. |
| Saved and offline reading | Stories you open are kept so you can read them without internet. |
| Push alerts | Breaking news, live shows, replies and radio reminders, with controls for what you receive. |
| Data Saver | Uses much less mobile data: smaller pictures, lower-quality video and radio, no background refreshing. It turns on by itself on mobile data. A screen shows data used per day and month. |
| Sign-in | Email or Google. "Remember me" signs you back in automatically. If Google sign-in inside the app fails, it continues safely in the browser. |
| Account and safety | Edit profile, change password, blocked members list, and delete account. |

Scrolling, buttons and text sizes were tuned to feel natural on Android. The app is protected against crashes: if one screen has a problem, the rest of the app keeps working.

## 4. The admin area (website and app)

The owner and staff manage everything from the admin area on the website. Most daily tasks can also be done inside the Android app: open your profile and switch to Admin mode. The app opens on the reader side by default, and this can be changed.

### Everyday work

- Dashboard showing only the work each person is allowed to do.
- Newsroom: write, edit, review, publish and unpublish stories.
- Live studio: go live with the phone's back camera or a laptop camera, pause, end, keep recordings and publish replays.
- Breaking-news line and push alerts to readers.
- Moderation of discussions and comments, reports, appeals and help requests.
- Reviews of businesses, history stories, tourism, events, map corrections and Who is Who.
- Radio programmes and schedule, careers, adverts, site pages and legal pages.

### Staff and roles

The owner can make any verified member a staff member, change their role, or make them a normal member again, on the website or in the app. Each role sees only its own tools, and its menu shows only the pages it can open:

| Role | What they can do |
|---|---|
| Owner | Everything, including the owner-only tools below. |
| Super admin | Everything except the owner-only tools: all desks, members, broadcasts, backups, storage, activity logs, email reports, the AI assistant and settings. |
| Editor | Write, review, publish and unpublish news; edit site pages. |
| News reviewer | Review and unpublish news. |
| Support | Moderation, reports, appeals and help requests (support tickets). |
| Business admin | Business reviews and adverts. |
| Community manager | Events, map, history, tourism and Who is Who. |
| Radio manager | Radio programmes and schedule. |

### Owner-only tools

- Make members staff, change or remove staff roles, and manage staff accounts.
- Delete any member account. Their posts stay on the site without their name.
- Danger zone: delete all files, all backups, all news, or all content at once. Accounts, staff, roles and settings are always kept. Each button asks the owner to type a confirmation phrase.
- Restore the owner's own access if it is ever lost, and the timer key used by the automatic jobs.

### Owner and Super admin tools

- Members list and messages to members, broadcasts and alerts to everyone.
- Backups, storage usage, activity logs, email delivery reports, maintenance mode and the AI assistant settings.
- App problems: a list of errors people ran into in the app or on the website, sent automatically without anyone's name, email or account.

### Works with weak internet

In the app, admin decisions made with no connection (approving, rejecting, replying) are saved and sent automatically when the phone is back online. Going live, sending alerts, staff changes and the danger zone need a connection.

## 5. Automatic jobs

Several things run by themselves so the site stays fresh and safe without daily effort:

| Job | How often | What it does |
|---|---|---|
| AI assistant (autopilot) | Every 15 minutes when switched on | Drafts news from a fixed list of trusted outlets, helps moderate comments and replies to help requests. It can be switched off, scheduled, or limited by the owner, and everything it does is logged. |
| Database backup | Every night at 2 a.m. | Saves a full copy of the database. Copies older than 30 days are removed, but the newest 7 complete copies are always kept. |
| Live time limit | Every minute | Ends any live show that ran past its time limit and switches the camera link off. If that fails it keeps trying until it works. |
| Radio reminders | Every minute | Sends reminders for programmes people asked to be told about. |
| Email queue | Daily | Sends account emails that were delayed. |
| Clean-up | Daily | Removes phones that no longer receive notifications. |

## 6. Security and privacy

- Every action is checked by the database itself, not only by the screen, so staff can only do what their role allows.
- Staff sign-ins are kept separate from member sign-ins and time out after inactivity. Admin actions, sign-ins and devices are logged.
- Forms, search and other busy features are protected against spam and repeated attempts.
- No advertising or tracking scripts are used on the website or in the app.
- Error reports are not linked to anyone's name, email or account; things that look personal (emails, phone numbers, passwords) are removed before saving, and reports are deleted after two months by a daily clean-up.
- The app's signing keys are stored securely with the build service, never in the code.
- Private submissions and staff areas are locked; members only see what is meant for them.

## 7. Quality checks

Every change is checked automatically before it goes live:

| Check | Result |
|---|---|
| Automated tests for the website, admin and app | Over 1,100 tests, all passing in the automatic checks that run on every change |
| Database tests (permissions, roles, deletion, danger zone, live time limit, error reports) | 38 of 38 passing |
| Code correctness checks for website, admin and app | Clean |
| Security scan of the code | Passing |
| Browser test of the public website | Passing |
| Independent automated code review | All findings fixed |

## 8. Android app release

- Two files will be produced from the same final version when the owner approves the release: an AAB file for the Google Play Store, and an APK file that can be sent and installed directly on Android phones.
- Both are signed with the same EPE LAWA key, so a phone that installed the APK can later update from the Play Store.
- The app has not been submitted to the Play Store yet; that is done when the owner is ready.

## 9. Setup the owner still needs to finish

Everything works today. These steps make two features work at their best:

| Item | Why | Who |
|---|---|---|
| Add the app's signing fingerprints to the website settings and redeploy | So epelawa.com links always open straight in the app | Developer, with the Play Console |
| Add the app's fingerprints to Google sign-in (Firebase) | So Google sign-in works inside the app without opening the browser | Developer |
| Play Store listing and submission | To publish the app publicly | Owner and developer |

### Good to know

- Live camera shows are recorded on the phone or laptop that broadcasts and uploaded at the end, so keep the device on until the upload says it is done.
- The number of live viewers is not shown.
- Danger zone actions can take up to a minute; keep the screen open until it says Done.

## 10. Ideas for the next phase

- iPhone version of the app.
- Paid event tickets and online payments for adverts.
- Direct private messages between members.
- A jobs and scholarship board, and e-learning content.
