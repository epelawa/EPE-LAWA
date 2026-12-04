-- Live News on Cloudflare Stream + TV-style breaking ticker.
--
-- Frugal by design (Cloudflare bills minutes delivered and stored):
--  * Stream keys / RTMPS URLs are NEVER stored — staff fetch them from Cloudflare
--    on demand in the admin; only the public playback ids live here.
--  * "Pause" is a database state: viewers' players unload while paused, so no
--    minutes are delivered.
--  * Every broadcast has a hard max length; the site ends overdue ones lazily.
--  * Status, ticker and like totals reach phones/browsers by Realtime broadcast
--    (topic "live-news"), never by polling.

create table if not exists public.live_broadcasts (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 3 and 140),
  summary text check (summary is null or char_length(summary) <= 600),
  status text not null default 'ready' check (status in ('ready', 'live', 'paused', 'ended')),
  cf_input_uid text check (cf_input_uid is null or cf_input_uid ~ '^[a-f0-9]{32}$'),
  playback_hls text check (playback_hls is null or playback_hls ~ '^https://[a-z0-9.-]+\.cloudflarestream\.com/'),
  playback_iframe text check (playback_iframe is null or playback_iframe ~ '^https://[a-z0-9.-]+\.cloudflarestream\.com/'),
  max_minutes integer not null default 90 check (max_minutes between 5 and 360),
  record boolean not null default false,
  likes integer not null default 0 check (likes >= 0),
  started_at timestamptz,
  paused_at timestamptz,
  ended_at timestamptz,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists live_broadcasts_status_idx on public.live_broadcasts (status, created_at desc);
-- Only one broadcast can be on air (live or paused) at a time.
create unique index if not exists live_broadcasts_one_on_air on public.live_broadcasts ((true)) where status in ('live', 'paused');

create table if not exists public.live_broadcast_likes (
  broadcast_id uuid not null references public.live_broadcasts (id) on delete cascade,
  liker text not null check (char_length(liker) between 8 and 80),
  created_at timestamptz not null default now(),
  primary key (broadcast_id, liker)
);

create table if not exists public.news_ticker (
  id uuid primary key default gen_random_uuid(),
  text text not null check (char_length(text) between 3 and 200),
  url text check (url is null or url ~ '^/[A-Za-z0-9/_?=&.%-]*$'),
  tone text not null default 'breaking' check (tone in ('breaking', 'update', 'live')),
  active boolean not null default true,
  expires_at timestamptz,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists news_ticker_active_idx on public.news_ticker (active, created_at desc);
create index if not exists news_ticker_created_by_idx on public.news_ticker (created_by);
create index if not exists live_broadcasts_created_by_idx on public.live_broadcasts (created_by);

alter table public.live_broadcasts enable row level security;
alter table public.live_broadcast_likes enable row level security;
alter table public.news_ticker enable row level security;

revoke all on public.live_broadcasts, public.live_broadcast_likes, public.news_ticker from public, anon, authenticated;
grant select (id, title, summary, status, playback_hls, playback_iframe, max_minutes, likes, started_at, paused_at, ended_at, created_at)
  on public.live_broadcasts to anon, authenticated;
grant select (id, text, url, tone, created_at, expires_at) on public.news_ticker to anon, authenticated;
grant all on public.live_broadcasts, public.live_broadcast_likes, public.news_ticker to service_role;

drop policy if exists live_broadcasts_public_read on public.live_broadcasts;
create policy live_broadcasts_public_read on public.live_broadcasts for select to anon, authenticated
  using (status in ('live', 'paused') or (status = 'ended' and ended_at > now() - interval '7 days'));

drop policy if exists news_ticker_public_read on public.news_ticker;
create policy news_ticker_public_read on public.news_ticker for select to anon, authenticated
  using (active and (expires_at is null or expires_at > now()));

-- Staff with publishing rights manage broadcasts and the ticker (admin uses the staff session).
drop policy if exists live_broadcasts_staff on public.live_broadcasts;
create policy live_broadcasts_staff on public.live_broadcasts for all to authenticated
  using (public.has_capability('article.publish')) with check (public.has_capability('article.publish'));
grant select, insert, update, delete on public.live_broadcasts to authenticated;
drop policy if exists news_ticker_staff on public.news_ticker;
create policy news_ticker_staff on public.news_ticker for all to authenticated
  using (public.has_capability('article.publish')) with check (public.has_capability('article.publish'));
grant select, insert, update, delete on public.news_ticker to authenticated;

drop trigger if exists live_broadcasts_set_updated_at on public.live_broadcasts;
create trigger live_broadcasts_set_updated_at before update on public.live_broadcasts
  for each row execute function public.set_updated_at();

-- One like per phone/account per broadcast. `p_liker` is an opaque install id
-- (guests) — the user id is used instead when signed in. Returns the new total.
create or replace function public.live_like(p_broadcast_id uuid, p_liker text)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_liker text := coalesce(auth.uid()::text, nullif(trim(p_liker), ''));
  v_total integer;
begin
  if v_liker is null or char_length(v_liker) not between 8 and 80 then
    raise exception 'invalid_liker' using errcode = '22023';
  end if;
  if not exists (select 1 from public.live_broadcasts where id = p_broadcast_id and status in ('live', 'paused')) then
    raise exception 'not_on_air' using errcode = 'P0002';
  end if;
  insert into public.live_broadcast_likes (broadcast_id, liker) values (p_broadcast_id, v_liker)
  on conflict do nothing;
  if found then
    update public.live_broadcasts set likes = likes + 1 where id = p_broadcast_id returning likes into v_total;
  else
    select likes into v_total from public.live_broadcasts where id = p_broadcast_id;
  end if;
  return v_total;
end;
$$;
revoke all on function public.live_like(uuid, text) from public;
grant execute on function public.live_like(uuid, text) to anon, authenticated;

-- Realtime: status / likes / ticker changes go out on the public "live-news" topic.
create or replace function public.live_news_broadcast()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_table_name = 'live_broadcasts' then
    if tg_op = 'INSERT' or new.status is distinct from old.status then
      perform realtime.send(jsonb_build_object('id', new.id, 'status', new.status), 'status', 'live-news', false);
    elsif new.likes is distinct from old.likes then
      perform realtime.send(jsonb_build_object('id', new.id, 'likes', new.likes), 'likes', 'live-news', false);
    end if;
  else
    perform realtime.send(jsonb_build_object('changed', true), 'ticker', 'live-news', false);
  end if;
  return coalesce(new, old);
exception when others then
  return coalesce(new, old);
end;
$$;
revoke all on function public.live_news_broadcast() from public, anon, authenticated;

drop trigger if exists live_broadcasts_realtime on public.live_broadcasts;
create trigger live_broadcasts_realtime after insert or update on public.live_broadcasts
  for each row execute function public.live_news_broadcast();
drop trigger if exists news_ticker_realtime on public.news_ticker;
create trigger news_ticker_realtime after insert or update or delete on public.news_ticker
  for each row execute function public.live_news_broadcast();
