-- Staff screens refused with "Your role does not allow this" / "could not load"
-- even for the owners. A live audit of every table the website, the admin site
-- and the app read with a signed-in session found tables whose row-level
-- policies were written but whose table grant was revoked and never given
-- back. Without the grant Postgres refuses before any policy is looked at
-- (42501 "permission denied for table"), so the policies were dead:
--
--   job_applications         staff policy (careers.manage), no grant      -> Careers desk
--   business_claims          no grant and no staff policy at all          -> Business review / claims
--   business_contact_clicks  staff policy (business.review), no grant     -> Business analytics
--   site_polls/_options      public policy, no grant                      -> poll on the website
--   site_poll_votes          own/staff policy, no grant                   -> "you voted" state
--   topic_follows            own policy, no grant                         -> Follow button state
--   comment_votes            no usable grant                              -> "you liked this" state
--
-- plus two row-level gaps:
--   categories               only active categories visible, so the newsroom
--                            settings page could not show (or re-enable) the others
--   profiles                 staff accounts without a member profile cannot
--                            comment (comments.author_id references profiles)
--
-- Every grant below is SELECT only, and RLS keeps deciding which rows.
--
-- The second half adds the self-check (ops_self_heal) that keeps these from
-- breaking again: it re-applies the expected read grants, keeps the owner
-- accounts active, gives staff a member profile, closes stuck jobs, re-enables
-- paused scheduled jobs and reports anything it cannot safely fix itself.

-- ---------------------------------------------------------------------------
-- 1. Careers: staff with careers.manage read applications.
-- ---------------------------------------------------------------------------
grant select on table public.job_applications to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Business claims: the claimant reads their own (existing policy); staff
--    with business.review read all of them.
-- ---------------------------------------------------------------------------
grant select on table public.business_claims to authenticated;
drop policy if exists business_claims_read_staff on public.business_claims;
create policy business_claims_read_staff on public.business_claims
  for select to authenticated
  using (public.has_capability('business.review'));

-- ---------------------------------------------------------------------------
-- 3. Business contact clicks: staff analytics (policy already exists).
-- ---------------------------------------------------------------------------
grant select on table public.business_contact_clicks to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Site polls: the website reads the active poll with the public key.
-- ---------------------------------------------------------------------------
grant select on table public.site_polls to anon, authenticated;
grant select on table public.site_poll_options to anon, authenticated;
grant select on table public.site_poll_votes to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Topic follows: a member reads their own follows (policy already exists).
-- ---------------------------------------------------------------------------
grant select on table public.topic_follows to authenticated;

-- ---------------------------------------------------------------------------
-- 6. Comment votes: a member reads only their own votes. The old public-read
--    policy would have shown who voted for what the moment a grant existed,
--    so it goes; totals come from comment_vote_totals().
-- ---------------------------------------------------------------------------
drop policy if exists comment_votes_public_read on public.comment_votes;
drop policy if exists comment_votes_own_select on public.comment_votes;
create policy comment_votes_own_select on public.comment_votes
  for select to authenticated
  using (user_id = auth.uid());
revoke all on table public.comment_votes from anon;
grant select (id, comment_id, user_id, created_at) on table public.comment_votes to authenticated;

-- ---------------------------------------------------------------------------
-- 7. Categories: news staff see inactive categories too.
-- ---------------------------------------------------------------------------
drop policy if exists categories_read_staff on public.categories;
create policy categories_read_staff on public.categories
  for select to authenticated
  using (public.has_capability('article.publish') or public.has_capability('article.create'));

-- ---------------------------------------------------------------------------
-- 8. The self-check.
-- ---------------------------------------------------------------------------

-- Read grants the apps depend on. The self-check re-applies any that go
-- missing. SELECT only, by design: it can never open a table for writing.
create table if not exists public.ops_expected_grants (
  table_name text not null check (table_name ~ '^[a-z_][a-z0-9_]{0,62}$'),
  grantee    text not null check (grantee in ('anon', 'authenticated')),
  privilege  text not null default 'SELECT' check (privilege = 'SELECT'),
  columns    text[] check (columns is null or cardinality(columns) between 1 and 100),
  reason     text not null check (char_length(reason) between 3 and 300),
  primary key (table_name, grantee, privilege)
);
alter table public.ops_expected_grants enable row level security;
revoke all on table public.ops_expected_grants from public, anon, authenticated;

-- Snapshot what each listed table grants today (whole table, or exactly the
-- columns that are open), so the self-check restores that and never more:
-- tables that deliberately hide columns (businesses.owner_user_id,
-- comments.author_id, ...) stay column-limited.
insert into public.ops_expected_grants (table_name, grantee, columns, reason)
select w.table_name, w.grantee,
       case when has_table_privilege(w.grantee, to_regclass('public.' || w.table_name), 'SELECT') then null
            else (select array_agg(a.attname::text order by a.attnum)
                    from pg_attribute a
                   where a.attrelid = to_regclass('public.' || w.table_name) and a.attnum > 0 and not a.attisdropped
                     and has_column_privilege(w.grantee, a.attrelid, a.attname, 'SELECT')) end,
       w.reason
  from (values
    ('job_applications',        'authenticated', 'Careers desk (website admin and app)'),
    ('business_claims',         'authenticated', 'Business review: open claims'),
    ('business_contact_clicks', 'authenticated', 'Business analytics'),
    ('site_polls',              'anon',          'Website poll'),
    ('site_polls',              'authenticated', 'Website poll'),
    ('site_poll_options',       'anon',          'Website poll'),
    ('site_poll_options',       'authenticated', 'Website poll'),
    ('site_poll_votes',         'authenticated', 'Website poll: own vote'),
    ('topic_follows',           'authenticated', 'Follow button state'),
    ('comment_votes',           'authenticated', 'Own comment likes'),
    ('categories',              'anon',          'News categories'),
    ('categories',              'authenticated', 'News categories and newsroom settings'),
    ('articles',                'authenticated', 'Newsroom'),
    ('article_versions',        'authenticated', 'Newsroom'),
    ('businesses',              'authenticated', 'Business listings'),
    ('business_categories',     'anon',          'Business directory'),
    ('business_categories',     'authenticated', 'Business directory'),
    ('business_ad_slots',       'authenticated', 'Ads desk'),
    ('business_featured',       'authenticated', 'Featured businesses'),
    ('job_postings',            'authenticated', 'Careers desk'),
    ('comments',                'authenticated', 'Comments and moderation'),
    ('events',                  'authenticated', 'Events desk'),
    ('people',                  'authenticated', 'Who is who desk'),
    ('people_offices',          'authenticated', 'Who is who desk'),
    ('history_contributions',   'authenticated', 'History desk'),
    ('tourism_submissions',     'authenticated', 'Tourism desk'),
    ('moderation_appeals',      'authenticated', 'Appeals desk'),
    ('member_bans',             'authenticated', 'Members desk'),
    ('staff_roles',             'authenticated', 'Roles desk'),
    ('staff_role_assignments',  'authenticated', 'Roles desk'),
    ('staff_role_capabilities', 'authenticated', 'Roles desk'),
    ('capabilities',            'authenticated', 'Roles desk'),
    ('notifications',           'authenticated', 'Notifications inbox'),
    ('profiles',                'authenticated', 'Member profiles')
  ) w(table_name, grantee, reason)
 where to_regclass('public.' || w.table_name) is not null
   and (has_table_privilege(w.grantee, to_regclass('public.' || w.table_name), 'SELECT')
        or exists (select 1 from pg_attribute a
                    where a.attrelid = to_regclass('public.' || w.table_name) and a.attnum > 0 and not a.attisdropped
                      and has_column_privilege(w.grantee, a.attrelid, a.attname, 'SELECT')))
on conflict (table_name, grantee, privilege) do update set columns = excluded.columns, reason = excluded.reason;

-- What every run found and fixed. Staff with backup.read can see it.
create table if not exists public.ops_self_heal_runs (
  id        bigint generated always as identity primary key,
  ran_at    timestamptz not null default now(),
  source    text not null check (source in ('cron', 'workflow', 'manual')),
  repaired  jsonb not null default '[]'::jsonb,
  problems  jsonb not null default '[]'::jsonb
);
create index if not exists ops_self_heal_runs_ran_at_idx on public.ops_self_heal_runs (ran_at desc);
alter table public.ops_self_heal_runs enable row level security;
revoke all on table public.ops_self_heal_runs from public, anon, authenticated;
grant select on table public.ops_self_heal_runs to authenticated;
drop policy if exists ops_self_heal_runs_staff_read on public.ops_self_heal_runs;
create policy ops_self_heal_runs_staff_read on public.ops_self_heal_runs
  for select to authenticated
  using (public.staff_full_admin() or public.has_capability('backup.read'));
insert into public.ops_expected_grants (table_name, grantee, columns, reason) values
  ('ops_self_heal_runs', 'authenticated', null, 'Backups desk: self-check history')
on conflict (table_name, grantee, privilege) do nothing;

create or replace function public.ops_self_heal(p_source text default 'cron')
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_repaired jsonb := '[]'::jsonb;
  v_problems jsonb := '[]'::jsonb;
  v_rel      regclass;
  v_missing  text[];
  v_count    integer;
  v_actor    uuid;
  g          record;
  r          record;
  v_notify   boolean := false;
  v_has_cron boolean := exists (select 1 from pg_catalog.pg_extension where extname = 'pg_cron');
begin
  if p_source is null or p_source not in ('cron', 'workflow', 'manual') then
    raise exception 'Unknown source.' using errcode = '22023';
  end if;

  -- 1. Expected read grants.
  for g in select * from public.ops_expected_grants order by table_name, grantee loop
    v_rel := to_regclass('public.' || quote_ident(g.table_name));
    if v_rel is null then
      v_problems := v_problems || jsonb_build_object('kind', 'grant_table_missing', 'table', g.table_name);
      continue;
    end if;
    if g.columns is null then
      if not has_table_privilege(g.grantee, v_rel, 'SELECT') then
        execute format('grant select on table public.%I to %I', g.table_name, g.grantee);
        v_repaired := v_repaired || jsonb_build_object('kind', 'grant', 'table', g.table_name, 'role', g.grantee);
      end if;
    else
      select coalesce(array_agg(c), '{}') into v_missing
        from unnest(g.columns) c
       where case
               when exists (select 1 from pg_catalog.pg_attribute a
                             where a.attrelid = v_rel and a.attname = c and a.attnum > 0 and not a.attisdropped)
               then not has_column_privilege(g.grantee, v_rel, c, 'SELECT')
               else false
             end;
      if cardinality(v_missing) > 0 then
        execute format('grant select (%s) on table public.%I to %I',
          (select string_agg(quote_ident(c), ', ') from unnest(v_missing) c), g.table_name, g.grantee);
        v_repaired := v_repaired || jsonb_build_object('kind', 'grant', 'table', g.table_name, 'role', g.grantee, 'columns', to_jsonb(v_missing));
      end if;
    end if;
  end loop;

  -- 2. Policies that can never apply because the role has no read access at
  --    all. Reported, not fixed: an unlisted grant needs a person to decide.
  for r in
    select distinct p.tablename, rl.role
      from pg_catalog.pg_policies p
      cross join lateral unnest(p.roles) rl(role)
     where p.schemaname = 'public' and p.cmd in ('SELECT', 'ALL') and rl.role in ('anon', 'authenticated')
       and to_regclass('public.' || quote_ident(p.tablename)) is not null
       and not has_table_privilege(rl.role, to_regclass('public.' || quote_ident(p.tablename)), 'SELECT')
       and not exists (
         select 1 from pg_catalog.pg_attribute a
          where a.attrelid = to_regclass('public.' || quote_ident(p.tablename)) and a.attnum > 0 and not a.attisdropped
            and has_column_privilege(rl.role, a.attrelid, a.attname, 'SELECT'))
  loop
    v_problems := v_problems || jsonb_build_object('kind', 'policy_without_grant', 'table', r.tablename, 'role', r.role);
  end loop;

  -- 3. Owner accounts stay active staff (they are the way back in).
  for r in
    select u.id from auth.users u
     where lower(u.email) in ('info.epelawa@gmail.com', 'admin.epelawa@gmail.com')
       and u.email_confirmed_at is not null
       and not exists (select 1 from public.staff_profiles sp where sp.user_id = u.id and sp.is_active)
  loop
    insert into public.staff_profiles (user_id, is_active) values (r.id, true)
    on conflict (user_id) do update set is_active = true;
    v_repaired := v_repaired || jsonb_build_object('kind', 'owner_reactivated', 'user', r.id);
  end loop;

  -- 4. Active staff can comment and appear by name: they need a member profile.
  select nullif(s.actor_user_id::text, '')::uuid into v_actor from public.ai_settings s where s.id = 1;
  for r in
    select sp.user_id from public.staff_profiles sp
      join auth.users u on u.id = sp.user_id and u.email_confirmed_at is not null
     where sp.is_active
       and sp.user_id is distinct from v_actor
       and not exists (select 1 from public.profiles p where p.user_id = sp.user_id)
  loop
    begin
      if public.member_profile_autocreate(r.user_id) is not null then
        v_repaired := v_repaired || jsonb_build_object('kind', 'staff_profile_created', 'user', r.user_id);
      end if;
    exception when others then
      v_problems := v_problems || jsonb_build_object('kind', 'staff_profile_failed', 'user', r.user_id, 'error', left(sqlerrm, 120));
    end;
  end loop;

  -- 5. Stuck jobs. A storage job or AI run that has not moved for two hours
  --    is dead (the server that ran it is gone) and blocks new ones.
  update public.storage_jobs
     set status = 'failed', finished_at = now(), updated_at = now(),
         progress = 'Stopped by the self-check: no progress for 2 hours.'
   where status = 'running' and coalesce(updated_at, started_at) < now() - interval '2 hours';
  get diagnostics v_count = row_count;
  if v_count > 0 then v_repaired := v_repaired || jsonb_build_object('kind', 'storage_jobs_closed', 'count', v_count); end if;

  update public.ai_runs
     set status = 'failed', finished_at = now(),
         progress = 'Stopped by the self-check: no progress for 2 hours.'
   where status = 'running' and coalesce(progress_at, started_at) < now() - interval '2 hours';
  get diagnostics v_count = row_count;
  if v_count > 0 then v_repaired := v_repaired || jsonb_build_object('kind', 'ai_runs_closed', 'count', v_count); end if;

  -- Scheduled pushes claimed by a sender that died: hand back to the queue.
  update public.push_scheduled_sends
     set status = 'pending', claimed_at = null
   where status = 'sending' and claimed_at < now() - interval '30 minutes';
  get diagnostics v_count = row_count;
  if v_count > 0 then v_repaired := v_repaired || jsonb_build_object('kind', 'scheduled_pushes_requeued', 'count', v_count); end if;

  -- Member pushes and auth emails reclaim themselves (2 and 15 minutes);
  -- anything still sending after a day means the sender itself is broken.
  select count(*) into v_count from public.member_push_queue where status = 'sending' and claimed_at < now() - interval '1 day';
  if v_count > 0 then v_problems := v_problems || jsonb_build_object('kind', 'member_push_stuck', 'count', v_count); end if;
  select count(*) into v_count from public.auth_email_queue where status = 'sending' and claimed_at < now() - interval '1 day';
  if v_count > 0 then v_problems := v_problems || jsonb_build_object('kind', 'auth_email_stuck', 'count', v_count); end if;

  -- 6. Scheduled jobs: the site's own jobs must exist and be switched on.
  if v_has_cron then
    for r in
      execute $q$select jobid, jobname from cron.job where jobname like 'epe-%' and not active$q$
    loop
      execute 'select cron.alter_job(job_id := $1, active := true)' using r.jobid;
      v_repaired := v_repaired || jsonb_build_object('kind', 'cron_reenabled', 'job', r.jobname);
    end loop;
    for r in
      execute $q$
        select e.name from unnest(array['epe-ai-autopilot-tick', 'epe-app-error-purge', 'epe-auth-email-queue',
          'epe-live-auto-end', 'epe-member-push-tick', 'epe-ops-usage-check', 'epe-push-device-reaper',
          'epe-radio-push-tick', 'epe-ops-self-heal']) e(name)
         where not exists (select 1 from cron.job j where j.jobname = e.name)
      $q$
    loop
      v_problems := v_problems || jsonb_build_object('kind', 'cron_missing', 'job', r.name);
    end loop;
    for r in
      execute $q$
        select j.jobname, count(*) as failures
          from cron.job_run_details d join cron.job j on j.jobid = d.jobid
         where d.status = 'failed' and d.start_time > now() - interval '1 day' and j.jobname like 'epe-%'
         group by j.jobname having count(*) >= 3
      $q$
    loop
      v_problems := v_problems || jsonb_build_object('kind', 'cron_failing', 'job', r.jobname, 'failures_day', r.failures);
    end loop;
  end if;

  -- 7. Capabilities the database checks must exist so owners can assign them.
  insert into public.capabilities (key, description)
  select distinct m[1], 'Added by the self-check: the database checks this permission.'
    from (
      select p.prosrc as s from pg_catalog.pg_proc p where p.pronamespace = 'public'::regnamespace
      union all
      select coalesce(qual, '') || ' ' || coalesce(with_check, '') from pg_catalog.pg_policies where schemaname = 'public'
    ) x
    cross join lateral regexp_matches(x.s, 'has_capability\(''([a-z0-9_]+\.[a-z0-9_.]+)''', 'g') m
   where m[1] <> 'staff.roles.manage'
     and not exists (select 1 from public.capabilities c where c.key = m[1])
  on conflict do nothing;
  get diagnostics v_count = row_count;
  if v_count > 0 then v_repaired := v_repaired || jsonb_build_object('kind', 'capabilities_added', 'count', v_count); end if;

  -- Tell the admins once a day at most while problems remain.
  v_notify := jsonb_array_length(v_problems) > 0 and not exists (
    select 1 from public.ops_self_heal_runs h
     where h.ran_at > now() - interval '1 day' and jsonb_array_length(h.problems) > 0);

  insert into public.ops_self_heal_runs (source, repaired, problems) values (p_source, v_repaired, v_problems);
  delete from public.ops_self_heal_runs where ran_at < now() - interval '60 days';

  if v_notify then
    begin
      perform public.ops_notify_admins(
        'Self-check needs a person',
        jsonb_array_length(v_problems) || ' problem(s) could not be fixed automatically. Open Backups & health for the list.',
        '/admin/backups');
    exception when others then null;
    end;
  end if;

  return jsonb_build_object('ok', jsonb_array_length(v_problems) = 0, 'repaired', v_repaired, 'problems', v_problems, 'ran_at', now());
end;
$$;

revoke all on function public.ops_self_heal(text) from public, anon, authenticated;
grant execute on function public.ops_self_heal(text) to service_role;

-- The Backups desk (website and app) also shows the latest self-check.
create or replace function public.staff_ops_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $$
begin
  if not (coalesce(public.has_capability('backup.read'), false) or coalesce(public.staff_full_admin(), false)) then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'checked_at', now(),
    'metrics', coalesce((select jsonb_agg(to_jsonb(m)) from public.ops_usage_metrics() m), '[]'::jsonb),
    'alerts', coalesce((
      select jsonb_agg(to_jsonb(a) order by a.created_at desc)
      from (select id, metric, level, value, threshold, message, created_at from public.ops_usage_alerts order by created_at desc limit 15) a
    ), '[]'::jsonb),
    'drills', coalesce((
      select jsonb_agg(to_jsonb(d) order by d.created_at desc)
      from (select id, backup_key, ok, tables, restored_rows, mismatches, seconds, detail, run_url, created_at from public.ops_restore_drills order by created_at desc limit 8) d
    ), '[]'::jsonb),
    'self_heal', (
      select jsonb_build_object('ran_at', h.ran_at, 'source', h.source, 'repaired', h.repaired, 'problems', h.problems,
        'repairs_week', (select coalesce(sum(jsonb_array_length(x.repaired)), 0) from public.ops_self_heal_runs x where x.ran_at > now() - interval '7 days'))
      from public.ops_self_heal_runs h order by h.ran_at desc limit 1)
  );
end;
$$;
revoke all on function public.staff_ops_overview() from public, anon;
grant execute on function public.staff_ops_overview() to authenticated;

-- ---------------------------------------------------------------------------
-- 9. Every 30 minutes, and once now (schedule first, so the first run does
--    not report its own job as missing).
-- ---------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    if exists (select 1 from cron.job where jobname = 'epe-ops-self-heal') then
      perform cron.unschedule('epe-ops-self-heal');
    end if;
    perform cron.schedule('epe-ops-self-heal', '23,53 * * * *', $c$set statement_timeout = '60s'; select public.ops_self_heal('cron')$c$);
  end if;
end $$;

do $$
begin
  if to_regclass('auth.users') is not null and to_regclass('public.ai_settings') is not null then
    perform public.ops_self_heal('manual');
  end if;
end $$;
