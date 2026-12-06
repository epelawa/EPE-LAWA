-- Member social layer + Village Square upgrade.
--
-- Members can follow each other, message each other one-to-one and see each
-- other's public profile; the forum gains reply/mention notifications, thread
-- following, editing, reaction kinds, solved answers, view counts, a trending
-- order and a "following" feed.
--
-- Everything that writes goes through SECURITY DEFINER functions that derive
-- the actor from auth.uid(), respect member_blocks in both directions, apply
-- per-member limits and never trust a client-supplied author.
--
-- Notification delivery: member_notify() writes the in-app row (honouring
-- notification_preferences) and, when the member wants pushes, queues one row
-- in member_push_queue. pg_net pings /api/push/member (throttled, async, after
-- commit) and pg_cron re-pings every minute, so the route only ever delivers
-- rows the database queued.

-- ---------------------------------------------------------------------------
-- 0. Preferences, notification kinds, message setting
-- ---------------------------------------------------------------------------

alter table public.notification_preferences
  add column if not exists in_app_social boolean not null default true,
  add column if not exists push_social boolean not null default false,
  add column if not exists in_app_messages boolean not null default true,
  add column if not exists push_messages boolean not null default true;

-- Forum notifications never existed before this migration, so the old "off"
-- default meant nothing. New rows default to on; rows a member never edited
-- are switched on too, while explicitly saved choices are left alone.
alter table public.notification_preferences alter column in_app_forum set default true;
update public.notification_preferences
  set in_app_forum = true
  where in_app_forum = false and updated_at <= created_at + interval '1 second';

alter table public.notifications drop constraint if exists notifications_kind;
alter table public.notifications add constraint notifications_kind check (kind = any (array[
  'comment_reply', 'forum_reply', 'forum_mention', 'member_follow', 'direct_message',
  'news_published', 'radio_live', 'order_status', 'moderation', 'admin_message'
]::text[]));

create index if not exists notifications_user_kind_resource_idx
  on public.notifications (user_id, kind, resource_id) where read_at is null;

alter table public.profiles
  add column if not exists message_policy text not null default 'everyone';
do $$ begin
  alter table public.profiles add constraint profiles_message_policy_check
    check (message_policy in ('everyone', 'following', 'nobody'));
exception when duplicate_object then null; end $$;
-- message_policy stays private: anon has column-level grants only (not
-- extended here); members read their own through member_profile_card().
revoke select (message_policy) on public.profiles from anon;

-- ---------------------------------------------------------------------------
-- 1. Member push queue (one row per push to one member)
-- ---------------------------------------------------------------------------

create table if not exists public.member_push_queue (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('forum_reply', 'forum_mention', 'member_follow', 'direct_message')),
  title text not null check (char_length(title) between 1 and 140),
  body text not null check (char_length(body) between 1 and 1000),
  url text check (url is null or (url ~ '^/[A-Za-z0-9/_?=&%.-]*$' and url !~ '^//' and length(url) <= 300)),
  status text not null default 'pending' check (status in ('pending', 'sending', 'sent', 'failed', 'skipped')),
  created_at timestamptz not null default now(),
  claimed_at timestamptz,
  finished_at timestamptz
);
create index if not exists member_push_queue_pending_idx on public.member_push_queue (status, created_at);
create index if not exists member_push_queue_user_idx on public.member_push_queue (user_id, kind, created_at desc);
alter table public.member_push_queue enable row level security;
revoke all on public.member_push_queue from anon, authenticated;

create table if not exists public.member_push_state (
  id smallint primary key default 1 check (id = 1),
  last_ping_at timestamptz not null default '-infinity'
);
insert into public.member_push_state (id) values (1) on conflict (id) do nothing;
alter table public.member_push_state enable row level security;
revoke all on public.member_push_state from anon, authenticated;

create or replace function public.member_push_ping(p_force boolean default false)
returns void
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_origin text;
begin
  if not p_force then
    update public.member_push_state set last_ping_at = now()
      where id = 1 and last_ping_at < now() - interval '2 seconds';
    if not found then return; end if;
  end if;
  select site_origin into v_origin from public.push_schedule_settings where id = 1;
  if v_origin is null then return; end if;
  perform net.http_post(
    url := v_origin || '/api/push/member',
    body := '{}'::jsonb,
    headers := '{"content-type":"application/json"}'::jsonb,
    timeout_milliseconds := 5000
  );
exception when others then
  return;
end;
$$;

create or replace function public.member_push_queue_after_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.member_push_ping(false);
  return null;
end;
$$;

drop trigger if exists member_push_queue_ping on public.member_push_queue;
create trigger member_push_queue_ping after insert on public.member_push_queue
  for each statement execute function public.member_push_queue_after_insert();

create or replace function public.member_push_claim()
returns setof public.member_push_queue
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  update public.member_push_queue set status = 'skipped', finished_at = now()
    where status = 'pending' and created_at < now() - interval '30 minutes';
  update public.member_push_queue set status = 'pending', claimed_at = null
    where status = 'sending' and claimed_at < now() - interval '10 minutes';
  return query
  update public.member_push_queue q set status = 'sending', claimed_at = now()
  where q.id in (
    select id from public.member_push_queue
    where status = 'pending'
    order by created_at
    limit 50
    for update skip locked
  )
  returning q.*;
end;
$$;

create or replace function public.member_push_tick()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_pending integer;
begin
  delete from public.member_push_queue
    where status in ('sent', 'failed', 'skipped') and created_at < now() - interval '7 days';
  select count(*) into v_pending from public.member_push_queue where status = 'pending';
  if v_pending > 0 then perform public.member_push_ping(true); end if;
  return v_pending;
end;
$$;

do $$
begin
  -- Guarded like the other cron migrations (local test databases have no pg_cron).
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    if exists (select 1 from cron.job where jobname = 'epe-member-push-tick') then
      perform cron.unschedule('epe-member-push-tick');
    end if;
    perform cron.schedule('epe-member-push-tick', '* * * * *', 'select public.member_push_tick()');
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 2. member_notify: the single place member notifications are created
-- ---------------------------------------------------------------------------

create or replace function public.member_notify(
  p_user_id uuid,
  p_kind text,
  p_title text,
  p_body text,
  p_url text,
  p_resource_type text,
  p_resource_id uuid,
  p_collapse boolean default false
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_group text := case
    when p_kind in ('forum_reply', 'forum_mention') then 'forum'
    when p_kind = 'member_follow' then 'social'
    when p_kind = 'direct_message' then 'messages'
  end;
  v_in_app boolean;
  v_push boolean;
  v_title text := left(btrim(regexp_replace(coalesce(p_title, ''), '\s+', ' ', 'g')), 140);
  v_body text := left(btrim(regexp_replace(coalesce(p_body, ''), '\s+', ' ', 'g')), 1000);
  v_url text := p_url;
  v_existing uuid;
begin
  if p_user_id is null or v_group is null then return; end if;
  if v_title = '' then v_title := 'EPE LAWA'; end if;
  if v_body = '' then v_body := 'Open EPE LAWA to see it.'; end if;
  if v_url is not null and (v_url !~ '^/[A-Za-z0-9/_?=&%.-]*$' or v_url ~ '^//' or length(v_url) > 300) then
    v_url := null;
  end if;
  if not exists (select 1 from public.profiles p where p.user_id = p_user_id and p.deleted_at is null) then return; end if;

  select
    case v_group when 'forum' then np.in_app_forum when 'social' then np.in_app_social else np.in_app_messages end,
    case v_group when 'forum' then np.push_forum when 'social' then np.push_social else np.push_messages end
  into v_in_app, v_push
  from public.notification_preferences np where np.user_id = p_user_id;
  if not found then
    v_in_app := true;
    v_push := v_group = 'messages';
  end if;

  if coalesce(v_in_app, false) then
    if p_collapse and p_resource_id is not null then
      update public.notifications n
        set title = v_title, body = v_body, url = v_url, created_at = now()
        where n.id = (
          select x.id from public.notifications x
          where x.user_id = p_user_id and x.kind = p_kind and x.resource_id = p_resource_id and x.read_at is null
          order by x.created_at desc limit 1
        )
        returning n.id into v_existing;
    end if;
    if v_existing is null then
      insert into public.notifications (user_id, kind, title, body, url, resource_type, resource_id)
        values (p_user_id, p_kind, v_title, v_body, v_url, p_resource_type, p_resource_id);
    end if;
  end if;

  -- At most one push per member per destination per minute (a busy chat or
  -- thread does not buzz the phone for every line).
  if coalesce(v_push, false) and not exists (
    select 1 from public.member_push_queue q
    where q.user_id = p_user_id and q.kind = p_kind and q.url is not distinct from v_url
      and q.created_at > now() - interval '60 seconds'
  ) then
    insert into public.member_push_queue (user_id, kind, title, body, url)
      values (p_user_id, p_kind, v_title, left(v_body, 300), v_url);
  end if;
end;
$$;

create or replace function public.member_display_name(p_user_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select coalesce(nullif(btrim(p.display_name), ''), '@' || p.handle)
       from public.profiles p where p.user_id = p_user_id and p.deleted_at is null),
    'A member'
  );
$$;

create or replace function public.member_blocked_between(p_a uuid, p_b uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.member_blocks b
    where (b.blocker_id = p_a and b.blocked_id = p_b) or (b.blocker_id = p_b and b.blocked_id = p_a)
  );
$$;

-- ---------------------------------------------------------------------------
-- 3. Member follows
-- ---------------------------------------------------------------------------

create table if not exists public.member_follows (
  follower_id uuid not null references auth.users(id) on delete cascade,
  followee_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (follower_id, followee_id),
  constraint member_follows_not_self check (follower_id <> followee_id)
);
create index if not exists member_follows_followee_idx on public.member_follows (followee_id, created_at desc);
create index if not exists member_follows_follower_idx on public.member_follows (follower_id, created_at desc);
alter table public.member_follows enable row level security;
revoke all on public.member_follows from anon, authenticated;
grant select on public.member_follows to authenticated;
drop policy if exists member_follows_select_own on public.member_follows;
create policy member_follows_select_own on public.member_follows for select to authenticated
  using (follower_id = (select auth.uid()) or followee_id = (select auth.uid()));

create or replace function public.member_follow_toggle(p_user_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
begin
  if v_actor is null then
    raise exception using errcode = '42501', message = 'not_authenticated';
  end if;
  if not public.is_member_active() or public.is_member_banned() then
    raise exception using errcode = '22023', message = 'member_profile_required';
  end if;
  if p_user_id is null or p_user_id = v_actor then
    raise exception using errcode = '22023', message = 'cannot_follow_self';
  end if;
  if exists (select 1 from public.member_follows f where f.follower_id = v_actor and f.followee_id = p_user_id) then
    delete from public.member_follows where follower_id = v_actor and followee_id = p_user_id;
    return false;
  end if;
  if not exists (select 1 from public.profiles p where p.user_id = p_user_id and p.deleted_at is null) then
    raise exception using errcode = 'P0002', message = 'member_not_found';
  end if;
  if public.member_blocked_between(v_actor, p_user_id) then
    raise exception using errcode = '42501', message = 'member_blocked';
  end if;
  if (select count(*) from public.member_follows f where f.follower_id = v_actor) >= 2000 then
    raise exception using errcode = '54000', message = 'follow_limit';
  end if;
  if (select count(*) from public.member_follows f where f.follower_id = v_actor and f.created_at > now() - interval '1 hour') >= 100 then
    raise exception using errcode = '54000', message = 'rate_limited';
  end if;
  insert into public.member_follows (follower_id, followee_id) values (v_actor, p_user_id)
    on conflict do nothing;
  return true;
end;
$$;

create or replace function public.member_follows_after_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_handle text;
begin
  select p.handle into v_handle from public.profiles p where p.user_id = new.follower_id and p.deleted_at is null;
  if v_handle is null then return null; end if;
  -- Unfollow/refollow loops notify once a day at most.
  if exists (
    select 1 from public.notifications n
    where n.user_id = new.followee_id and n.kind = 'member_follow' and n.resource_id = new.follower_id
      and n.created_at > now() - interval '1 day'
  ) then return null; end if;
  perform public.member_notify(
    new.followee_id, 'member_follow',
    public.member_display_name(new.follower_id) || ' started following you',
    'Tap to see their profile and follow back.',
    '/members/' || v_handle, 'member', new.follower_id, false
  );
  return null;
exception when others then
  return null;
end;
$$;

drop trigger if exists member_follows_notify on public.member_follows;
create trigger member_follows_notify after insert on public.member_follows
  for each row execute function public.member_follows_after_insert();

-- Blocking someone ends follows in both directions.
create or replace function public.member_blocks_end_follows()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.member_follows
    where (follower_id = new.blocker_id and followee_id = new.blocked_id)
       or (follower_id = new.blocked_id and followee_id = new.blocker_id);
  return null;
end;
$$;

drop trigger if exists member_blocks_end_follows on public.member_blocks;
create trigger member_blocks_end_follows after insert on public.member_blocks
  for each row execute function public.member_blocks_end_follows();

create or replace function public.member_follow_list(
  p_user_id uuid,
  p_direction text default 'followers',
  p_limit integer default 30,
  p_offset integer default 0
)
returns table (
  user_id uuid,
  handle text,
  display_name text,
  avatar_key text,
  verified boolean,
  followed_at timestamptz,
  viewer_follows boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select p.user_id, p.handle, p.display_name, p.avatar_key,
         coalesce(p.is_verified and p.verified_at is not null and p.verified_at <= now(), false),
         f.created_at,
         exists (select 1 from public.member_follows v where v.follower_id = auth.uid() and v.followee_id = p.user_id)
  from public.member_follows f
  join public.profiles p
    on p.user_id = case when p_direction = 'following' then f.followee_id else f.follower_id end
   and p.deleted_at is null
  where (case when p_direction = 'following' then f.follower_id else f.followee_id end) = p_user_id
    and p_direction in ('followers', 'following')
  order by f.created_at desc
  limit least(greatest(coalesce(p_limit, 30), 1), 100)
  offset greatest(coalesce(p_offset, 0), 0);
$$;

-- ---------------------------------------------------------------------------
-- 4. Direct messages (one-to-one)
-- ---------------------------------------------------------------------------

create table if not exists public.dm_conversations (
  id uuid primary key default gen_random_uuid(),
  user_low uuid not null references auth.users(id) on delete cascade,
  user_high uuid not null references auth.users(id) on delete cascade,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  last_message_at timestamptz,
  constraint dm_conversations_ordered check (user_low < user_high),
  constraint dm_conversations_pair unique (user_low, user_high)
);

create table if not exists public.dm_participants (
  conversation_id uuid not null references public.dm_conversations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  last_read_at timestamptz,
  muted boolean not null default false,
  hidden_at timestamptz,
  joined_at timestamptz not null default now(),
  primary key (conversation_id, user_id)
);
create index if not exists dm_participants_user_idx on public.dm_participants (user_id);

create table if not exists public.dm_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.dm_conversations(id) on delete cascade,
  sender_id uuid references auth.users(id) on delete set null,
  body text not null,
  created_at timestamptz not null default now(),
  edited_at timestamptz,
  deleted_at timestamptz,
  constraint dm_messages_body check (
    (deleted_at is null and char_length(btrim(body)) between 1 and 4000)
    or (deleted_at is not null and body = '')
  )
);
create index if not exists dm_messages_conversation_idx on public.dm_messages (conversation_id, created_at desc);
create index if not exists dm_messages_sender_idx on public.dm_messages (sender_id, created_at desc);

alter table public.dm_conversations enable row level security;
alter table public.dm_participants enable row level security;
alter table public.dm_messages enable row level security;
revoke all on public.dm_conversations, public.dm_participants, public.dm_messages from anon, authenticated;
grant select on public.dm_conversations, public.dm_participants, public.dm_messages to authenticated;

create or replace function public.dm_is_participant(p_conversation_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.dm_participants p
    where p.conversation_id = p_conversation_id and p.user_id = auth.uid()
  );
$$;

drop policy if exists dm_conversations_participant_select on public.dm_conversations;
create policy dm_conversations_participant_select on public.dm_conversations for select to authenticated
  using (public.dm_is_participant(id));
drop policy if exists dm_participants_participant_select on public.dm_participants;
create policy dm_participants_participant_select on public.dm_participants for select to authenticated
  using (public.dm_is_participant(conversation_id));
drop policy if exists dm_messages_participant_select on public.dm_messages;
create policy dm_messages_participant_select on public.dm_messages for select to authenticated
  using (public.dm_is_participant(conversation_id));

-- Why the actor may not message p_target; null when allowed. Applies to new
-- conversations (policy 'following' gates starting only) and every send
-- (blocks and 'nobody' stop all messages).
create or replace function public.dm_block_reason(p_target uuid, p_starting boolean)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_target_policy text;
  v_actor_policy text;
begin
  if v_actor is null then return 'sign_in'; end if;
  if p_target is null or p_target = v_actor then return 'self'; end if;
  if not public.is_member_active() then return 'profile_required'; end if;
  if public.is_member_banned() then return 'restricted'; end if;
  select p.message_policy into v_target_policy from public.profiles p where p.user_id = p_target and p.deleted_at is null;
  if v_target_policy is null then return 'unavailable'; end if;
  if public.member_blocked_between(v_actor, p_target) then return 'blocked'; end if;
  select p.message_policy into v_actor_policy from public.profiles p where p.user_id = v_actor;
  if v_target_policy = 'nobody' then return 'messages_off'; end if;
  if v_actor_policy = 'nobody' then return 'your_messages_off'; end if;
  if p_starting and v_target_policy = 'following'
     and not exists (select 1 from public.member_follows f where f.follower_id = p_target and f.followee_id = v_actor) then
    return 'following_only';
  end if;
  return null;
end;
$$;

create or replace function public.dm_open(p_user_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_low uuid;
  v_high uuid;
  v_id uuid;
  v_reason text;
begin
  if v_actor is null then
    raise exception using errcode = '42501', message = 'not_authenticated';
  end if;
  if p_user_id is null or p_user_id = v_actor then
    raise exception using errcode = '22023', message = 'self';
  end if;
  v_low := least(v_actor, p_user_id);
  v_high := greatest(v_actor, p_user_id);
  select c.id into v_id from public.dm_conversations c where c.user_low = v_low and c.user_high = v_high;
  if v_id is not null then
    v_reason := public.dm_block_reason(p_user_id, false);
    if v_reason in ('blocked', 'unavailable', 'profile_required', 'restricted') then
      raise exception using errcode = '42501', message = v_reason;
    end if;
    update public.dm_participants set hidden_at = null where conversation_id = v_id and user_id = v_actor;
    return v_id;
  end if;
  v_reason := public.dm_block_reason(p_user_id, true);
  if v_reason is not null then
    raise exception using errcode = '42501', message = v_reason;
  end if;
  if (select count(*) from public.dm_conversations c where c.created_by = v_actor and c.created_at > now() - interval '1 day') >= 25 then
    raise exception using errcode = '54000', message = 'rate_limited';
  end if;
  insert into public.dm_conversations (user_low, user_high, created_by)
    values (v_low, v_high, v_actor)
    on conflict (user_low, user_high) do update set created_by = public.dm_conversations.created_by
    returning id into v_id;
  insert into public.dm_participants (conversation_id, user_id) values (v_id, v_actor), (v_id, p_user_id)
    on conflict do nothing;
  return v_id;
end;
$$;

create or replace function public.dm_peer(p_conversation_id uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select p.user_id from public.dm_participants p
  where p.conversation_id = p_conversation_id and p.user_id <> auth.uid()
    and public.dm_is_participant(p_conversation_id)
  limit 1;
$$;

create or replace function public.dm_send(p_conversation_id uuid, p_body text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_peer uuid;
  v_body text := btrim(coalesce(p_body, ''));
  v_reason text;
  v_id uuid;
  v_muted boolean;
begin
  if v_actor is null then
    raise exception using errcode = '42501', message = 'not_authenticated';
  end if;
  if not public.dm_is_participant(p_conversation_id) then
    raise exception using errcode = 'P0002', message = 'conversation_not_found';
  end if;
  if char_length(v_body) < 1 or char_length(v_body) > 4000 then
    raise exception using errcode = '22023', message = 'invalid_body';
  end if;
  v_peer := public.dm_peer(p_conversation_id);
  v_reason := public.dm_block_reason(v_peer, false);
  if v_reason is not null then
    raise exception using errcode = '42501', message = v_reason;
  end if;
  if (select count(*) from public.dm_messages m where m.sender_id = v_actor and m.created_at > now() - interval '1 minute') >= 20
     or (select count(*) from public.dm_messages m where m.sender_id = v_actor and m.created_at > now() - interval '1 day') >= 1000 then
    raise exception using errcode = '54000', message = 'rate_limited';
  end if;

  insert into public.dm_messages (conversation_id, sender_id, body) values (p_conversation_id, v_actor, v_body)
    returning id into v_id;
  update public.dm_conversations set last_message_at = now() where id = p_conversation_id;
  update public.dm_participants set hidden_at = null where conversation_id = p_conversation_id;
  update public.dm_participants set last_read_at = now() where conversation_id = p_conversation_id and user_id = v_actor;

  select p.muted into v_muted from public.dm_participants p where p.conversation_id = p_conversation_id and p.user_id = v_peer;
  if not coalesce(v_muted, false) then
    perform public.member_notify(
      v_peer, 'direct_message',
      public.member_display_name(v_actor),
      left(v_body, 300),
      '/messages/' || p_conversation_id::text, 'dm_conversation', p_conversation_id, true
    );
  end if;

  begin
    perform realtime.send(jsonb_build_object('conversation_id', p_conversation_id, 'message_id', v_id), 'message', 'dm:' || p_conversation_id::text, true);
    perform realtime.send(jsonb_build_object('conversation_id', p_conversation_id), 'inbox', 'dm-user:' || v_peer::text, true);
  exception when others then null;
  end;
  return v_id;
end;
$$;

create or replace function public.dm_mark_read(p_conversation_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_peer uuid;
begin
  if v_actor is null or not public.dm_is_participant(p_conversation_id) then return false; end if;
  update public.dm_participants set last_read_at = now()
    where conversation_id = p_conversation_id and user_id = v_actor;
  update public.notifications set read_at = now()
    where user_id = v_actor and kind = 'direct_message' and resource_id = p_conversation_id and read_at is null;
  v_peer := public.dm_peer(p_conversation_id);
  begin
    if v_peer is not null then
      perform realtime.send(jsonb_build_object('conversation_id', p_conversation_id), 'read', 'dm:' || p_conversation_id::text, true);
    end if;
  exception when others then null;
  end;
  return true;
end;
$$;

create or replace function public.dm_message_edit(p_message_id uuid, p_body text)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_body text := btrim(coalesce(p_body, ''));
  v_conversation uuid;
begin
  if v_actor is null then
    raise exception using errcode = '42501', message = 'not_authenticated';
  end if;
  if char_length(v_body) < 1 or char_length(v_body) > 4000 then
    raise exception using errcode = '22023', message = 'invalid_body';
  end if;
  update public.dm_messages m set body = v_body, edited_at = now()
    where m.id = p_message_id and m.sender_id = v_actor and m.deleted_at is null
      and m.created_at > now() - interval '24 hours'
    returning m.conversation_id into v_conversation;
  if v_conversation is null then
    raise exception using errcode = 'P0002', message = 'own_message_not_found';
  end if;
  begin
    perform realtime.send(jsonb_build_object('conversation_id', v_conversation, 'message_id', p_message_id), 'edit', 'dm:' || v_conversation::text, true);
  exception when others then null;
  end;
  return now();
end;
$$;

create or replace function public.dm_message_delete(p_message_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_conversation uuid;
begin
  if v_actor is null then
    raise exception using errcode = '42501', message = 'not_authenticated';
  end if;
  update public.dm_messages m set body = '', deleted_at = now()
    where m.id = p_message_id and m.sender_id = v_actor and m.deleted_at is null
    returning m.conversation_id into v_conversation;
  if v_conversation is null then
    raise exception using errcode = 'P0002', message = 'own_message_not_found';
  end if;
  begin
    perform realtime.send(jsonb_build_object('conversation_id', v_conversation, 'message_id', p_message_id), 'edit', 'dm:' || v_conversation::text, true);
  exception when others then null;
  end;
  return true;
end;
$$;

create or replace function public.dm_conversation_set(p_conversation_id uuid, p_muted boolean default null, p_hidden boolean default null)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not public.dm_is_participant(p_conversation_id) then
    raise exception using errcode = 'P0002', message = 'conversation_not_found';
  end if;
  update public.dm_participants
    set muted = coalesce(p_muted, muted),
        hidden_at = case when p_hidden is null then hidden_at when p_hidden then now() else null end,
        last_read_at = case when p_hidden then now() else last_read_at end
    where conversation_id = p_conversation_id and user_id = auth.uid();
  return true;
end;
$$;

create or replace function public.dm_inbox(p_limit integer default 50)
returns table (
  conversation_id uuid,
  other_id uuid,
  other_handle text,
  other_name text,
  other_avatar_key text,
  other_verified boolean,
  last_message_at timestamptz,
  last_body text,
  last_from_me boolean,
  unread integer,
  muted boolean,
  blocked boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select c.id,
         o.user_id,
         case when op.deleted_at is null then op.handle end,
         case when op.deleted_at is null then coalesce(nullif(btrim(op.display_name), ''), '@' || op.handle) else 'Former member' end,
         case when op.deleted_at is null then op.avatar_key end,
         coalesce(op.deleted_at is null and op.is_verified and op.verified_at is not null and op.verified_at <= now(), false),
         coalesce(c.last_message_at, c.created_at),
         lm.preview,
         coalesce(lm.sender_id = me.user_id, false),
         (select count(*)::int from public.dm_messages m
            where m.conversation_id = c.id and m.sender_id is distinct from me.user_id and m.deleted_at is null
              and m.created_at > coalesce(me.last_read_at, '-infinity'::timestamptz)),
         me.muted,
         exists (select 1 from public.member_blocks b where b.blocker_id = me.user_id and b.blocked_id = o.user_id)
  from public.dm_participants me
  join public.dm_conversations c on c.id = me.conversation_id
  join public.dm_participants o on o.conversation_id = c.id and o.user_id <> me.user_id
  left join public.profiles op on op.user_id = o.user_id
  left join lateral (
    select case when m.deleted_at is not null then 'Message deleted' else left(m.body, 140) end as preview, m.sender_id
    from public.dm_messages m where m.conversation_id = c.id order by m.created_at desc limit 1
  ) lm on true
  where me.user_id = auth.uid()
    and me.hidden_at is null
    and (c.last_message_at is not null or c.created_by = me.user_id)
  order by coalesce(c.last_message_at, c.created_at) desc
  limit least(greatest(coalesce(p_limit, 50), 1), 100);
$$;

create or replace function public.dm_unread_total()
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::int from public.dm_participants me
  where me.user_id = auth.uid()
    and exists (
      select 1 from public.dm_messages m
      where m.conversation_id = me.conversation_id and m.sender_id is distinct from me.user_id and m.deleted_at is null
        and m.created_at > coalesce(me.last_read_at, '-infinity'::timestamptz)
    );
$$;

create or replace function public.dm_conversation_info(p_conversation_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_peer uuid;
  v_profile record;
  v_me record;
  v_peer_read timestamptz;
begin
  if auth.uid() is null or not public.dm_is_participant(p_conversation_id) then return null; end if;
  v_peer := public.dm_peer(p_conversation_id);
  select p.user_id, p.handle, p.display_name, p.avatar_key, p.is_verified, p.verified_at, p.deleted_at
    into v_profile from public.profiles p where p.user_id = v_peer;
  select dp.muted, dp.last_read_at into v_me from public.dm_participants dp
    where dp.conversation_id = p_conversation_id and dp.user_id = auth.uid();
  select dp.last_read_at into v_peer_read from public.dm_participants dp
    where dp.conversation_id = p_conversation_id and dp.user_id = v_peer;
  return jsonb_build_object(
    'id', p_conversation_id,
    'peer', jsonb_build_object(
      'user_id', v_peer,
      'handle', case when v_profile.deleted_at is null then v_profile.handle end,
      'display_name', case when v_profile.deleted_at is null then coalesce(nullif(btrim(v_profile.display_name), ''), '@' || v_profile.handle) else 'Former member' end,
      'avatar_key', case when v_profile.deleted_at is null then v_profile.avatar_key end,
      'verified', coalesce(v_profile.deleted_at is null and v_profile.is_verified and v_profile.verified_at is not null and v_profile.verified_at <= now(), false)
    ),
    'peer_last_read_at', v_peer_read,
    'muted', coalesce(v_me.muted, false),
    'blocked_by_me', exists (select 1 from public.member_blocks b where b.blocker_id = auth.uid() and b.blocked_id = v_peer),
    'send_block', public.dm_block_reason(v_peer, false)
  );
end;
$$;

create or replace function public.member_message_policy_set(p_policy text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception using errcode = '42501', message = 'not_authenticated';
  end if;
  if p_policy not in ('everyone', 'following', 'nobody') then
    raise exception using errcode = '22023', message = 'invalid_policy';
  end if;
  update public.profiles set message_policy = p_policy where user_id = auth.uid() and deleted_at is null;
  if not found then
    raise exception using errcode = '22023', message = 'member_profile_required';
  end if;
  return p_policy;
end;
$$;

-- Private realtime channels: a member hears only their own inbox topic and
-- the conversations they belong to. Broadcast payloads carry ids only; the
-- client re-reads rows through RLS.
create or replace function public.dm_realtime_topic_allowed(p_topic text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null or p_topic is null then return false; end if;
  if p_topic = 'dm-user:' || v_uid::text then return true; end if;
  if p_topic ~ '^dm:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return public.dm_is_participant(substring(p_topic from 4)::uuid);
  end if;
  return false;
end;
$$;

do $$
begin
  drop policy if exists epe_dm_private_receive on realtime.messages;
  create policy epe_dm_private_receive on realtime.messages for select to authenticated
    using (public.dm_realtime_topic_allowed((select realtime.topic())));
exception when others then
  raise notice 'realtime policy not created: %', sqlerrm;
end $$;

-- ---------------------------------------------------------------------------
-- 5. Public member profile card
-- ---------------------------------------------------------------------------

create or replace function public.member_profile_card(p_handle text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  p public.profiles%rowtype;
begin
  select * into p from public.profiles x where x.handle = lower(btrim(coalesce(p_handle, ''))) and x.deleted_at is null;
  if not found then return null; end if;
  return jsonb_build_object(
    'user_id', p.user_id,
    'handle', p.handle,
    'display_name', p.display_name,
    'avatar_key', p.avatar_key,
    'bio', p.bio,
    'verified', coalesce(p.is_verified and p.verified_at is not null and p.verified_at <= now(), false),
    'joined_at', p.created_at,
    'followers', (select count(*) from public.member_follows f join public.profiles q on q.user_id = f.follower_id and q.deleted_at is null where f.followee_id = p.user_id),
    'following', (select count(*) from public.member_follows f join public.profiles q on q.user_id = f.followee_id and q.deleted_at is null where f.follower_id = p.user_id),
    'threads', (select count(*) from public.forum_threads t where t.author_id = p.user_id and t.state in ('open', 'locked') and t.deleted_at is null),
    'posts', (select count(*) from public.forum_posts fp join public.forum_threads t on t.id = fp.thread_id
                where fp.author_id = p.user_id and fp.state = 'visible' and t.state in ('open', 'locked') and t.deleted_at is null),
    'answers', (select count(*) from public.forum_threads t join public.forum_posts fp on fp.id = t.solved_post_id
                where fp.author_id = p.user_id and t.deleted_at is null and t.state in ('open', 'locked')),
    'is_self', v_uid is not null and v_uid = p.user_id,
    'viewer_follows', v_uid is not null and exists (select 1 from public.member_follows f where f.follower_id = v_uid and f.followee_id = p.user_id),
    'follows_viewer', v_uid is not null and exists (select 1 from public.member_follows f where f.follower_id = p.user_id and f.followee_id = v_uid),
    'viewer_blocked', v_uid is not null and exists (select 1 from public.member_blocks b where b.blocker_id = v_uid and b.blocked_id = p.user_id),
    'message_block', case when v_uid is null then 'sign_in' when v_uid = p.user_id then 'self' else public.dm_block_reason(p.user_id, true) end,
    'message_policy', case when v_uid = p.user_id then p.message_policy end
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. Forum: thread follows, reply + mention notifications
-- ---------------------------------------------------------------------------

create table if not exists public.forum_thread_follows (
  user_id uuid not null references auth.users(id) on delete cascade,
  thread_id uuid not null references public.forum_threads(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, thread_id)
);
create index if not exists forum_thread_follows_thread_idx on public.forum_thread_follows (thread_id);
alter table public.forum_thread_follows enable row level security;
revoke all on public.forum_thread_follows from anon, authenticated;
grant select on public.forum_thread_follows to authenticated;
drop policy if exists forum_thread_follows_own_select on public.forum_thread_follows;
create policy forum_thread_follows_own_select on public.forum_thread_follows for select to authenticated
  using (user_id = (select auth.uid()));

-- Everyone who started or joined a discussion follows it (they can mute it).
insert into public.forum_thread_follows (user_id, thread_id)
select distinct fp.author_id, fp.thread_id
from public.forum_posts fp
join public.forum_threads t on t.id = fp.thread_id
join auth.users u on u.id = fp.author_id
where fp.author_id is not null and fp.state = 'visible' and t.deleted_at is null
on conflict do nothing;

create or replace function public.forum_thread_follow_set(p_thread_id uuid, p_follow boolean)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
begin
  if v_actor is null then
    raise exception using errcode = '42501', message = 'not_authenticated';
  end if;
  if not public.is_member_active() then
    raise exception using errcode = '22023', message = 'member_profile_required';
  end if;
  if not coalesce(p_follow, false) then
    delete from public.forum_thread_follows where user_id = v_actor and thread_id = p_thread_id;
    return false;
  end if;
  if not exists (select 1 from public.forum_threads t where t.id = p_thread_id and t.state in ('open', 'locked') and t.deleted_at is null) then
    raise exception using errcode = 'P0002', message = 'thread_not_available';
  end if;
  if (select count(*) from public.forum_thread_follows f where f.user_id = v_actor) >= 5000 then
    raise exception using errcode = '54000', message = 'follow_limit';
  end if;
  insert into public.forum_thread_follows (user_id, thread_id) values (v_actor, p_thread_id) on conflict do nothing;
  return true;
end;
$$;

create or replace function public.forum_post_social_fanout()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_thread record;
  v_name text;
  v_snippet text;
  v_url text;
  v_mentioned uuid[] := '{}';
  r record;
begin
  if new.state <> 'visible' or new.deleted_at is not null or new.author_id is null then return null; end if;
  select t.id, t.slug, t.title into v_thread from public.forum_threads t where t.id = new.thread_id and t.deleted_at is null;
  if not found then return null; end if;

  insert into public.forum_thread_follows (user_id, thread_id) values (new.author_id, new.thread_id) on conflict do nothing;

  v_name := public.member_display_name(new.author_id);
  -- Quoted lines ("> …") are not repeated in the notification text.
  v_snippet := left(btrim(regexp_replace(regexp_replace(new.body, '(^|\n)>[^\n]*', '', 'g'), '\s+', ' ', 'g')), 180);
  if v_snippet = '' then v_snippet := left(btrim(regexp_replace(new.body, '\s+', ' ', 'g')), 180); end if;
  v_url := '/forum/thread/' || v_thread.slug;

  for r in
    select p.user_id
    from (
      select distinct lower(m[1]) as handle
      from regexp_matches(new.body, '(?:^|[^A-Za-z0-9_@])@([A-Za-z0-9_]{3,24})', 'g') as m
      limit 20
    ) x
    join public.profiles p on p.handle = x.handle and p.deleted_at is null
    where p.user_id <> new.author_id
      and not public.member_blocked_between(p.user_id, new.author_id)
    limit 10
  loop
    perform public.member_notify(r.user_id, 'forum_mention', v_name || ' mentioned you',
      v_thread.title || ': ' || v_snippet, v_url, 'forum_post', new.id, false);
    v_mentioned := v_mentioned || r.user_id;
  end loop;

  for r in
    select f.user_id
    from public.forum_thread_follows f
    where f.thread_id = new.thread_id
      and f.user_id <> new.author_id
      and not (f.user_id = any (v_mentioned))
      and not exists (select 1 from public.member_blocks b where b.blocker_id = f.user_id and b.blocked_id = new.author_id)
    limit 500
  loop
    perform public.member_notify(r.user_id, 'forum_reply', 'New reply: ' || v_thread.title,
      v_name || ': ' || v_snippet, v_url, 'forum_thread', new.thread_id, true);
  end loop;
  return null;
exception when others then
  -- A notification problem must never stop a post.
  return null;
end;
$$;

drop trigger if exists forum_posts_social_fanout on public.forum_posts;
create trigger forum_posts_social_fanout after insert on public.forum_posts
  for each row execute function public.forum_post_social_fanout();

-- ---------------------------------------------------------------------------
-- 7. Forum: edit own post (24 h window, revisions kept for moderators)
-- ---------------------------------------------------------------------------

alter table public.forum_posts add column if not exists edited_at timestamptz;
grant select (edited_at) on public.forum_posts to anon, authenticated;

create table if not exists public.forum_post_revisions (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.forum_posts(id) on delete cascade,
  editor_id uuid references auth.users(id) on delete set null,
  previous_body text not null,
  created_at timestamptz not null default now()
);
create index if not exists forum_post_revisions_post_idx on public.forum_post_revisions (post_id, created_at desc);
create index if not exists forum_post_revisions_editor_idx on public.forum_post_revisions (editor_id, created_at desc);
alter table public.forum_post_revisions enable row level security;
revoke all on public.forum_post_revisions from anon, authenticated;
grant select on public.forum_post_revisions to authenticated;
drop policy if exists forum_post_revisions_staff_select on public.forum_post_revisions;
create policy forum_post_revisions_staff_select on public.forum_post_revisions for select to authenticated
  using (public.has_capability('moderation.review'));

create or replace function public.forum_member_post_edit(p_post_id uuid, p_body text)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_body text := btrim(coalesce(p_body, ''));
  v_post record;
begin
  if v_actor is null then
    raise exception using errcode = '42501', message = 'not_authenticated';
  end if;
  if not public.is_member_active() or public.is_member_banned() then
    raise exception using errcode = '22023', message = 'member_profile_required';
  end if;
  if char_length(v_body) < 1 or char_length(v_body) > 20000 then
    raise exception using errcode = '22023', message = 'invalid_body';
  end if;
  select fp.id, fp.body, fp.created_at, fp.edited_at, t.state as thread_state
    into v_post
    from public.forum_posts fp join public.forum_threads t on t.id = fp.thread_id
    where fp.id = p_post_id and fp.author_id = v_actor and fp.state = 'visible' and fp.deleted_at is null and t.deleted_at is null
    for update of fp;
  if not found then
    raise exception using errcode = 'P0002', message = 'own_post_not_found';
  end if;
  if v_post.thread_state <> 'open' then
    raise exception using errcode = '22023', message = 'thread_locked';
  end if;
  if v_post.created_at < now() - interval '24 hours' then
    raise exception using errcode = '22023', message = 'edit_window_closed';
  end if;
  if v_body = v_post.body then return v_post.edited_at; end if;
  if (select count(*) from public.forum_post_revisions r where r.editor_id = v_actor and r.created_at > now() - interval '10 minutes') >= 20 then
    raise exception using errcode = '54000', message = 'rate_limited';
  end if;
  insert into public.forum_post_revisions (post_id, editor_id, previous_body) values (p_post_id, v_actor, v_post.body);
  update public.forum_posts set body = v_body, edited_at = now() where id = p_post_id;
  return now();
end;
$$;

-- ---------------------------------------------------------------------------
-- 8. Forum: reaction kinds (one reaction per member per post)
-- ---------------------------------------------------------------------------

alter table public.forum_reactions drop constraint if exists forum_reactions_kind_check;
alter table public.forum_reactions add constraint forum_reactions_kind_check
  check (kind in ('support', 'love', 'laugh', 'insightful', 'sad', 'thanks'));

create or replace function public.forum_post_reaction_summary(p_post_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'post_id', p_post_id,
    'counts', coalesce((select jsonb_object_agg(k.kind, k.n) from (
                select r.kind, count(*)::int as n from public.forum_reactions r where r.post_id = p_post_id group by r.kind
              ) k), '{}'::jsonb),
    'mine', (select r.kind from public.forum_reactions r where r.post_id = p_post_id and r.user_id = auth.uid() limit 1)
  );
$$;

create or replace function public.forum_react_set(p_post_id uuid, p_kind text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_previous text;
begin
  if v_actor is null then
    raise exception using errcode = '42501', message = 'not_authenticated';
  end if;
  if not public.is_member_active() or public.is_member_banned() then
    raise exception using errcode = '22023', message = 'member_profile_required';
  end if;
  if p_kind is not null and p_kind not in ('support', 'love', 'laugh', 'insightful', 'sad', 'thanks') then
    raise exception using errcode = '22023', message = 'invalid_kind';
  end if;
  if not exists (
    select 1 from public.forum_posts fp join public.forum_threads t on t.id = fp.thread_id
    where fp.id = p_post_id and fp.state = 'visible' and fp.deleted_at is null and t.state in ('open', 'locked') and t.deleted_at is null
  ) then
    raise exception using errcode = '22023', message = 'post_not_available';
  end if;
  select r.kind into v_previous from public.forum_reactions r where r.post_id = p_post_id and r.user_id = v_actor limit 1;
  delete from public.forum_reactions where post_id = p_post_id and user_id = v_actor;
  if p_kind is not null and v_previous is distinct from p_kind then
    insert into public.forum_reactions (post_id, user_id, kind) values (p_post_id, v_actor, p_kind);
  end if;
  return public.forum_post_reaction_summary(p_post_id);
end;
$$;

-- The original one-tap "support" toggle keeps working and now also follows
-- the one-reaction-per-member rule.
create or replace function public.forum_react_toggle(p_post_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_count integer := 0;
begin
  if v_actor is null then
    raise exception using errcode = '42501', message = 'not_authenticated';
  end if;
  if not public.is_member_active() or public.is_member_banned() then
    raise exception using errcode = '22023', message = 'member_profile_required';
  end if;
  if not exists (select 1 from public.forum_posts p where p.id = p_post_id and p.deleted_at is null) then
    raise exception using errcode = '22023', message = 'post_not_available';
  end if;
  if exists (select 1 from public.forum_reactions where post_id = p_post_id and user_id = v_actor and kind = 'support') then
    delete from public.forum_reactions where post_id = p_post_id and user_id = v_actor;
  else
    delete from public.forum_reactions where post_id = p_post_id and user_id = v_actor;
    insert into public.forum_reactions (post_id, user_id, kind) values (p_post_id, v_actor, 'support');
  end if;
  select count(*) into v_count from public.forum_reactions where post_id = p_post_id;
  return v_count;
end;
$$;

create or replace function public.forum_reaction_breakdown(p_post_ids jsonb)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with ids as (
    select distinct x::uuid as id
    from jsonb_array_elements_text(case when jsonb_typeof(p_post_ids) = 'array' then p_post_ids else '[]'::jsonb end) as x
    where x ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    limit 200
  ), visible as (
    select fp.id from ids
    join public.forum_posts fp on fp.id = ids.id and fp.deleted_at is null
    join public.forum_threads t on t.id = fp.thread_id and t.state in ('open', 'locked') and t.deleted_at is null
  )
  select coalesce(jsonb_agg(public.forum_post_reaction_summary(v.id)), '[]'::jsonb) from visible v;
$$;

-- ---------------------------------------------------------------------------
-- 9. Forum: solved / best answer
-- ---------------------------------------------------------------------------

alter table public.forum_threads
  add column if not exists solved_post_id uuid references public.forum_posts(id) on delete set null,
  add column if not exists solved_at timestamptz;
grant select (solved_post_id, solved_at) on public.forum_threads to anon, authenticated;

create or replace function public.forum_thread_mark_solved(p_thread_id uuid, p_post_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_thread record;
  v_post_author uuid;
begin
  if v_actor is null then
    raise exception using errcode = '42501', message = 'not_authenticated';
  end if;
  select t.id, t.slug, t.title, t.author_id, t.state into v_thread
    from public.forum_threads t where t.id = p_thread_id and t.deleted_at is null and t.state in ('open', 'locked');
  if not found then
    raise exception using errcode = 'P0002', message = 'thread_not_available';
  end if;
  if v_thread.author_id is distinct from v_actor and not public.has_capability('moderation.review') then
    raise exception using errcode = '42501', message = 'not_allowed';
  end if;
  if p_post_id is null then
    update public.forum_threads set solved_post_id = null, solved_at = null where id = p_thread_id;
    return false;
  end if;
  select fp.author_id into v_post_author from public.forum_posts fp
    where fp.id = p_post_id and fp.thread_id = p_thread_id and fp.state = 'visible' and fp.deleted_at is null;
  if not found then
    raise exception using errcode = 'P0002', message = 'post_not_available';
  end if;
  update public.forum_threads set solved_post_id = p_post_id, solved_at = now() where id = p_thread_id;
  if v_post_author is not null and v_post_author <> v_actor then
    perform public.member_notify(v_post_author, 'forum_reply', 'Your reply was marked as the answer',
      v_thread.title, '/forum/thread/' || v_thread.slug, 'forum_thread', p_thread_id, false);
  end if;
  return true;
end;
$$;

-- ---------------------------------------------------------------------------
-- 10. Forum: member view counts, trending order, following feed
-- ---------------------------------------------------------------------------

create index if not exists forum_thread_reads_thread_idx on public.forum_thread_reads (thread_id, last_read_at desc);

create or replace function public.forum_thread_view_counts(p_thread_ids jsonb)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with ids as (
    select distinct x::uuid as id
    from jsonb_array_elements_text(case when jsonb_typeof(p_thread_ids) = 'array' then p_thread_ids else '[]'::jsonb end) as x
    where x ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    limit 100
  )
  select coalesce(jsonb_agg(jsonb_build_object('thread_id', ids.id, 'views',
           (select count(*)::int from public.forum_thread_reads r where r.thread_id = ids.id))), '[]'::jsonb)
  from ids
  join public.forum_threads t on t.id = ids.id and t.state in ('open', 'locked') and t.deleted_at is null;
$$;

create or replace function public.forum_trending_threads(p_limit integer default 15, p_offset integer default 0, p_category_id uuid default null)
returns table (thread_id uuid, score double precision)
language sql
stable
security definer
set search_path = ''
as $$
  select t.id,
    (
      3.0 * (select count(*) from public.forum_posts p where p.thread_id = t.id and p.state = 'visible' and p.created_at > now() - interval '72 hours')
      + 1.0 * (select count(*) from public.forum_reactions r join public.forum_posts p on p.id = r.post_id where p.thread_id = t.id and r.created_at > now() - interval '72 hours')
      + 0.5 * (select count(*) from public.forum_thread_reads rd where rd.thread_id = t.id and rd.last_read_at > now() - interval '72 hours')
      + 1.0
    ) / power(extract(epoch from (now() - coalesce(t.last_activity_at, t.created_at))) / 3600.0 + 2.0, 1.3) as score
  from public.forum_threads t
  where t.state in ('open', 'locked') and t.deleted_at is null
    and (p_category_id is null or t.category_id = p_category_id)
    and coalesce(t.last_activity_at, t.created_at) > now() - interval '30 days'
  order by score desc, t.last_activity_at desc nulls last, t.id desc
  limit least(greatest(coalesce(p_limit, 15), 1), 50)
  offset greatest(coalesce(p_offset, 0), 0);
$$;

create or replace function public.forum_following_threads(p_limit integer default 15, p_offset integer default 0)
returns table (thread_id uuid, reason text)
language sql
stable
security definer
set search_path = ''
as $$
  select t.id,
    case
      when exists (select 1 from public.member_follows mf where mf.follower_id = auth.uid() and mf.followee_id = t.author_id) then 'member_started'
      when exists (select 1 from public.forum_thread_follows f where f.thread_id = t.id and f.user_id = auth.uid()) then 'thread'
      else 'member_replied'
    end
  from public.forum_threads t
  where auth.uid() is not null
    and t.state in ('open', 'locked') and t.deleted_at is null
    and (
      exists (select 1 from public.forum_thread_follows f where f.thread_id = t.id and f.user_id = auth.uid())
      or exists (select 1 from public.member_follows mf where mf.follower_id = auth.uid() and mf.followee_id = t.author_id)
      or exists (
        select 1 from public.forum_posts p
        join public.member_follows mf on mf.followee_id = p.author_id and mf.follower_id = auth.uid()
        where p.thread_id = t.id and p.state = 'visible' and p.created_at > now() - interval '14 days'
      )
    )
    and not exists (select 1 from public.member_blocks b where b.blocker_id = auth.uid() and b.blocked_id = t.author_id)
  order by t.last_activity_at desc nulls last, t.id desc
  limit least(greatest(coalesce(p_limit, 15), 1), 50)
  offset greatest(coalesce(p_offset, 0), 0);
$$;

-- ---------------------------------------------------------------------------
-- 11. Execute grants (functions default to PUBLIC execute; tighten)
-- ---------------------------------------------------------------------------

revoke all on function public.member_push_ping(boolean) from public, anon, authenticated;
revoke all on function public.member_push_queue_after_insert() from public, anon, authenticated;
revoke all on function public.member_push_claim() from public, anon, authenticated;
revoke all on function public.member_push_tick() from public, anon, authenticated;
revoke all on function public.member_notify(uuid, text, text, text, text, text, uuid, boolean) from public, anon, authenticated;
revoke all on function public.member_follows_after_insert() from public, anon, authenticated;
revoke all on function public.member_blocks_end_follows() from public, anon, authenticated;
revoke all on function public.forum_post_social_fanout() from public, anon, authenticated;
revoke all on function public.member_blocked_between(uuid, uuid) from public, anon, authenticated;
revoke all on function public.member_display_name(uuid) from public, anon, authenticated;
revoke all on function public.dm_peer(uuid) from public, anon, authenticated;
grant execute on function public.member_push_claim() to service_role;

revoke all on function public.member_follow_toggle(uuid) from public, anon;
revoke all on function public.dm_is_participant(uuid) from public, anon;
revoke all on function public.dm_block_reason(uuid, boolean) from public, anon;
revoke all on function public.dm_open(uuid) from public, anon;
revoke all on function public.dm_send(uuid, text) from public, anon;
revoke all on function public.dm_mark_read(uuid) from public, anon;
revoke all on function public.dm_message_edit(uuid, text) from public, anon;
revoke all on function public.dm_message_delete(uuid) from public, anon;
revoke all on function public.dm_conversation_set(uuid, boolean, boolean) from public, anon;
revoke all on function public.dm_inbox(integer) from public, anon;
revoke all on function public.dm_unread_total() from public, anon;
revoke all on function public.dm_conversation_info(uuid) from public, anon;
revoke all on function public.dm_realtime_topic_allowed(text) from public, anon;
revoke all on function public.member_message_policy_set(text) from public, anon;
revoke all on function public.forum_thread_follow_set(uuid, boolean) from public, anon;
revoke all on function public.forum_member_post_edit(uuid, text) from public, anon;
revoke all on function public.forum_react_set(uuid, text) from public, anon;
revoke all on function public.forum_thread_mark_solved(uuid, uuid) from public, anon;
revoke all on function public.forum_following_threads(integer, integer) from public, anon;
grant execute on function
  public.member_follow_toggle(uuid),
  public.dm_is_participant(uuid),
  public.dm_block_reason(uuid, boolean),
  public.dm_open(uuid),
  public.dm_send(uuid, text),
  public.dm_mark_read(uuid),
  public.dm_message_edit(uuid, text),
  public.dm_message_delete(uuid),
  public.dm_conversation_set(uuid, boolean, boolean),
  public.dm_inbox(integer),
  public.dm_unread_total(),
  public.dm_conversation_info(uuid),
  public.dm_realtime_topic_allowed(text),
  public.member_message_policy_set(text),
  public.forum_thread_follow_set(uuid, boolean),
  public.forum_member_post_edit(uuid, text),
  public.forum_react_set(uuid, text),
  public.forum_thread_mark_solved(uuid, uuid),
  public.forum_following_threads(integer, integer)
to authenticated;

grant execute on function
  public.member_profile_card(text),
  public.member_follow_list(uuid, text, integer, integer),
  public.forum_post_reaction_summary(uuid),
  public.forum_reaction_breakdown(jsonb),
  public.forum_thread_view_counts(jsonb),
  public.forum_trending_threads(integer, integer, uuid)
to anon, authenticated;
