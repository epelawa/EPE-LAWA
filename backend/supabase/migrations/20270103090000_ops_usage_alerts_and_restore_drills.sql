-- Phase F: usage alerts, restore-test records and time limits for scheduled jobs.
--
-- 1. ops_usage_limits / ops_usage_metrics(): a handful of numbers that predict
--    trouble (database size, connections, stuck phone-alert and email queues,
--    app errors, failing scheduled jobs, how long since a backup was proven to
--    restore) with a warning and a critical level each.
-- 2. ops_usage_check(), hourly: when a number crosses a level, record it and
--    send an in-app notification to every full admin (once per day per level).
-- 3. ops_restore_drills + ops_record_restore_drill(): the weekly restore test
--    (.github/workflows/db-restore-drill.yml) writes its result here; a failed
--    test alerts the admins at once.
-- 4. staff_ops_overview(): what the Backups desk (website and app) shows.
-- 5. Every scheduled job gets a statement time limit. A function-level SET
--    would not limit the statement that calls it, so the limit goes in front
--    of the job's command.

create table if not exists public.ops_usage_limits (
  metric text primary key check (metric ~ '^[a-z_]{3,40}$'),
  label text not null check (char_length(label) between 3 and 80),
  unit text not null check (char_length(unit) between 1 and 20),
  warn numeric not null,
  critical numeric not null,
  advice text not null check (char_length(advice) between 3 and 300),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (critical >= warn)
);
alter table public.ops_usage_limits enable row level security;
revoke all on public.ops_usage_limits from public, anon, authenticated;
drop trigger if exists ops_usage_limits_set_updated_at on public.ops_usage_limits;
create trigger ops_usage_limits_set_updated_at before update on public.ops_usage_limits
  for each row execute function public.set_updated_at();

-- The database limit assumes the free plan (500 MB). On a paid plan, raise it:
--   update public.ops_usage_limits set warn = 6000, critical = 7500 where metric = 'database_mb';
insert into public.ops_usage_limits (metric, label, unit, warn, critical, advice) values
  ('database_mb', 'Database size', 'MB', 350, 450, 'The free plan allows 500 MB. Clear old data or move to a paid plan before it fills up.'),
  ('connections_pct', 'Database connections in use', '%', 70, 90, 'Most connections are taken. Look for a traffic spike or a stuck job.'),
  ('push_backlog', 'Phone alerts waiting over 15 minutes', 'alerts', 25, 200, 'Member alerts are not going out. Check the push sender and Expo.'),
  ('email_backlog', 'Sign-in emails waiting over a day', 'emails', 5, 50, 'Queued emails are not going out. Check the email provider.'),
  ('app_errors_day', 'App errors in the last day', 'errors', 200, 1000, 'Errors are climbing. Open App problems to see which screen fails.'),
  ('cron_failures_day', 'Scheduled job failures in the last day', 'failures', 3, 20, 'A scheduled database job keeps failing. Check its last error.'),
  ('restore_test_days', 'Days since a backup was proven to restore', 'days', 8, 15, 'Run the restore test from Backups and fix whatever it reports.')
on conflict (metric) do nothing;

create table if not exists public.ops_usage_alerts (
  id bigint generated always as identity primary key,
  metric text not null,
  level text not null check (level in ('warning', 'critical')),
  value numeric,
  threshold numeric,
  message text not null check (char_length(message) between 1 and 1000),
  created_at timestamptz not null default now()
);
create index if not exists ops_usage_alerts_metric_idx on public.ops_usage_alerts (metric, created_at desc);
alter table public.ops_usage_alerts enable row level security;
revoke all on public.ops_usage_alerts from public, anon, authenticated;

create table if not exists public.ops_restore_drills (
  id bigint generated always as identity primary key,
  backup_key text not null check (char_length(backup_key) between 1 and 300),
  ok boolean not null,
  tables integer not null default 0 check (tables >= 0),
  restored_rows bigint not null default 0 check (restored_rows >= 0),
  mismatches jsonb not null default '[]'::jsonb check (jsonb_typeof(mismatches) = 'array'),
  seconds integer check (seconds >= 0),
  detail text check (char_length(detail) <= 2000),
  run_url text check (run_url is null or run_url ~ '^https://github\.com/[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+/actions/runs/[0-9]+$'),
  created_at timestamptz not null default now()
);
create index if not exists ops_restore_drills_created_idx on public.ops_restore_drills (created_at desc);
alter table public.ops_restore_drills enable row level security;
revoke all on public.ops_restore_drills from public, anon, authenticated;

-- Full admins: the two owner addresses and anyone holding admin.access
-- (the same people has_capability treats as full admins).
create or replace function public.ops_alert_recipients()
returns table (user_id uuid)
language sql
stable
security definer
set search_path to ''
as $$
  select distinct p.user_id
  from public.staff_profiles p
  join auth.users u on u.id = p.user_id
  where p.is_active
    and u.email_confirmed_at is not null
    and (
      lower(u.email) in ('info.epelawa@gmail.com', 'admin.epelawa@gmail.com')
      or exists (select 1 from public.staff_capability_grants g where g.user_id = p.user_id and g.revoked_at is null and g.capability = 'admin.access')
      or exists (select 1 from public.staff_role_assignments a join public.staff_role_capabilities rc on rc.role_id = a.role_id where a.user_id = p.user_id and rc.capability = 'admin.access')
    );
$$;
revoke all on function public.ops_alert_recipients() from public, anon, authenticated;

-- Scheduled job failures, or null where pg_cron is not installed (local test
-- databases). plpgsql resolves the cron table only when this runs.
create or replace function public.ops_cron_failures_day()
returns numeric
language plpgsql
stable
security definer
set search_path to ''
as $$
begin
  if to_regclass('cron.job_run_details') is null then
    return null;
  end if;
  return (select count(*) from cron.job_run_details d where d.status = 'failed' and d.start_time > now() - interval '24 hours')::numeric;
end;
$$;
revoke all on function public.ops_cron_failures_day() from public, anon, authenticated;

create or replace function public.ops_usage_metrics()
returns table (metric text, label text, unit text, value numeric, warn numeric, critical numeric, level text, advice text)
language sql
stable
security definer
set search_path to ''
as $$
  with raw (metric, value) as (
    values
      ('database_mb', round(pg_database_size(current_database()) / 1048576.0, 1)),
      ('connections_pct', round(100.0 * (select count(*) from pg_catalog.pg_stat_activity a where a.datname = current_database())
        / greatest(current_setting('max_connections')::numeric, 1), 1)),
      ('push_backlog', (select count(*) from public.member_push_queue q where q.status in ('pending', 'sending') and q.created_at < now() - interval '15 minutes')::numeric),
      ('email_backlog', (select count(*) from public.auth_email_queue e where e.status in ('queued', 'sending') and e.queued_at < now() - interval '26 hours')::numeric),
      ('app_errors_day', (select coalesce(sum(r.occurrences), 0) from public.app_error_reports r where r.last_seen > now() - interval '24 hours')::numeric),
      ('cron_failures_day', public.ops_cron_failures_day()),
      -- Before the first good test, count from when this check was added.
      ('restore_test_days', round((extract(epoch from now() - coalesce(
        (select max(d.created_at) from public.ops_restore_drills d where d.ok),
        (select l.created_at from public.ops_usage_limits l where l.metric = 'restore_test_days'))) / 86400.0)::numeric, 1))
  )
  select l.metric, l.label, l.unit, r.value, l.warn, l.critical,
    case when r.value is null then 'unknown' when r.value >= l.critical then 'critical' when r.value >= l.warn then 'warning' else 'ok' end,
    l.advice
  from public.ops_usage_limits l
  join raw r on r.metric = l.metric
  order by l.metric;
$$;
revoke all on function public.ops_usage_metrics() from public, anon, authenticated;

create or replace function public.ops_notify_admins(p_title text, p_body text, p_url text)
returns integer
language plpgsql
security definer
set search_path to ''
as $$
declare
  sent integer := 0;
  recipient uuid;
begin
  for recipient in select r.user_id from public.ops_alert_recipients() r loop
    insert into public.notifications (user_id, kind, title, body, url)
    values (recipient, 'admin_message', left(p_title, 140), left(p_body, 1000), p_url);
    sent := sent + 1;
  end loop;
  return sent;
end;
$$;
revoke all on function public.ops_notify_admins(text, text, text) from public, anon, authenticated;

create or replace function public.ops_usage_check()
returns integer
language plpgsql
security definer
set search_path to ''
as $$
declare
  m record;
  raised integer := 0;
  message text;
  threshold numeric;
begin
  for m in select * from public.ops_usage_metrics() u where u.level in ('warning', 'critical') loop
    -- Once a day per level; a warning that turns critical alerts again.
    if exists (
      select 1 from public.ops_usage_alerts a
      where a.metric = m.metric and a.created_at > now() - interval '24 hours'
        and (a.level = 'critical' or a.level = m.level)
    ) then
      continue;
    end if;
    threshold := case when m.level = 'critical' then m.critical else m.warn end;
    message := format('%s: %s %s (%s level is %s). %s', m.label, m.value, m.unit, m.level, threshold, m.advice);
    insert into public.ops_usage_alerts (metric, level, value, threshold, message)
    values (m.metric, m.level, m.value, threshold, left(message, 1000));
    perform public.ops_notify_admins(
      case when m.level = 'critical' then 'Urgent: ' else 'Heads up: ' end || m.label,
      message,
      '/admin/backups'
    );
    raised := raised + 1;
  end loop;
  delete from public.ops_usage_alerts where created_at < now() - interval '180 days';
  delete from public.ops_restore_drills where created_at < now() - interval '400 days';
  return raised;
end;
$$;
revoke all on function public.ops_usage_check() from public, anon, authenticated;

-- Written by the restore-test workflow (database owner connection only).
create or replace function public.ops_record_restore_drill(
  p_backup_key text,
  p_ok boolean,
  p_tables integer,
  p_rows bigint,
  p_mismatches jsonb,
  p_seconds integer,
  p_detail text,
  p_run_url text
)
returns bigint
language plpgsql
security definer
set search_path to ''
as $$
declare
  new_id bigint;
  url text := nullif(p_run_url, '');
begin
  if url is not null and url !~ '^https://github\.com/[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+/actions/runs/[0-9]+$' then
    url := null;
  end if;
  insert into public.ops_restore_drills (backup_key, ok, tables, restored_rows, mismatches, seconds, detail, run_url)
  values (
    left(coalesce(nullif(p_backup_key, ''), 'unknown'), 300),
    coalesce(p_ok, false),
    greatest(coalesce(p_tables, 0), 0),
    greatest(coalesce(p_rows, 0), 0),
    case when jsonb_typeof(p_mismatches) = 'array' then p_mismatches else '[]'::jsonb end,
    greatest(p_seconds, 0),
    left(p_detail, 2000),
    url
  )
  returning id into new_id;

  if not coalesce(p_ok, false) then
    insert into public.ops_usage_alerts (metric, level, value, threshold, message)
    values ('restore_test', 'critical', null, null, left('The weekly restore test failed: ' || coalesce(p_detail, 'no detail'), 1000));
    perform public.ops_notify_admins(
      'Urgent: the restore test failed',
      left('The newest backup could not be restored cleanly into a test database. ' || coalesce(p_detail, '') || ' Open Backups for details.', 1000),
      '/admin/backups'
    );
  end if;
  return new_id;
end;
$$;
revoke all on function public.ops_record_restore_drill(text, boolean, integer, bigint, jsonb, integer, text, text) from public, anon, authenticated, service_role;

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
    ), '[]'::jsonb)
  );
end;
$$;
revoke all on function public.staff_ops_overview() from public, anon;
grant execute on function public.staff_ops_overview() to authenticated;

-- Time limits for scheduled jobs: every-minute ticks 20 s, the rest 2 minutes.
do $$
declare
  j record;
  limit_text text;
begin
  -- Guarded like the other cron migrations (local test databases have no pg_cron).
  if not exists (select 1 from pg_extension where extname = 'pg_cron') then
    return;
  end if;
  for j in select jobid, schedule, command from cron.job where jobname like 'epe-%' and command !~* '^\s*set statement_timeout' loop
    limit_text := case when j.schedule = '* * * * *' or j.schedule like '*/%' then '20s' else '120s' end;
    perform cron.alter_job(j.jobid, command := format('set statement_timeout = %L; %s', limit_text, j.command));
  end loop;
  perform cron.schedule('epe-ops-usage-check', '7 * * * *', $job$set statement_timeout = '30s'; select public.ops_usage_check()$job$);
end;
$$;
