-- Review fixes for member_social_and_forum_upgrade (CodeRabbit on PR #397).
--
-- 1. Push queue: smaller claims with a short lease (the route runs at most 60 s);
--    the minute tick also wakes the worker for abandoned claims, not only for
--    pending rows.
-- 2. Private messages:
--    - notifications and pushes never carry the message text ("Sent you a
--      message"), so an edit or delete leaves no old copy behind and a shared
--      lock screen shows no private text;
--    - "People I follow" applies until the first message is sent, even if the
--      empty conversation was opened while the member accepted everyone;
--    - dm_mark_read marks read only up to the newest message the reader has
--      actually loaded (p_through), so a message that arrives in between stays
--      unread and gets no "Seen";
--    - message times use clock_timestamp() (the insert moment, not the start of
--      the transaction), so a slow send cannot land behind a read cursor;
--    - a blocked pair cannot edit old messages either.
-- 3. Reactions: one reaction per member and post is enforced by a unique index,
--    and both reaction RPCs take a per-member, per-post lock, so two quick taps
--    cannot leave two reactions.

-- ---------------------------------------------------------------------------
-- 1. Push queue
-- ---------------------------------------------------------------------------

drop function if exists public.member_push_claim();

create or replace function public.member_push_claim(p_limit integer default 10)
returns setof public.member_push_queue
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  update public.member_push_queue set status = 'skipped', finished_at = now()
    where status = 'pending' and created_at < now() - interval '30 minutes';
  -- A worker that stopped mid-batch: give its rows back after the lease (the
  -- route never runs longer than 60 seconds).
  update public.member_push_queue set status = 'pending', claimed_at = null
    where status = 'sending' and claimed_at < now() - interval '2 minutes';
  return query
  update public.member_push_queue q set status = 'sending', claimed_at = now()
  where q.id in (
    select id from public.member_push_queue
    where status = 'pending'
    order by created_at
    limit greatest(1, least(coalesce(p_limit, 10), 25))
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
  v_waiting integer;
begin
  delete from public.member_push_queue
    where status in ('sent', 'failed', 'skipped') and created_at < now() - interval '7 days';
  -- Pending rows, plus claims whose lease ran out (the claim call resets them).
  select count(*) into v_waiting from public.member_push_queue
    where status = 'pending'
       or (status = 'sending' and claimed_at < now() - interval '2 minutes');
  if v_waiting > 0 then perform public.member_push_ping(true); end if;
  return v_waiting;
end;
$$;

revoke all on function public.member_push_claim(integer) from public, anon, authenticated;
grant execute on function public.member_push_claim(integer) to service_role;
revoke all on function public.member_push_tick() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Private messages
-- ---------------------------------------------------------------------------

create or replace function public.dm_has_messages(p_conversation_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.dm_messages m where m.conversation_id = p_conversation_id);
$$;
revoke all on function public.dm_has_messages(uuid) from public, anon, authenticated;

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
  v_at timestamptz := clock_timestamp();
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
  -- Until the first message, the recipient's "who can message me first" rule applies.
  v_reason := public.dm_block_reason(v_peer, not public.dm_has_messages(p_conversation_id));
  if v_reason is not null then
    raise exception using errcode = '42501', message = v_reason;
  end if;
  if (select count(*) from public.dm_messages m where m.sender_id = v_actor and m.created_at > now() - interval '1 minute') >= 20
     or (select count(*) from public.dm_messages m where m.sender_id = v_actor and m.created_at > now() - interval '1 day') >= 1000 then
    raise exception using errcode = '54000', message = 'rate_limited';
  end if;

  insert into public.dm_messages (conversation_id, sender_id, body, created_at) values (p_conversation_id, v_actor, v_body, v_at)
    returning id into v_id;
  update public.dm_conversations set last_message_at = v_at where id = p_conversation_id;
  update public.dm_participants set hidden_at = null where conversation_id = p_conversation_id;
  update public.dm_participants set last_read_at = greatest(coalesce(last_read_at, '-infinity'::timestamptz), v_at)
    where conversation_id = p_conversation_id and user_id = v_actor;

  select p.muted into v_muted from public.dm_participants p where p.conversation_id = p_conversation_id and p.user_id = v_peer;
  if not coalesce(v_muted, false) then
    -- No message text in notifications or pushes: private text stays in dm_messages only.
    perform public.member_notify(
      v_peer, 'direct_message',
      public.member_display_name(v_actor),
      'Sent you a message',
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

-- Earlier notifications may still hold message text: replace it.
update public.notifications set body = 'Sent you a message'
  where kind = 'direct_message' and body <> 'Sent you a message';
update public.member_push_queue set body = 'Sent you a message'
  where kind = 'direct_message' and body <> 'Sent you a message';

drop function if exists public.dm_mark_read(uuid);

create or replace function public.dm_mark_read(p_conversation_id uuid, p_through uuid default null)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_peer uuid;
  v_cursor timestamptz;
  v_moved boolean := false;
begin
  if v_actor is null or not public.dm_is_participant(p_conversation_id) then return false; end if;
  -- The newest message the reader has loaded. Without one (older clients),
  -- the newest message that exists right now.
  if p_through is not null then
    select m.created_at into v_cursor from public.dm_messages m
      where m.id = p_through and m.conversation_id = p_conversation_id;
    if v_cursor is null then return false; end if;
  else
    select max(m.created_at) into v_cursor from public.dm_messages m where m.conversation_id = p_conversation_id;
    if v_cursor is null then return true; end if;
  end if;

  update public.dm_participants set last_read_at = v_cursor
    where conversation_id = p_conversation_id and user_id = v_actor
      and (last_read_at is null or last_read_at < v_cursor);
  v_moved := found;
  -- Only the alert for messages up to the cursor; a newer message keeps its alert.
  update public.notifications set read_at = now()
    where user_id = v_actor and kind = 'direct_message' and resource_id = p_conversation_id
      and read_at is null and created_at <= v_cursor;
  v_peer := public.dm_peer(p_conversation_id);
  begin
    if v_moved and v_peer is not null then
      perform realtime.send(jsonb_build_object('conversation_id', p_conversation_id), 'read', 'dm:' || p_conversation_id::text, true);
    end if;
  exception when others then null;
  end;
  return true;
end;
$$;

revoke all on function public.dm_mark_read(uuid, uuid) from public, anon;
grant execute on function public.dm_mark_read(uuid, uuid) to authenticated;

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
  v_peer uuid;
begin
  if v_actor is null then
    raise exception using errcode = '42501', message = 'not_authenticated';
  end if;
  if char_length(v_body) < 1 or char_length(v_body) > 4000 then
    raise exception using errcode = '22023', message = 'invalid_body';
  end if;
  select m.conversation_id into v_conversation from public.dm_messages m
    where m.id = p_message_id and m.sender_id = v_actor and m.deleted_at is null
      and m.created_at > now() - interval '24 hours';
  if v_conversation is null then
    raise exception using errcode = 'P0002', message = 'own_message_not_found';
  end if;
  -- A block in either direction also stops edits (deleting stays allowed).
  v_peer := public.dm_peer(v_conversation);
  if v_peer is not null and public.member_blocked_between(v_actor, v_peer) then
    raise exception using errcode = '42501', message = 'blocked';
  end if;
  update public.dm_messages m set body = v_body, edited_at = now() where m.id = p_message_id;
  begin
    perform realtime.send(jsonb_build_object('conversation_id', v_conversation, 'message_id', p_message_id), 'edit', 'dm:' || v_conversation::text, true);
  exception when others then null;
  end;
  return now();
end;
$$;

-- The conversation screen shows the same rule dm_send applies.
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
    -- Same rule dm_send applies: "who can message me first" counts until the first message.
    'send_block', public.dm_block_reason(v_peer, not public.dm_has_messages(p_conversation_id))
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. Reactions: one per member and post
-- ---------------------------------------------------------------------------

create unique index if not exists forum_reactions_one_per_member on public.forum_reactions (post_id, user_id);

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
  -- Serialise this member's taps on this post.
  perform pg_advisory_xact_lock(hashtextextended('forum_react:' || p_post_id::text || ':' || v_actor::text, 0));
  select r.kind into v_previous from public.forum_reactions r where r.post_id = p_post_id and r.user_id = v_actor;
  if p_kind is null or v_previous is not distinct from p_kind then
    delete from public.forum_reactions where post_id = p_post_id and user_id = v_actor;
  else
    insert into public.forum_reactions (post_id, user_id, kind) values (p_post_id, v_actor, p_kind)
      on conflict (post_id, user_id) do update set kind = excluded.kind, created_at = now();
  end if;
  return public.forum_post_reaction_summary(p_post_id);
end;
$$;

create or replace function public.forum_react_toggle(p_post_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_previous text;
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
  perform pg_advisory_xact_lock(hashtextextended('forum_react:' || p_post_id::text || ':' || v_actor::text, 0));
  select r.kind into v_previous from public.forum_reactions r where r.post_id = p_post_id and r.user_id = v_actor;
  if v_previous = 'support' then
    delete from public.forum_reactions where post_id = p_post_id and user_id = v_actor;
  else
    insert into public.forum_reactions (post_id, user_id, kind) values (p_post_id, v_actor, 'support')
      on conflict (post_id, user_id) do update set kind = 'support', created_at = now();
  end if;
  select count(*) into v_count from public.forum_reactions where post_id = p_post_id;
  return v_count;
end;
$$;
