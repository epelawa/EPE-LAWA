# EPE LAWA: a guide for the owner

This guide explains, in everyday words, what you can do on the website admin
(epelawa.com/admin) and in the app's admin mode. Almost everything works in both places.

## Opening admin in the app

1. Sign in with your staff account.
2. Go to **Account** and tap **Switch to admin**.
3. To open the app straight into admin every time, turn on **Open in admin mode**.
   It is off unless you turn it on, so the app opens on the normal reader side.

Tap **Member app** at the top of any admin screen to go back.

## Staff and roles

Each staff member gets one role. A role decides which parts of admin they see.
They do not see anything else, on the website or in the app.

| Role | What they can do |
| --- | --- |
| **Super admin** | Everything except the owner-only tools below |
| **Editor** | Write, edit and publish news, and edit page text such as About |
| **News reviewer** | Check stories and fix mistakes readers report |
| **Support** | Answer help requests, decide appeals, and deal with reported posts and comments |
| **Business admin** | Approve businesses and reviews, and run the ads |
| **Community manager** | Events, the map, town history, tourism and Who is Who |
| **Radio manager** | Radio programmes and presenters |

**Only you (the owner)** can make someone staff, change their role, delete accounts,
send an alert to everyone, or use the danger zone.

- **Make someone staff:** Members, find the person, then **Make staff** and pick a role.
  They must have confirmed their email first.
- **Change a role:** Staff, then **Change role** (in the app), or Roles (on the website).
- **Make them a normal member again:** Staff, then **Make member again** (in the app),
  or Roles, then **Make member again** (on the website). Their account and posts stay.
- **Turn access off for a while:** Staff, then switch **Admin access** off.

## Deleting an account

Members, find the person, **Delete account**, then type their email to confirm.
Their posts and comments stay, but no longer show their name. Stories and records
they made for the site stay and move to your name. You cannot delete your own account or the other owner account
this way. To delete a staff member, first make them a normal member again.

## Danger zone (owner only)

Website: Admin → Danger zone. App: Admin → Danger zone.

| Button | What it deletes | What stays |
| --- | --- | --- |
| **Delete all files** | Every uploaded photo and file | Backups and all text |
| **Delete all backups** | Every saved copy of the database | The live website |
| **Delete all news** | Every story, with its comments, likes and views | Everything else |
| **Delete everything** | All content and activity: news, forum, comments, businesses, events, tickets, messages and logs | Every account, profile, staff role and setting |

Each button asks you to type a phrase, such as DELETE ALL NEWS, and then asks once
more. **None of these can be undone.** Make a backup first if you might want anything
back. If you have a lot of files, "Delete all files" may stop partway and ask you to
press it again.

## Using admin with no internet

In the app you can still make decisions while offline: hide or restore a reported post,
remove a comment, decide an appeal or a business, answer a help request, and so on. The
app keeps them on the phone and sends them by itself when you are back online. If
someone else already dealt with the same thing, the app tells you.

Going live, alerts to everyone, making staff, deleting accounts and the danger zone
always need an internet connection.

## Maintenance mode (website only)

Settings → Maintenance. When you turn it on, the website shows a "back soon" page to
visitors. You can write a short note, such as when you expect to be back. Everyone with
alerts turned on gets a notification about it.

The app keeps working during maintenance.

## Sign-in in the app

- **Google:** tap **Continue with Google**. If the phone cannot sign in with Google
  directly, the app opens a secure Google page instead and brings you back signed in.
- **Remember me:** leave **Remember me on this phone** ticked. The next time, the app
  signs you in by itself. Your password is kept only in the phone's secure storage.
  To stop this, tap **Use another account** on the sign-in screen, or Account →
  **Forget saved sign-in**. When you change your password, the saved one is updated.
  It is removed when you delete your account.

## Links open in the app

When someone with the app taps an epelawa.com link (a story, a forum thread, a
business, Live, Radio or the Map), it opens in the app. On an Android phone without the
app, the website shows a small **Open in app** bar with a **Continue** button. People can
close it, and it stays closed for a week.

## Data Saver

Account → Data usage. Data Saver uses much less mobile data: smaller pictures, no video
playing by itself, lower-quality radio and live video, no refreshing in the background,
and fewer repeated downloads. It turns itself on whenever the phone uses mobile data,
unless you switch that off. The screen shows how much data the app used each day and
month.

## App problems

Admin → App problems (website, or Admin mode in the app). When someone runs into an
error in the app or on the website, a short note is sent here by itself: what went
wrong, on which screen, which version, and how many times. No names or emails are
sent. Press **Mark as dealt with** once it is fixed, or **Clear the whole list**.
Notes older than two months are removed on their own.

## Backups

A full copy of the database is scheduled every Sunday at 2 a.m. (Lagos time).
With this weekly schedule, restoring a scheduled copy could lose up to a week of
changes. On-demand and pre-restore safety snapshots remain available. Copies older
than 30 days are removed automatically, but the newest 7 are always kept. You can also
make one at any time from Admin → Backups.

## Live time limit

Every show has a time limit (90 minutes unless you choose another). When it is
reached, the show ends by itself, even if the phone or laptop was left on or lost its
connection. The website checks every minute and switches the camera link off.

## Map AI with no internet

If you ask Map AI something with no connection, the question waits and is asked by
itself as soon as the phone is back online. Meanwhile, Map AI shows matching answers
it gave you before (saved on your phone), marked "may be out of date".

---

## For whoever sets up the website

- **Links opening in the app** need the Vercel setting `ANDROID_CERT_SHA256` on the main
  project: both SHA-256 fingerprints (the Play app signing key and the upload key),
  separated by a comma. Then redeploy. Check that
  `https://epelawa.com/.well-known/assetlinks.json` lists them.
- **Google sign-in directly on the phone** needs both SHA-1 fingerprints added to the
  Android app in Firebase, and a fresh `google-services.json` in the app build
  (the file is gitignored — it is never committed; place it next to
  `frontend/apps/mobile/app.config.js` locally or set the `GOOGLE_SERVICES_JSON`
  file env var for EAS). Android uses the native Google sheet; if it is not
  configured correctly, members can use email sign-in instead. Configure the
  Firebase file before the next Android production build: remote EAS production
  builds now stop if it is missing, rather than silently losing push support.
- **Changes to the app** (everything above that happens in the app) reach phones only
  after a new app build is installed.
