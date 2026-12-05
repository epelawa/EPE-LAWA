-- Live news: the time limit is enforced by the server, not only by the open studio page.
--
-- Every minute pg_cron ends any show that has run past its limit (max_minutes after it
-- started). If an ended show still has a Cloudflare input, the database asks the website
-- (single-use code, no shared secret) to switch that input off, so a camera left running
-- on a forgotten phone or laptop stops sending.

alter table public.live_broadcasts
  add column if not exists auto_ended_at timestamptz,
  add column if not exists ingest_off_at timestamptz;

create index if not exists live_broadcasts_ingest_pending_idx
  on public.live_broadcasts (ended_at)
  where status = 'ended' and cf_input_uid is not null and ingest_off_at is null;

create table if not exists public.live_sweep_nonces (
  nonce text primary key check (nonce ~ '^[a-f0-9]{64}$'),
  created_at timestamptz not null default now(),
  consumed_at timestamptz
);
alter table public.live_sweep_nonces enable row level security;
revoke all on public.live_sweep_nonces from public, anon, authenticated;

-- End overdue shows; returns how many were ended.
create or replace function public.live_end_overdue()
returns integer
language plpgsql
security definer
set search_path to ''
as $$
declare v_count integer;
begin
  update public.live_broadcasts
     set status = 'ended', ended_at = now(), paused_at = null, auto_ended_at = now(), updated_at = now()
   where status in ('live', 'paused')
     and started_at is not null
     and started_at + make_interval(mins => max_minutes) < now();
  get diagnostics v_count = row_count;
  return v_count;
end $$;
revoke all on function public.live_end_overdue() from public, anon, authenticated;

-- Run by pg_cron every minute.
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
  -- Only call the website when an ended show (last 24 hours) may still have its input on.
  if not exists (
    select 1 from public.live_broadcasts
     where status = 'ended' and cf_input_uid is not null and ingest_off_at is null
       and ended_at > now() - interval '1 day'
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

-- The website spends the code once, within 10 minutes.
create or replace function public.live_sweep_consume(p_nonce text)
returns boolean
language plpgsql
security definer
set search_path to ''
as $$
declare v_found text;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception using errcode = '42501', message = 'service_role_required';
  end if;
  if p_nonce is null or p_nonce !~ '^[a-f0-9]{64}$' then return false; end if;
  update public.live_sweep_nonces set consumed_at = now()
   where nonce = p_nonce and consumed_at is null and created_at > now() - interval '10 minutes'
   returning nonce into v_found;
  return v_found is not null;
end $$;
revoke all on function public.live_sweep_consume(text) from public, anon, authenticated;
grant execute on function public.live_sweep_consume(text) to service_role;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    if exists (select 1 from cron.job where jobname = 'epe-live-auto-end') then
      perform cron.unschedule('epe-live-auto-end');
    end if;
    perform cron.schedule('epe-live-auto-end', '* * * * *', 'select public.live_sweep_dispatch()');
  end if;
end $$;
