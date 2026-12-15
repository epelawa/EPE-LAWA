# Scale and recovery

What keeps the site up as traffic grows, how we know backups work, and how to
load-test safely. Added in PR #400 (phase F).

## 1. Time limits on every database call

| Layer | Limit | Where |
| --- | --- | --- |
| Visitors (anon) | 3 s per statement | Supabase role setting |
| Signed-in members and the API (authenticated, authenticator) | 8 s per statement, 8 s lock wait | Supabase role settings |
| Website and admin server calls to Supabase | 10 s, then the call is cancelled | `frontend/apps/main/lib/timed-fetch.ts`, passed to every server client |
| Digests and scheduled routes | 25 s | same file, `DB_JOB_FETCH_TIMEOUT_MS` |
| Every-minute database jobs (radio, member alerts, live sweep, AI tick) | 20 s | `set statement_timeout` in front of each `cron.job` command |
| Nightly database jobs and the hourly usage check | 120 s / 30 s | same |

A statement the database cancels comes back as a normal error, and the page
shows its usual "could not load" state instead of hanging until Vercel kills
the function. (A `SET` on a function would not limit the statement that calls
it, which is why the cron limits sit in the job command.)

## 2. Restore test (weekly)

`.github/workflows/db-restore-drill.yml` runs every Sunday at 03:30 Lagos time,
or from **Admin → Backups → Run restore test** (website and app). It:

1. picks the newest complete backup in R2 (dump + checksum) and verifies the checksum;
2. starts a throwaway database from `supabase/postgres:17.11.0.011`, the same build as live;
3. shapes Supabase's own `auth`, `storage` and `realtime` tables like the backup's
   (`scripts/ops/restore_test_bootstrap.sh`, as the container's superuser). On a
   real project Supabase's services do this themselves;
4. restores the archive as `postgres` with `scripts/ops/restore_db.sh`, the same
   script `db-restore.yml` runs on live. Scheduled jobs come back paused here;
5. counts the rows of every table in the archive itself and checks every table the
   restore brings back has the same count (`scripts/ops/restore_drill.py`);
6. records the result with `ops_record_restore_drill()` (runs from `main` only). The
   Backups desk shows the last eight tests, and a failure notifies every full admin.

Nothing is ever restored into live; the only write there is the result row.

### What a restore replays (`scripts/ops/restore_db.sh`)

A backup is a full `pg_dump`, so it also holds objects Supabase owns: its event
triggers (`pgrst_drop_watch`, …), the `auth`/`storage`/`realtime`/`cron` internals
and the extensions. The `postgres` role may not drop those, which is why replaying
the whole archive with `--clean` failed on 6 and 13 Dec 2026. The script, through
`scripts/ops/restore_plan.py`, replays in **one transaction** (`ON_ERROR_STOP`; a
failure changes nothing):

| Part | How |
|---|---|
| App schemas (`public`, `archive`, `supabase_migrations`, any other schema `postgres` owns except `extensions`) | dropped and recreated in full, rows included |
| Extensions | created if missing, never dropped |
| Accounts and file records (`auth.*`, `storage.*` tables `postgres` may write) | emptied and refilled with the backup's rows, parents first |
| The app's trigger and policies on Supabase tables (`auth_user_autoprofile`, chat policies on `storage.objects` / `realtime.messages`) | recreated with the app |
| Scheduled jobs | recreated with `cron.schedule_in_database` (only pg_cron may write `cron.job`) |
| Supabase's event triggers, functions, service bookkeeping (`auth.schema_migrations`, `storage.migrations`, `realtime`, `net`, `vault`, cron history) | left alone; the test lists any of these that held rows |

A failed restore prints error lines only, never `DETAIL`/`CONTEXT` (they can quote
row data and the run logs are public).

Restoring an older backup over a database that has since gained objects which
depend on app tables (a later migration) stops at the first such object and rolls
back; re-apply that migration after restoring, or remove the object first.

When the live database is upgraded, update `DRILL_IMAGE` in the workflow to the
new version (Supabase dashboard → Settings → Infrastructure).

All three database workflows install the PostgreSQL 17 client from the
PostgreSQL apt repository. The runner's default client is older, and an older
`pg_dump` refuses to dump a newer server.

## 3. Usage alerts (hourly)

`ops_usage_check()` runs at minute 7 of every hour. When a number reaches its
warning or critical level, it records an alert and sends an in-app notification
to every full admin who has a member profile (owner emails and anyone with
`admin.access`). It sends once a day per level, and a warning that turns
critical alerts again. Everything is also listed on **Admin → Backups → Health
& restore tests**.

| Metric | Warning | Critical |
| --- | --- | --- |
| Database size (MB) | 350 | 450 |
| Database connections in use (%) | 70 | 90 |
| Phone alerts waiting over 15 minutes | 25 | 200 |
| Sign-in emails waiting over a day | 5 | 50 |
| App errors in the last day | 200 | 1000 |
| Scheduled job failures in the last day | 3 | 20 |
| Days since a backup was proven to restore | 8 | 15 |

The database limits assume Supabase's free plan (500 MB). On a paid plan:

```sql
update public.ops_usage_limits set warn = 6000, critical = 7500 where metric = 'database_mb';
```

The database cannot see hosting bills, so also set these once:

- **Vercel** → Settings → Billing → Spend Management: a monthly cap and an email at 50%, 75% and 100%.
- **Supabase** → Organization → Billing: keep the spend cap on, and turn on the usage emails.
- **Cloudflare** → R2: a billing notification. Storage beyond 10 GB and the operation counts are what cost money; downloads are free.

## 4. Homepage photos on R2

The homepage carousel is 54 photos × 2 formats × 2–3 sizes, about 17 MB in
`frontend/apps/main/public/hero` and `home-hero`. Every photo the website serves
counts towards Vercel's data transfer; from R2 the same downloads cost nothing.

1. Add the GitHub Actions secret `R2_BUCKET_PUBLIC` (the public bucket's name,
   as in Vercel). Optionally add the repository variable `R2_PUBLIC_BASE_URL`
   (the same value as `NEXT_PUBLIC_R2_PUBLIC_BASE_URL`) so the workflow also
   checks the public addresses.
2. **Site images to R2** (`.github/workflows/site-images-to-r2.yml`) runs when this
   reaches `main` (and whenever the photos change). It uploads both folders under
   `site/` and checks all 218 files are there with the same size.
3. When it is green, set `NEXT_PUBLIC_SITE_IMAGES_FROM_R2=1` in Vercel and
   redeploy. `lib/site-images.ts` then points every carousel photo at
   `<R2 base>/site/...`, and the page preconnects to that address so the first
   photo is not slowed by a new connection.
4. Check on a phone that the homepage photos really load from the R2 address
   (open one photo in a new tab: it must not be on epelawa.com). If
   `NEXT_PUBLIC_R2_PUBLIC_BASE_URL` is missing the site silently keeps using the
   local photos, and deleting them would break the homepage.
5. Only then delete the two folders, in a follow-up change that also updates
   the **Site images to R2** workflow (its upload and size check read the local
   folders) and the tests that check the files exist locally.

Until step 3 nothing changes: the photos keep coming from the website.

## 5. Load-test plan

**Goal.** Find the traffic at which public pages slow down or fail, and which
part gives out first (Vercel functions, Supabase connections, or the database
CPU), before a news spike finds it for us.

**Where.** A Vercel preview deployment (push with `[preview]` in the commit
message). Previews use the **live database**, so:

- run only the read-only script below;
- run between 01:00 and 05:00 Lagos time;
- tell the newsroom first;
- watch Admin → Backups → Health and **reload it every minute** (the page shows
  one snapshot and does not refresh by itself), or watch Supabase → Reports →
  Database live; stop if connections pass 70%.

Never load-test sign-in, comments, forms, uploads or push: they send real email,
hit real rate limits and write real rows.

**Script.** `scripts/load/k6-public.js` ([k6](https://k6.io/docs/get-started/installation/)).
Each virtual user acts like a reader: the homepage, a story, then the business
directory or events, plus search, the health check and (optionally) the app's
direct news-list read, with think time in between.

```sh
k6 run -e BASE_URL=https://<preview>.vercel.app -e PROFILE=smoke scripts/load/k6-public.js
k6 run -e BASE_URL=https://<preview>.vercel.app -e PROFILE=average \
       -e SUPABASE_URL=https://igqmybuiovaxqmrteebd.supabase.co -e SUPABASE_ANON_KEY=<public anon key> \
       scripts/load/k6-public.js
```

| Step | Users | Length | Pass when |
| --- | --- | --- | --- |
| smoke | 2 | 1 min | no errors (checks the script and the deployment) |
| average | 50 | 15 min | errors < 1%, pages p95 < 1.5 s, API p95 < 0.8 s, database reads p95 < 0.6 s |
| peak | 200 | 12 min | same thresholds |
| spike | 0 → 400 in 30 s | 3.5 min | errors < 1% once the ramp ends; recovers within 1 min |

Run the steps in order and stop at the first failure. For each run, write down:

- the k6 summary (p50 and p95 per tag, error rate, requests per second);
- Supabase → Reports: CPU, connections and the slowest queries;
- Vercel → Observability: function duration, errors, and cold starts.

Then fix the first thing that gave out, and run that step again.

**What to expect.** Pages that Next.js serves from its cache mostly test Vercel's
edge. Which pages those are is worth confirming from the response headers
(`x-vercel-cache`) in the smoke run. The database sees the uncached work: search, the app's
direct reads, and pages after they revalidate. With 60 database connections,
the pooler is the first limit to watch.

**Results log**

| Date | Profile | Deployment | p95 page | p95 API | Errors | First limit hit | Fix |
| --- | --- | --- | --- | --- | --- | --- | --- |
| | | | | | | | |

## 6. Self-check (every 30 minutes + nightly)

The database checks and repairs itself. `public.ops_self_heal(source)`
(service role only) runs from pg_cron job `epe-ops-self-heal` at :23 and :53
every hour, and again from the `self-heal` job in `db-backup.yml` after the
nightly backup (an independent path if pg_cron itself stops).

**Fixes automatically**

- Read grants listed in `ops_expected_grants` (staff desks, comment votes,
  polls…) that went missing, e.g. after a table was recreated.
- Owner accounts (`info.epelawa`, `admin.epelawa`) that are no longer active staff.
- Missing member profiles for staff and for every confirmed member (comments,
  comment votes and reports need one). The AI actor account is skipped.
- Storage jobs and AI runs with no progress for 2 hours; scheduled pushes
  claimed by a sender that died 30 minutes ago.
- Switched-off `epe-*` cron jobs; capabilities that functions or policies check
  but that do not exist yet.

**Reports (needs a person)**: read policies whose role has no grant at all,
listed tables that no longer exist, missing or failing (3+ in a day) cron jobs,
member pushes or auth emails stuck for a day, profiles that could not be made.
Admins get one notification a day while problems remain.

**Where to look**: Backups & health on the website and in the app shows the
last run. The workflow page lists fixes and problems; the job is red while
problems remain (exit 1) and when it could not run (exit 2).

**Needs**: repository secret `DATABASE_URL` (the same one the backup uses).

**Run by hand**: `select public.ops_self_heal('manual');` in the SQL editor, or
`DATABASE_URL=… python3 scripts/ops/self_heal.py`. To render a saved result:
`python3 scripts/ops/self_heal.py --report result.json`.
