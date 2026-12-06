-- Self-check: also create missing member profiles.
--
-- Comments, comment votes and reports reference profiles(user_id). Accounts
-- confirmed before the profile trigger existed (or whose trigger run failed)
-- have no profile, so "comment", "like" and "send" fail for them in the app.
-- The mobile comments API now calls ensure_my_profile() before every write;
-- this makes the half-hourly self-check repair the rest in the database too.
-- Same function as 20270104090000 plus step 4b, and step 7 now also reads
-- require_capability('...') (most staff functions check permissions that way).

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

  -- 4b. Every confirmed member needs a profile row: comments, comment votes
  --     and reports point at it, so without one every write fails. The
  --     sign-up trigger covers new accounts; this catches older ones.
  v_count := 0;
  for r in
    select u.id from auth.users u
     where u.email_confirmed_at is not null
       and u.deleted_at is null
       and u.id is distinct from v_actor
       and not exists (select 1 from public.profiles p where p.user_id = u.id)
     limit 200
  loop
    begin
      if public.member_profile_autocreate(r.id) is not null then v_count := v_count + 1; end if;
    exception when others then
      v_problems := v_problems || jsonb_build_object('kind', 'member_profile_failed', 'user', r.id, 'error', left(sqlerrm, 120));
    end;
  end loop;
  if v_count > 0 then v_repaired := v_repaired || jsonb_build_object('kind', 'member_profile_created', 'count', v_count); end if;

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
    cross join lateral regexp_matches(x.s, '(?:has|require)_capability\(''([a-z0-9_]+\.[a-z0-9_.]+)''', 'g') m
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

-- Repair now rather than at the next half hour.
do $$
begin
  if to_regclass('auth.users') is not null and to_regclass('public.ai_settings') is not null then
    perform public.ops_self_heal('manual');
  end if;
end $$;
