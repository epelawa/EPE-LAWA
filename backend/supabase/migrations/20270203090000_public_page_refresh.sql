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
-- Cost is bounded whatever happens: the first change is sent at once (one call per transaction),
-- further changes within 20 seconds are coalesced and sent by the existing once-a-minute job, so at most
-- about 3-4 calls a minute per area even under a flood of writes, and none while nothing changes. A failure here never blocks or undoes the user's change.

create table if not exists public.public_refresh_areas (
  area text primary key check (area in ('stores', 'business')),
  dirty_since timestamptz,
  last_sent_at timestamptz
);
alter table public.public_refresh_areas enable row level security;
revoke all on public.public_refresh_areas from public, anon, authenticated;
insert into public.public_refresh_areas (area) values ('stores'), ('business') on conflict (area) do nothing;

create table if not exists public.public_refresh_nonces (
  nonce text primary key check (nonce ~ '^[a-f0-9]{64}$'),
  areas text[] not null check (areas <@ array['stores', 'business']::text[] and cardinality(areas) > 0),
  created_at timestamptz not null default now(),
  consumed_at timestamptz
);
alter table public.public_refresh_nonces enable row level security;
revoke all on public.public_refresh_nonces from public, anon, authenticated;

-- Sends one refresh for every dirty area. p_force = false (called by the table triggers) only
-- sends when nothing was sent in the last 20 seconds; the once-a-minute job sends the rest.
create or replace function public.public_refresh_send(p_force boolean default true)
returns void
language plpgsql
security definer
set search_path to 'public', 'extensions', 'pg_temp'
as $$
declare v_areas text[]; v_origin text; v_nonce text;
begin
  select array_agg(area order by area) into v_areas
    from public.public_refresh_areas
   where dirty_since is not null
     and (p_force or last_sent_at is null or last_sent_at < now() - interval '20 seconds');
  if v_areas is null then return; end if;
  -- Without pg_net (local test databases) there is nothing to call; leave the areas dirty.
  if to_regnamespace('net') is null then return; end if;
  select site_origin into v_origin from public.push_schedule_settings where id = 1;
  v_origin := coalesce(nullif(v_origin, ''), 'https://epelawa.com');
  if v_origin !~ '^https://[a-z0-9.-]+$' then return; end if;
  delete from public.public_refresh_nonces where created_at < now() - interval '1 day';
  v_nonce := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  insert into public.public_refresh_nonces (nonce, areas) values (v_nonce, v_areas);
  update public.public_refresh_areas set dirty_since = null, last_sent_at = now() where area = any (v_areas);
  -- pg_net queues the call in this transaction: it is sent only after the change commits,
  -- and disappears with it if the change is rolled back.
  perform net.http_post(
    url := v_origin || '/api/public/refresh',
    body := jsonb_build_object('nonce', v_nonce),
    headers := '{"content-type":"application/json"}'::jsonb,
    timeout_milliseconds := 10000
  );
end $$;
revoke all on function public.public_refresh_send(boolean) from public, anon, authenticated;

-- Row trigger on the tables behind the public pages. It fires only for rows that really changed
-- (an update that matches nothing - e.g. the daily store check on a quiet day - costs nothing),
-- and after the first changed row of a transaction or a burst it is a single indexed read.
create or replace function public.public_refresh_mark()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
begin
  begin
    -- Already queued for the minute job, or already sent by this same transaction (now() is the
    -- transaction start time, and the call goes out only once everything commits): nothing to do.
    if exists (select 1 from public.public_refresh_areas
                where area = tg_argv[0] and (dirty_since is not null or last_sent_at = now())) then
      return null;
    end if;
    update public.public_refresh_areas set dirty_since = now() where area = tg_argv[0];
    perform public.public_refresh_send(false);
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
create or replace function public.public_refresh_tick()
returns void
language plpgsql
security definer
set search_path to ''
as $$
begin
  perform public.public_refresh_send(true);
exception when others then
  raise warning 'public page refresh tick skipped: %', sqlstate;
end $$;
revoke all on function public.public_refresh_tick() from public, anon, authenticated;

-- No new cron job (each run adds a cron history row, ~1,440 a day): the waiting refreshes ride on
-- the live sweep job that already runs every minute. Its own work runs first and is unchanged.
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
