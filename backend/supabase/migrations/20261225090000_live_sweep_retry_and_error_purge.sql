-- Follow-ups to 20261224090000_live_auto_end and 20261224100000_app_error_reports.
--
-- 1. Live: a Cloudflare input that could not be switched off is retried until it works,
--    not only for 24 hours. Retries back off (1, 2, 4 … minutes, at most hourly), so a
--    lasting problem does not call the website every minute.
-- 2. Error reports: removed after 60 days by a daily job, even when no new reports arrive.

alter table public.live_broadcasts
  add column if not exists ingest_off_attempts integer not null default 0,
  add column if not exists ingest_off_next_at timestamptz;

create or replace function public.live_sweep_dispatch()
returns void
language plpgsql
security definer
set search_path to 'public', 'extensions', 'pg_temp'
as $$
declare v_origin text; v_nonce text;
begin
  perform public.live_end_overdue();
  delete from public.live_sweep_nonces where created_at < now() - interval '1 day';
  -- Only call the website when an ended show may still have its input on and is due a try.
  if not exists (
    select 1 from public.live_broadcasts
     where status = 'ended' and cf_input_uid is not null and ingest_off_at is null
       and (ingest_off_next_at is null or ingest_off_next_at <= now())
  ) then
    return;
  end if;
  select site_origin into v_origin from public.push_schedule_settings where id = 1;
  v_origin := coalesce(nullif(v_origin, ''), 'https://epelawa.com');
  if v_origin !~ '^https://[a-z0-9.-]+$' then return; end if;
  v_nonce := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  insert into public.live_sweep_nonces (nonce) values (v_nonce);
  perform net.http_post(
    url := v_origin || '/api/live/sweep',
    body := jsonb_build_object('nonce', v_nonce),
    headers := '{"content-type":"application/json"}'::jsonb,
    timeout_milliseconds := 10000
  );
end $$;
revoke all on function public.live_sweep_dispatch() from public, anon, authenticated;

-- Error reports older than two months are deleted every day.
create or replace function public.app_error_purge()
returns integer
language plpgsql
security definer
set search_path to ''
as $$
declare v_count integer;
begin
  delete from public.app_error_reports where last_seen < now() - interval '60 days';
  get diagnostics v_count = row_count;
  return v_count;
end $$;
revoke all on function public.app_error_purge() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    if exists (select 1 from cron.job where jobname = 'epe-app-error-purge') then
      perform cron.unschedule('epe-app-error-purge');
    end if;
    perform cron.schedule('epe-app-error-purge', '17 3 * * *', 'select public.app_error_purge()');
  end if;
end $$;
