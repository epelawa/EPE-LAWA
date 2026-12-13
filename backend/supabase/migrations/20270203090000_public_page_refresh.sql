-- Public pages refresh themselves when stores or business listings change, whoever changes them.
--
-- The website caches its public pages (homepage every 5 minutes, store and business pages
-- longer) and staff actions on the website refresh them at once. Changes that never pass through
-- the website's own code - the Android app's store screens (store_open, store_update, store_delete,
-- product saves), staff store actions in the app, listing edits and photo decisions made in the
-- app, the daily store maintenance - left those pages stale until their timer ran out.
--
-- Now the tables themselves raise the flag: any committed change to stores, products, businesses
-- or business photos marks the area dirty, and the database asks the website (single-use code,
-- the same pattern as the live sweep; no shared secret) to mark the affected pages stale. Pages
-- are only rebuilt on their next visit, so a refresh costs one small function call.
--
-- Cost is bounded whatever happens: each area is sent at most once every 20 seconds (the first
-- change at once, later ones by the existing once-a-minute job), so at most 3 calls a minute per
-- area even under a flood of writes, and none while nothing changes. A failure here never blocks
-- or undoes the user's change, and nothing here ever waits on a lock.
--
-- Rollout order: deploy the website (with /api/public/refresh) BEFORE applying this migration.
-- A call that reaches a missing endpoint is not retried; those pages then wait for their timer.

-- Last send per area (the 20-second limit). Only the holder of the send lock writes here.
create table if not exists public.public_refresh_areas (
  area text primary key check (area in ('stores', 'business')),
  last_sent_at timestamptz
);
alter table public.public_refresh_areas enable row level security;
revoke all on public.public_refresh_areas from public, anon, authenticated;
insert into public.public_refresh_areas (area) values ('stores'), ('business') on conflict (area) do nothing;

-- One row per changing transaction and area. Insert-only for writers, so writers never contend.
-- A sender sees (and deletes) only marks of transactions that have committed, plus its own: the
-- mark of a change still in flight survives until a later send, which happens after it commits.
create table if not exists public.public_refresh_marks (
  id bigint generated always as identity primary key,
  area text not null check (area in ('stores', 'business')),
  marked_at timestamptz not null default now()
);
create index if not exists public_refresh_marks_area_idx on public.public_refresh_marks (area);
alter table public.public_refresh_marks enable row level security;
revoke all on public.public_refresh_marks from public, anon, authenticated;

create table if not exists public.public_refresh_nonces (
  nonce text primary key check (nonce ~ '^[a-f0-9]{64}$'),
  areas text[] not null check (areas <@ array['stores', 'business']::text[] and cardinality(areas) > 0),
  created_at timestamptz not null default now(),
  consumed_at timestamptz
);
alter table public.public_refresh_nonces enable row level security;
revoke all on public.public_refresh_nonces from public, anon, authenticated;

-- Sends one refresh for every marked area not sent in the last 20 seconds. Never waits: if another
-- transaction is sending right now, this one skips and the minute job picks the marks up.
create or replace function public.public_refresh_send()
returns void
language plpgsql
security definer
set search_path to 'public', 'extensions', 'pg_temp'
as $$
declare v_areas text[]; v_origin text; v_nonce text;
begin
  -- Without pg_net (local test databases) there is nothing to call; the marks stay.
  if to_regnamespace('net') is null then return; end if;
  if not pg_try_advisory_xact_lock(hashtext('public.public_refresh_send')) then return; end if;
  select array_agg(a.area order by a.area) into v_areas
    from public.public_refresh_areas a
   where (a.last_sent_at is null or a.last_sent_at < now() - interval '20 seconds')
     and exists (select 1 from public.public_refresh_marks m where m.area = a.area);
  if v_areas is null then return; end if;
  select site_origin into v_origin from public.push_schedule_settings where id = 1;
  v_origin := coalesce(nullif(v_origin, ''), 'https://epelawa.com');
  if v_origin !~ '^https://[a-z0-9.-]+$' then return; end if;
  delete from public.public_refresh_marks where area = any (v_areas);
  delete from public.public_refresh_nonces where created_at < now() - interval '1 day';
  v_nonce := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  insert into public.public_refresh_nonces (nonce, areas) values (v_nonce, v_areas);
  update public.public_refresh_areas set last_sent_at = now() where area = any (v_areas);
  -- pg_net queues the call in this transaction: it is sent only after the change commits,
  -- and disappears with it if the change is rolled back (the marks then come back too).
  perform net.http_post(
    url := v_origin || '/api/public/refresh',
    body := jsonb_build_object('nonce', v_nonce),
    headers := '{"content-type":"application/json"}'::jsonb,
    timeout_milliseconds := 10000
  );
end $$;
revoke all on function public.public_refresh_send() from public, anon, authenticated;

-- Row trigger on the tables behind the public pages. It fires only for rows that really changed
-- (an update that matches nothing - e.g. the daily store check on a quiet day - costs nothing),
-- and after the first changed row of a transaction it is a single setting read.
create or replace function public.public_refresh_mark()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
declare v_flag text := 'epe.public_refresh_' || tg_argv[0];
begin
  -- Marked already in this transaction (transaction-local setting, cleared at commit or rollback).
  if coalesce(current_setting(v_flag, true), '') = '1' then return null; end if;
  begin
    insert into public.public_refresh_marks (area) values (tg_argv[0]);
    perform set_config(v_flag, '1', true);
    perform public.public_refresh_send();
  exception when others then
    -- Never block or undo the member's or staff member's change; the page timer still applies.
    raise warning 'public page refresh skipped: %', sqlstate;
  end;
  return null;
end $$;
revoke all on function public.public_refresh_mark() from public, anon, authenticated;

drop trigger if exists stores_public_refresh on public.stores;
create trigger stores_public_refresh after insert or update or delete on public.stores
  for each row execute function public.public_refresh_mark('stores');
drop trigger if exists products_public_refresh on public.products;
create trigger products_public_refresh after insert or update or delete on public.products
  for each row execute function public.public_refresh_mark('stores');
drop trigger if exists businesses_public_refresh on public.businesses;
create trigger businesses_public_refresh after insert or update or delete on public.businesses
  for each row execute function public.public_refresh_mark('business');
drop trigger if exists business_photos_public_refresh on public.business_photos;
create trigger business_photos_public_refresh after insert or update or delete on public.business_photos
  for each row execute function public.public_refresh_mark('business');

-- The website spends the code once, within 10 minutes, and learns which areas changed.
create or replace function public.public_refresh_consume(p_nonce text)
returns text[]
language plpgsql
security definer
set search_path to ''
as $$
declare v_areas text[];
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception using errcode = '42501', message = 'service_role_required';
  end if;
  if p_nonce is null or p_nonce !~ '^[a-f0-9]{64}$' then return null; end if;
  update public.public_refresh_nonces set consumed_at = now()
   where nonce = p_nonce and consumed_at is null and created_at > now() - interval '10 minutes'
   returning areas into v_areas;
  return v_areas;
end $$;
revoke all on function public.public_refresh_consume(text) from public, anon, authenticated;
grant execute on function public.public_refresh_consume(text) to service_role;

-- The minute job's entry point: sends whatever is waiting and never fails the job it rides on.
-- It cannot wait on a lock (try-lock above), so it cannot run into the job's statement timeout.
create or replace function public.public_refresh_tick()
returns void
language plpgsql
security definer
set search_path to ''
as $$
begin
  perform public.public_refresh_send();
exception when others then
  raise warning 'public page refresh tick skipped: %', sqlstate;
end $$;
revoke all on function public.public_refresh_tick() from public, anon, authenticated;

-- Normally no new cron job (each run adds a cron history row, ~1,440 a day): the waiting refreshes
-- ride on the live sweep job that already runs every minute; its own work runs first, unchanged.
-- Only a database without that job (not Production) gets a separate 'epe-public-refresh' job.
do $$
declare v_job bigint; v_cmd text;
begin
  if not exists (select 1 from pg_extension where extname = 'pg_cron') then return; end if;
  select jobid, command into v_job, v_cmd from cron.job where jobname = 'epe-live-auto-end';
  if v_job is null then
    if not exists (select 1 from cron.job where jobname = 'epe-public-refresh') then
      perform cron.schedule('epe-public-refresh', '* * * * *', 'select public.public_refresh_tick()');
    end if;
  elsif position('public_refresh_tick' in v_cmd) = 0 then
    perform cron.alter_job(job_id := v_job,
      command := rtrim(btrim(v_cmd), ';') || '; select public.public_refresh_tick()');
  end if;
end $$;
