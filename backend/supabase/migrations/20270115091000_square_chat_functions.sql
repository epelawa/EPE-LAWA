-- Square chat (section 14) and end-to-end encryption keys (section 15): every
-- write goes through these functions. Errors are raised as short codes (the
-- apps map them to copy): sign_in, profile_required, restricted, chat_suspended,
-- chat_muted, not_member, not_allowed, not_found, disabled, locked, admins_only,
-- slow_mode, rate_limited, new_account_limit, links_new_account, blocked_words,
-- blocked, following_only, messages_off, your_messages_off, unavailable,
-- edit_window, pin_limit, chat_pin_limit, member_limit, cannot_leave_general,
-- banned, invalid.

-- ---------------------------------------------------------------------------
-- 1. Helpers
-- ---------------------------------------------------------------------------

create or replace function public.chat_fail(p_code text)
returns void language plpgsql volatile set search_path = '' as $$
begin
  raise exception using errcode = 'P0001', message = p_code;
end $$;
revoke all on function public.chat_fail(text) from public, anon, authenticated;

-- The signed-in member, checked for an active profile and no chat restriction.
-- p_writing = false only checks sign-in (reading and settings stay possible while muted).
create or replace function public.chat_actor(p_writing boolean default true)
returns uuid language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_level text;
begin
  if v_uid is null then perform public.chat_fail('sign_in'); end if;
  if not exists (select 1 from public.profiles p where p.user_id = v_uid and p.deleted_at is null) then
    perform public.chat_fail('profile_required');
  end if;
  if p_writing then
    if public.is_member_banned() then perform public.chat_fail('restricted'); end if;
    select r.level into v_level from public.chat_restrictions r where r.user_id = v_uid and (r.until is null or r.until > now());
    if v_level in ('suspend', 'ban') then perform public.chat_fail('chat_suspended'); end if;
    if v_level = 'mute' then perform public.chat_fail('chat_muted'); end if;
  end if;
  return v_uid;
end $$;
revoke all on function public.chat_actor(boolean) from public, anon, authenticated;

create or replace function public.chat_role(p_conversation uuid, p_user uuid)
returns text language sql stable security definer set search_path = '' as $$
  select m.role from public.chat_members m where m.conversation_id = p_conversation and m.user_id = p_user;
$$;
revoke all on function public.chat_role(uuid, uuid) from public, anon, authenticated;

create or replace function public.chat_is_staff()
returns boolean language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and (public.has_capability('moderation.review') or public.staff_roles_authorized());
$$;
revoke all on function public.chat_is_staff() from public, anon;
grant execute on function public.chat_is_staff() to authenticated;

-- "People I follow" is a member's contact list for privacy and who-can-add.
create or replace function public.chat_is_contact(p_owner uuid, p_other uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.member_follows f where f.follower_id = p_owner and f.followee_id = p_other);
$$;
revoke all on function public.chat_is_contact(uuid, uuid) from public, anon, authenticated;

create or replace function public.chat_privacy_allows(p_owner uuid, p_viewer uuid, p_field text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare
  v text;
begin
  if p_owner = p_viewer then return true; end if;
  select case p_field when 'last_seen' then x.last_seen when 'photo' then x.photo when 'about' then x.about when 'online' then x.online end
    into v from public.member_privacy x where x.user_id = p_owner;
  v := coalesce(v, 'everyone');
  if public.member_blocked_between(p_owner, p_viewer) then return false; end if;
  return v = 'everyone' or (v = 'contacts' and public.chat_is_contact(p_owner, p_viewer));
end $$;
revoke all on function public.chat_privacy_allows(uuid, uuid, text) from public, anon, authenticated;

create or replace function public.chat_general_id()
returns uuid language sql stable security definer set search_path = '' as $$
  select c.id from public.chat_conversations c where c.kind = 'general' limit 1;
$$;
revoke all on function public.chat_general_id() from public, anon;
grant execute on function public.chat_general_id() to authenticated;

create or replace function public.chat_broadcast(p_conversation uuid, p_event text, p_payload jsonb, p_inbox boolean default true)
returns void language plpgsql security definer set search_path = '' as $$
declare
  r record;
  v_kind text;
begin
  begin
    perform realtime.send(p_payload || jsonb_build_object('conversation_id', p_conversation), p_event, 'chat:' || p_conversation::text, true);
    select c.kind into v_kind from public.chat_conversations c where c.id = p_conversation;
    -- Inbox nudges per member for small chats; big rooms are watched on their own topic.
    if p_inbox and v_kind in ('dm', 'group', 'saved') then
      for r in select m.user_id from public.chat_members m where m.conversation_id = p_conversation limit 1100 loop
        perform realtime.send(jsonb_build_object('conversation_id', p_conversation, 'event', p_event), 'inbox', 'chat-user:' || r.user_id::text, true);
      end loop;
    end if;
  exception when others then null;
  end;
end $$;
revoke all on function public.chat_broadcast(uuid, text, jsonb, boolean) from public, anon, authenticated;

create or replace function public.chat_realtime_topic_allowed(p_topic text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null or p_topic is null then return false; end if;
  if p_topic = 'chat-user:' || v_uid::text then return true; end if;
  if p_topic ~ '^chat:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return public.chat_is_member(substring(p_topic from 6)::uuid);
  end if;
  return false;
end $$;
revoke all on function public.chat_realtime_topic_allowed(text) from public, anon;
grant execute on function public.chat_realtime_topic_allowed(text) to authenticated;

do $$
begin
  drop policy if exists epe_chat_private_receive on realtime.messages;
  create policy epe_chat_private_receive on realtime.messages for select to authenticated
    using (public.chat_realtime_topic_allowed((select realtime.topic())));
  -- Typing and online signals are client broadcasts on the same private topics.
  drop policy if exists epe_chat_private_send on realtime.messages;
  create policy epe_chat_private_send on realtime.messages for insert to authenticated
    with check (public.chat_realtime_topic_allowed((select realtime.topic())));
exception when others then
  raise notice 'realtime policy not created: %', sqlerrm;
end $$;

-- ---------------------------------------------------------------------------
-- 2. The General Group: one, admin-owned, everyone in it
-- ---------------------------------------------------------------------------

insert into public.chat_conversations (kind, title, about, visibility, e2ee, post_policy, rules)
select 'general', 'Epe Lawa General', 'The town square for everyone on Epe Lawa. Be kind, stay on topic.', 'public', false, 'all',
  'Be respectful. No hate, harassment, scams or adult content. No spam or repeated adverts. Admins may remove messages and members who break these rules.'
where not exists (select 1 from public.chat_conversations where kind = 'general');

insert into public.chat_members (conversation_id, user_id, role)
select public.chat_general_id(), p.user_id, 'member' from public.profiles p where p.deleted_at is null
on conflict do nothing;

create or replace function public.chat_profile_joined()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_general uuid := public.chat_general_id();
begin
  if v_general is not null and new.deleted_at is null then
    insert into public.chat_members (conversation_id, user_id, role) values (v_general, new.user_id, 'member') on conflict do nothing;
  end if;
  return new;
end $$;
revoke all on function public.chat_profile_joined() from public, anon, authenticated;
drop trigger if exists profiles_join_general_chat on public.profiles;
create trigger profiles_join_general_chat after insert on public.profiles for each row execute function public.chat_profile_joined();

-- ---------------------------------------------------------------------------
-- 3. Opening chats
-- ---------------------------------------------------------------------------

create or replace function public.chat_open_dm(p_user uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := public.chat_actor(true);
  v_low uuid := least(v_uid, p_user);
  v_high uuid := greatest(v_uid, p_user);
  v_id uuid;
  v_reason text;
begin
  if p_user is null or p_user = v_uid then perform public.chat_fail('invalid'); end if;
  select c.id into v_id from public.chat_conversations c where c.kind = 'dm' and c.dm_low = v_low and c.dm_high = v_high;
  if v_id is not null then
    insert into public.chat_members (conversation_id, user_id) values (v_id, v_uid) on conflict do nothing;
    update public.chat_members set archived = false where conversation_id = v_id and user_id = v_uid;
    return v_id;
  end if;
  v_reason := public.dm_block_reason(p_user, true);
  if v_reason is not null then perform public.chat_fail(v_reason); end if;
  insert into public.chat_conversations (kind, e2ee, dm_low, dm_high, created_by) values ('dm', true, v_low, v_high, v_uid) returning id into v_id;
  insert into public.chat_members (conversation_id, user_id, role) values (v_id, v_uid, 'member'), (v_id, p_user, 'member');
  return v_id;
end $$;

create or replace function public.chat_saved_id()
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := public.chat_actor(false);
  v_id uuid;
begin
  select c.id into v_id from public.chat_conversations c where c.kind = 'saved' and c.created_by = v_uid;
  if v_id is null then
    insert into public.chat_conversations (kind, title, e2ee, created_by) values ('saved', 'Saved Messages', true, v_uid) returning id into v_id;
    insert into public.chat_members (conversation_id, user_id, role) values (v_id, v_uid, 'owner');
  end if;
  return v_id;
end $$;

-- Adds members on behalf of the actor; returns who was added and who was skipped (and why).
create or replace function public.chat_add_people(p_conversation uuid, p_actor uuid, p_users uuid[])
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid;
  v_added uuid[] := '{}';
  v_skipped jsonb := '[]'::jsonb;
  v_policy text;
  v_max integer;
  v_count integer;
begin
  select l.max_group_members into v_max from public.chat_limits l where l.id;
  select count(*) into v_count from public.chat_members m where m.conversation_id = p_conversation;
  foreach v_user in array coalesce(p_users, '{}') loop
    continue when v_user is null or v_user = p_actor;
    if exists (select 1 from public.chat_members m where m.conversation_id = p_conversation and m.user_id = v_user) then continue; end if;
    if not exists (select 1 from public.profiles p where p.user_id = v_user and p.deleted_at is null) then
      v_skipped := v_skipped || jsonb_build_object('user_id', v_user, 'reason', 'unavailable'); continue;
    end if;
    if exists (select 1 from public.chat_bans b where b.conversation_id = p_conversation and b.user_id = v_user and (b.until is null or b.until > now())) then
      v_skipped := v_skipped || jsonb_build_object('user_id', v_user, 'reason', 'banned'); continue;
    end if;
    if public.member_blocked_between(p_actor, v_user) then
      v_skipped := v_skipped || jsonb_build_object('user_id', v_user, 'reason', 'blocked'); continue;
    end if;
    select x.who_can_add into v_policy from public.member_privacy x where x.user_id = v_user;
    v_policy := coalesce(v_policy, 'contacts');
    if v_policy = 'nobody' or (v_policy = 'contacts' and not public.chat_is_contact(v_user, p_actor)) then
      v_skipped := v_skipped || jsonb_build_object('user_id', v_user, 'reason', 'invite_only'); continue;
    end if;
    if v_count >= coalesce(v_max, 256) then
      v_skipped := v_skipped || jsonb_build_object('user_id', v_user, 'reason', 'member_limit'); continue;
    end if;
    insert into public.chat_members (conversation_id, user_id, role) values (p_conversation, v_user, 'member') on conflict do nothing;
    v_added := v_added || v_user;
    v_count := v_count + 1;
  end loop;
  return jsonb_build_object('added', to_jsonb(v_added), 'skipped', v_skipped);
end $$;
revoke all on function public.chat_add_people(uuid, uuid, uuid[]) from public, anon, authenticated;

create or replace function public.chat_system_message(p_conversation uuid, p_actor uuid, p_text text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  insert into public.chat_messages (conversation_id, sender_id, kind, body) values (p_conversation, p_actor, 'system', left(p_text, 300));
  update public.chat_conversations set last_message_at = now() where id = p_conversation;
  perform public.chat_broadcast(p_conversation, 'message', '{}'::jsonb);
end $$;
revoke all on function public.chat_system_message(uuid, uuid, text) from public, anon, authenticated;

create or replace function public.chat_group_create(p_title text, p_about text, p_photo_key text, p_visibility text, p_join_approval boolean, p_members uuid[])
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := public.chat_actor(true);
  v_id uuid;
  v_result jsonb;
begin
  if (select count(*) from public.chat_conversations c where c.created_by = v_uid and c.kind = 'group' and c.created_at > now() - interval '1 day') >= 10 then
    perform public.chat_fail('rate_limited');
  end if;
  if char_length(btrim(coalesce(p_title, ''))) not between 1 and 80 then perform public.chat_fail('invalid'); end if;
  if coalesce(cardinality(p_members), 0) > 255 then perform public.chat_fail('member_limit'); end if;
  insert into public.chat_conversations (kind, title, about, photo_key, visibility, join_approval, e2ee, created_by, last_message_at)
    values ('group', btrim(p_title), nullif(btrim(coalesce(p_about, '')), ''), nullif(p_photo_key, ''),
            case when p_visibility = 'public' then 'public' else 'private' end, coalesce(p_join_approval, false), true, v_uid, now())
    returning id into v_id;
  insert into public.chat_members (conversation_id, user_id, role) values (v_id, v_uid, 'owner');
  v_result := public.chat_add_people(v_id, v_uid, p_members);
  perform public.chat_system_message(v_id, v_uid, public.member_display_name(v_uid) || ' created the group');
  return v_result || jsonb_build_object('id', v_id);
end $$;

create or replace function public.chat_group_update(p_conversation uuid, p_patch jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := public.chat_actor(true);
  v_role text := public.chat_role(p_conversation, v_uid);
  c public.chat_conversations%rowtype;
begin
  select * into c from public.chat_conversations x where x.id = p_conversation and x.removed_at is null;
  if not found or v_role is null then perform public.chat_fail('not_member'); end if;
  if p_patch ? 'disappearing_seconds' and c.kind in ('dm', 'group', 'saved') and (c.kind <> 'group' or v_role in ('owner', 'admin')) then
    update public.chat_conversations set disappearing_seconds = nullif((p_patch->>'disappearing_seconds')::integer, 0) where id = p_conversation;
    perform public.chat_system_message(p_conversation, v_uid, case when coalesce((p_patch->>'disappearing_seconds')::integer, 0) = 0
      then 'Disappearing messages turned off' else 'Disappearing messages turned on' end);
  end if;
  if c.kind <> 'group' then
    if (p_patch - 'disappearing_seconds') <> '{}'::jsonb then perform public.chat_fail('not_allowed'); end if;
    return;
  end if;
  if v_role not in ('owner', 'admin') then perform public.chat_fail('admins_only'); end if;
  if c.disabled_at is not null then perform public.chat_fail('disabled'); end if;
  update public.chat_conversations set
    title = case when p_patch ? 'title' then btrim(p_patch->>'title') else title end,
    about = case when p_patch ? 'about' then nullif(btrim(coalesce(p_patch->>'about', '')), '') else about end,
    photo_key = case when p_patch ? 'photo_key' then nullif(p_patch->>'photo_key', '') else photo_key end,
    rules = case when p_patch ? 'rules' then nullif(btrim(coalesce(p_patch->>'rules', '')), '') else rules end,
    visibility = case when p_patch->>'visibility' in ('public', 'private') then p_patch->>'visibility' else visibility end,
    join_approval = coalesce((p_patch->>'join_approval')::boolean, join_approval),
    post_policy = case when p_patch->>'post_policy' in ('all', 'admins') then p_patch->>'post_policy' else post_policy end,
    slow_mode_seconds = coalesce((p_patch->>'slow_mode_seconds')::integer, slow_mode_seconds)
  where id = p_conversation;
  perform public.chat_broadcast(p_conversation, 'info', '{}'::jsonb);
end $$;

create or replace function public.chat_members_add(p_conversation uuid, p_users uuid[])
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := public.chat_actor(true);
  v_result jsonb;
  v_n integer;
begin
  if not exists (select 1 from public.chat_conversations c where c.id = p_conversation and c.kind = 'group' and c.removed_at is null and c.disabled_at is null) then
    perform public.chat_fail('not_found');
  end if;
  if coalesce(public.chat_role(p_conversation, v_uid), '') not in ('owner', 'admin') then perform public.chat_fail('admins_only'); end if;
  if coalesce(cardinality(p_users), 0) > 256 then perform public.chat_fail('member_limit'); end if;
  v_result := public.chat_add_people(p_conversation, v_uid, p_users);
  v_n := jsonb_array_length(v_result->'added');
  if v_n > 0 then
    perform public.chat_system_message(p_conversation, v_uid, public.member_display_name(v_uid) || ' added ' || v_n || case when v_n = 1 then ' person' else ' people' end);
  end if;
  return v_result;
end $$;

create or replace function public.chat_member_set_role(p_conversation uuid, p_user uuid, p_role text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := public.chat_actor(true);
  v_mine text := public.chat_role(p_conversation, v_uid);
  v_theirs text := public.chat_role(p_conversation, p_user);
begin
  if p_role not in ('owner', 'admin', 'member') or v_theirs is null then perform public.chat_fail('invalid'); end if;
  if not exists (select 1 from public.chat_conversations c where c.id = p_conversation and c.kind in ('group', 'channel')) then perform public.chat_fail('not_allowed'); end if;
  if v_mine = 'owner' then
    if p_role = 'owner' then
      update public.chat_members set role = 'admin' where conversation_id = p_conversation and user_id = v_uid;
    end if;
  elsif v_mine = 'admin' then
    if v_theirs = 'owner' or p_role = 'owner' or (v_theirs = 'admin' and p_role = 'member') then perform public.chat_fail('not_allowed'); end if;
  else
    perform public.chat_fail('admins_only');
  end if;
  update public.chat_members set role = p_role where conversation_id = p_conversation and user_id = p_user;
  perform public.chat_system_message(p_conversation, v_uid, public.member_display_name(p_user) || case p_role when 'owner' then ' is now the owner' when 'admin' then ' is now an admin' else ' is no longer an admin' end);
end $$;

create or replace function public.chat_member_remove(p_conversation uuid, p_user uuid, p_ban boolean default false, p_reason text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := public.chat_actor(true);
  v_mine text := public.chat_role(p_conversation, v_uid);
  v_theirs text := public.chat_role(p_conversation, p_user);
  v_kind text;
begin
  select c.kind into v_kind from public.chat_conversations c where c.id = p_conversation;
  if v_kind not in ('group', 'channel') then perform public.chat_fail('not_allowed'); end if;
  if v_mine not in ('owner', 'admin') then perform public.chat_fail('admins_only'); end if;
  if v_theirs = 'owner' or (v_theirs = 'admin' and v_mine <> 'owner') then perform public.chat_fail('not_allowed'); end if;
  delete from public.chat_members where conversation_id = p_conversation and user_id = p_user;
  if coalesce(p_ban, false) then
    insert into public.chat_bans (conversation_id, user_id, banned_by, reason) values (p_conversation, p_user, v_uid, left(p_reason, 500))
      on conflict (conversation_id, user_id) do update set banned_by = excluded.banned_by, reason = excluded.reason, until = null, created_at = now();
  end if;
  if v_theirs is not null then
    perform public.chat_system_message(p_conversation, v_uid, public.member_display_name(p_user) || case when coalesce(p_ban, false) then ' was removed and banned' else ' was removed' end);
  end if;
end $$;

create or replace function public.chat_unban(p_conversation uuid, p_user uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := public.chat_actor(true);
begin
  if coalesce(public.chat_role(p_conversation, v_uid), '') not in ('owner', 'admin') then perform public.chat_fail('admins_only'); end if;
  delete from public.chat_bans where conversation_id = p_conversation and user_id = p_user;
end $$;

create or replace function public.chat_leave(p_conversation uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := public.chat_actor(false);
  v_kind text;
  v_role text := public.chat_role(p_conversation, v_uid);
  v_next uuid;
begin
  select c.kind into v_kind from public.chat_conversations c where c.id = p_conversation;
  if v_role is null then return; end if;
  if v_kind = 'general' then perform public.chat_fail('cannot_leave_general'); end if;
  if v_kind in ('dm', 'saved') then
    -- A DM or Saved Messages is never "left": it is cleared from the list until the next message.
    update public.chat_members set archived = true, pinned_at = null where conversation_id = p_conversation and user_id = v_uid;
    insert into public.chat_hidden_messages (user_id, message_id)
      select v_uid, m.id from public.chat_messages m where m.conversation_id = p_conversation on conflict do nothing;
    return;
  end if;
  delete from public.chat_members where conversation_id = p_conversation and user_id = v_uid;
  if v_role = 'owner' then
    select m.user_id into v_next from public.chat_members m where m.conversation_id = p_conversation
      order by (m.role = 'admin') desc, m.joined_at limit 1;
    if v_next is null then
      update public.chat_conversations set removed_at = now() where id = p_conversation and kind = 'group';
      return;
    end if;
    update public.chat_members set role = 'owner' where conversation_id = p_conversation and user_id = v_next;
  end if;
  perform public.chat_system_message(p_conversation, v_uid, public.member_display_name(v_uid) || ' left');
end $$;

create or replace function public.chat_invite_link(p_conversation uuid, p_reset boolean default false)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := public.chat_actor(true);
  v_code text;
begin
  if coalesce(public.chat_role(p_conversation, v_uid), '') not in ('owner', 'admin') then perform public.chat_fail('admins_only'); end if;
  select c.invite_code into v_code from public.chat_conversations c where c.id = p_conversation and c.kind in ('group', 'channel');
  if v_code is null or coalesce(p_reset, false) then
    v_code := substr(replace(replace(encode(decode(md5(gen_random_uuid()::text || clock_timestamp()::text), 'hex'), 'base64'), '+', '-'), '/', '_'), 1, 16);
    update public.chat_conversations set invite_code = v_code where id = p_conversation;
  end if;
  return v_code;
end $$;

create or replace function public.chat_invite_preview(p_code text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', c.id, 'kind', c.kind, 'title', c.title, 'about', c.about, 'photo_key', c.photo_key,
    'visibility', c.visibility, 'join_approval', c.join_approval,
    'members', (select count(*) from public.chat_members m where m.conversation_id = c.id),
    'joined', exists (select 1 from public.chat_members m where m.conversation_id = c.id and m.user_id = auth.uid()))
  from public.chat_conversations c
  where c.invite_code = p_code and c.removed_at is null and c.disabled_at is null and auth.uid() is not null;
$$;

create or replace function public.chat_join(p_conversation uuid, p_code text default null, p_note text default null)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := public.chat_actor(true);
  c public.chat_conversations%rowtype;
  v_code_ok boolean;
  v_max integer;
begin
  select * into c from public.chat_conversations x
    where (x.id = p_conversation or (p_conversation is null and x.invite_code = p_code)) and x.removed_at is null;
  if not found or c.kind not in ('group', 'channel') then return 'not_found'; end if;
  if c.disabled_at is not null then return 'disabled'; end if;
  if exists (select 1 from public.chat_members m where m.conversation_id = c.id and m.user_id = v_uid) then return 'joined'; end if;
  if exists (select 1 from public.chat_bans b where b.conversation_id = c.id and b.user_id = v_uid and (b.until is null or b.until > now())) then return 'banned'; end if;
  v_code_ok := p_code is not null and c.invite_code = p_code;
  if c.visibility <> 'public' and not v_code_ok then return 'not_found'; end if;
  select l.max_group_members into v_max from public.chat_limits l where l.id;
  if c.kind = 'group' and (select count(*) from public.chat_members m where m.conversation_id = c.id) >= coalesce(v_max, 256) then return 'member_limit'; end if;
  if c.join_approval then
    insert into public.chat_join_requests (conversation_id, user_id, note) values (c.id, v_uid, left(nullif(btrim(coalesce(p_note, '')), ''), 300))
      on conflict (conversation_id, user_id) do update set status = 'pending', note = excluded.note, created_at = now(), decided_at = null, decided_by = null;
    perform public.chat_broadcast(c.id, 'requests', '{}'::jsonb, false);
    return 'requested';
  end if;
  insert into public.chat_members (conversation_id, user_id) values (c.id, v_uid) on conflict do nothing;
  if c.kind = 'group' then perform public.chat_system_message(c.id, v_uid, public.member_display_name(v_uid) || ' joined'); end if;
  return 'joined';
end $$;

create or replace function public.chat_join_requests_list(p_conversation uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := public.chat_actor(false);
begin
  if coalesce(public.chat_role(p_conversation, v_uid), '') not in ('owner', 'admin') then perform public.chat_fail('admins_only'); end if;
  return coalesce((select jsonb_agg(jsonb_build_object('user_id', r.user_id, 'note', r.note, 'created_at', r.created_at,
      'handle', p.handle, 'display_name', p.display_name, 'avatar_key', p.avatar_key) order by r.created_at)
    from public.chat_join_requests r join public.profiles p on p.user_id = r.user_id
    where r.conversation_id = p_conversation and r.status = 'pending'), '[]'::jsonb);
end $$;

create or replace function public.chat_join_decide(p_conversation uuid, p_user uuid, p_approve boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := public.chat_actor(true);
begin
  if coalesce(public.chat_role(p_conversation, v_uid), '') not in ('owner', 'admin') then perform public.chat_fail('admins_only'); end if;
  update public.chat_join_requests set status = case when p_approve then 'approved' else 'declined' end, decided_by = v_uid, decided_at = now()
    where conversation_id = p_conversation and user_id = p_user and status = 'pending';
  if not found then perform public.chat_fail('not_found'); end if;
  if p_approve then
    insert into public.chat_members (conversation_id, user_id) values (p_conversation, p_user) on conflict do nothing;
    perform public.chat_system_message(p_conversation, v_uid, public.member_display_name(p_user) || ' joined');
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 4. Sending, editing, deleting
-- ---------------------------------------------------------------------------

-- Per-chat push with the member's tone, preview choice and a reply action.
-- Pending pushes for the same chat collapse into one (latest text wins).
create or replace function public.chat_notify(p_conversation uuid, p_message uuid, p_sender uuid, p_preview text, p_mentions uuid[], p_announce boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  c public.chat_conversations%rowtype;
  r record;
  v_title text;
  v_body text;
  v_url text := '/chats/' || p_conversation::text;
  v_kind text;
  v_sender_name text := coalesce(public.member_display_name(p_sender), 'Epe Lawa');
  v_queued uuid;
begin
  select * into c from public.chat_conversations x where x.id = p_conversation;
  for r in
    select m.user_id, m.muted_until, m.notify_preview, m.tone, m.locked
    from public.chat_members m
    where m.conversation_id = p_conversation and m.user_id is distinct from p_sender
      and (c.kind in ('dm', 'group', 'saved') or m.user_id = any(coalesce(p_mentions, '{}')) or coalesce(p_announce, false))
    limit 5000
  loop
    v_kind := case when r.user_id = any(coalesce(p_mentions, '{}')) then 'chat_mention' else 'chat_message' end;
    continue when r.muted_until is not null and r.muted_until > now() and v_kind <> 'chat_mention';
    continue when p_sender is not null and public.member_blocked_between(r.user_id, p_sender);
    if coalesce((select np.push_messages from public.notification_preferences np where np.user_id = r.user_id), true) is not true then continue; end if;
    v_title := left(case when c.kind = 'dm' then v_sender_name
                         when c.kind = 'channel' or coalesce(p_announce, false) then coalesce(c.title, 'Epe Lawa')
                         else coalesce(c.title, 'Epe Lawa') || ': ' || v_sender_name end, 140);
    -- Locked chats and "no preview" never put words on the lock screen.
    v_body := case when r.locked or not r.notify_preview or p_preview is null then
                case when v_kind = 'chat_mention' then 'Mentioned you' else 'New message' end
              else left(p_preview, 300) end;
    v_queued := null;
    update public.member_push_queue q set title = v_title, body = v_body, created_at = now()
      where q.id = (select x.id from public.member_push_queue x where x.user_id = r.user_id and x.url = v_url and x.kind = v_kind and x.status = 'pending' order by x.created_at desc limit 1)
      returning q.id into v_queued;
    if v_queued is null then
      insert into public.member_push_queue (user_id, kind, title, body, url, channel, category, thread)
        values (r.user_id, v_kind, v_title, v_body, v_url,
                case r.tone when 'soft' then 'chat_soft' when 'bright' then 'chat_bright' when 'silent' then 'chat_silent' else 'chat' end,
                'chat_reply', p_conversation::text);
    end if;
    if v_kind = 'chat_mention' then
      perform public.member_notify(r.user_id, 'chat_mention', v_title, case when r.locked then 'Mentioned you' else coalesce(left(p_preview, 300), 'Mentioned you') end,
        v_url, 'chat_message', p_message, true);
    end if;
  end loop;
end $$;
revoke all on function public.chat_notify(uuid, uuid, uuid, text, uuid[], boolean) from public, anon, authenticated;

-- p_envelopes (E2EE chats): [{"u": recipient uuid, "d": device id, "t": 1|3, "b": base64 ciphertext}]
-- p_media: {"key": "chat/<conversation>/<file>", "size": bytes, ...}; E2EE media blobs are encrypted
-- before upload and carry no readable name or type.
create or replace function public.chat_send(
  p_conversation uuid, p_kind text, p_body text, p_media jsonb, p_payload jsonb,
  p_reply_to uuid, p_forwarded boolean, p_mentions uuid[], p_envelopes jsonb, p_device integer default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := public.chat_actor(true);
  c public.chat_conversations%rowtype;
  m public.chat_members%rowtype;
  l public.chat_limits%rowtype;
  v_peer uuid;
  v_reason text;
  v_id uuid;
  v_created timestamptz;
  v_body text := nullif(btrim(coalesce(p_body, '')), '');
  v_is_staff boolean := public.chat_is_staff();
  v_new boolean;
  v_filter record;
  v_flagged text;
  v_preview text;
  v_env jsonb;
  v_mentions uuid[];
begin
  select * into c from public.chat_conversations x where x.id = p_conversation and x.removed_at is null;
  if not found then perform public.chat_fail('not_found'); end if;
  select * into m from public.chat_members x where x.conversation_id = p_conversation and x.user_id = v_uid;
  if not found then perform public.chat_fail('not_member'); end if;
  select * into l from public.chat_limits x where x.id;
  if c.disabled_at is not null then perform public.chat_fail('disabled'); end if;
  if m.post_muted_until is not null and m.post_muted_until > now() then perform public.chat_fail('chat_muted'); end if;

  -- Shape: E2EE chats carry only envelopes; open rooms carry readable text.
  if c.e2ee then
    if p_kind <> 'e2ee' or v_body is not null then perform public.chat_fail('invalid'); end if;
    if p_envelopes is null or jsonb_typeof(p_envelopes) <> 'array' or jsonb_array_length(p_envelopes) > 4096 then perform public.chat_fail('invalid'); end if;
    if c.kind <> 'saved' and jsonb_array_length(p_envelopes) = 0 then perform public.chat_fail('invalid'); end if;
    if p_payload is not null and (p_payload - 'poll') <> '{}'::jsonb then perform public.chat_fail('invalid'); end if;
  else
    if p_kind not in ('text', 'image', 'video', 'voice', 'document', 'location', 'poll', 'share') then perform public.chat_fail('invalid'); end if;
    if p_kind = 'text' and v_body is null then perform public.chat_fail('invalid'); end if;
    if p_kind = 'poll' and (jsonb_typeof(p_payload->'options') <> 'array' or jsonb_array_length(p_payload->'options') not between 2 and 12
        or char_length(coalesce(p_payload->>'question', '')) not between 1 and 300) then perform public.chat_fail('invalid'); end if;
  end if;
  if p_media is not null then
    if coalesce(p_media->>'key', '') !~ ('^chat/' || p_conversation::text || '/[A-Za-z0-9._-]{8,120}$')
       or coalesce((p_media->>'size')::bigint, 0) not between 1 and coalesce(l.max_file_mb, 64)::bigint * 1048576 then
      perform public.chat_fail('invalid');
    end if;
  end if;

  -- Who may post here.
  if c.kind = 'dm' then
    v_peer := case when c.dm_low = v_uid then c.dm_high else c.dm_low end;
    if v_peer is null then perform public.chat_fail('unavailable'); end if;
    v_reason := public.dm_block_reason(v_peer, not exists (select 1 from public.chat_messages x where x.conversation_id = p_conversation and x.kind <> 'system'));
    if v_reason is not null then perform public.chat_fail(v_reason); end if;
  elsif c.kind = 'channel' then
    if m.role not in ('owner', 'admin') and not v_is_staff then perform public.chat_fail('admins_only'); end if;
  elsif c.kind in ('general', 'group') then
    if c.locked and not v_is_staff then perform public.chat_fail('locked'); end if;
    if c.post_policy = 'admins' and m.role not in ('owner', 'admin') and not (c.kind = 'general' and v_is_staff) then perform public.chat_fail('admins_only'); end if;
  end if;

  -- Limits: a burst cap, a daily cap, a tighter cap for new accounts, slow mode.
  if not v_is_staff then
    if (select count(*) from public.chat_messages x where x.sender_id = v_uid and x.created_at > now() - interval '1 minute') >= 30 then
      perform public.chat_fail('rate_limited');
    end if;
    if (select count(*) from public.chat_messages x where x.sender_id = v_uid and x.created_at > now() - interval '1 day') >= 3000 then
      perform public.chat_fail('rate_limited');
    end if;
    v_new := exists (select 1 from public.profiles p where p.user_id = v_uid and p.created_at > now() - make_interval(hours => coalesce(l.new_account_hours, 24)));
    if v_new and c.kind <> 'saved' then
      if (select count(*) from public.chat_messages x where x.sender_id = v_uid and x.created_at > now() - interval '1 day') >= coalesce(l.new_account_daily_messages, 40) then
        perform public.chat_fail('new_account_limit');
      end if;
      if c.kind in ('general', 'channel') and v_body ~* '(https?://|www\.|[a-z0-9-]+\.(com|ng|net|org|xyz|io|me|link|ly)\b)' then
        perform public.chat_fail('links_new_account');
      end if;
    end if;
    if c.slow_mode_seconds > 0 and m.role not in ('owner', 'admin') and exists (
      select 1 from public.chat_messages x where x.conversation_id = p_conversation and x.sender_id = v_uid
        and x.created_at > now() - make_interval(secs => c.slow_mode_seconds)) then
      perform public.chat_fail('slow_mode');
    end if;
  end if;

  -- Word filters apply where the server can read the text (General Group, channels).
  if not c.e2ee and v_body is not null and not v_is_staff then
    for v_filter in select f.phrase, f.action from public.chat_word_filters f loop
      if position(lower(v_filter.phrase) in lower(v_body)) > 0 then
        if v_filter.action = 'block' then perform public.chat_fail('blocked_words'); end if;
        v_flagged := v_filter.phrase;
      end if;
    end loop;
  end if;

  if p_reply_to is not null and not exists (select 1 from public.chat_messages x where x.id = p_reply_to and x.conversation_id = p_conversation) then
    perform public.chat_fail('invalid');
  end if;
  select coalesce(array_agg(distinct u), '{}') into v_mentions from unnest(coalesce(p_mentions, '{}')) u
    where exists (select 1 from public.chat_members x where x.conversation_id = p_conversation and x.user_id = u);

  insert into public.chat_messages (conversation_id, sender_id, sender_device, kind, body, media, payload, reply_to, forwarded, mentions, expires_at)
    values (p_conversation, v_uid, p_device, p_kind, case when c.e2ee then null else v_body end, p_media, p_payload, p_reply_to,
            coalesce(p_forwarded, false), v_mentions,
            case when c.disappearing_seconds is not null then now() + make_interval(secs => c.disappearing_seconds) end)
    returning id, created_at into v_id, v_created;

  if c.e2ee and jsonb_array_length(p_envelopes) > 0 then
    insert into public.chat_envelopes (message_id, recipient_id, recipient_device, type, body)
    select v_id, (e->>'u')::uuid, (e->>'d')::integer, (e->>'t')::smallint, e->>'b'
    from jsonb_array_elements(p_envelopes) e
    where exists (select 1 from public.chat_members x where x.conversation_id = p_conversation and x.user_id = (e->>'u')::uuid)
      and not ((e->>'u')::uuid = v_uid and (e->>'d')::integer is not distinct from p_device)
    on conflict do nothing;
  end if;

  update public.chat_conversations set last_message_at = v_created where id = p_conversation;
  update public.chat_members set last_read_at = v_created, archived = false where conversation_id = p_conversation and user_id = v_uid;
  -- A new message brings an archived DM back for the other person, like WhatsApp.
  if c.kind = 'dm' then update public.chat_members set archived = false where conversation_id = p_conversation; end if;

  if v_flagged is not null then
    insert into public.chat_reports (target_kind, conversation_id, message_id, target_user, reason, details)
      values ('message', p_conversation, v_id, v_uid, 'other', 'Word filter: ' || v_flagged);
  end if;

  v_preview := case when c.e2ee then null
                    when p_kind = 'text' then v_body
                    when p_kind = 'image' then 'Photo' when p_kind = 'video' then 'Video' when p_kind = 'voice' then 'Voice message'
                    when p_kind = 'document' then 'Document' when p_kind = 'location' then 'Location' when p_kind = 'poll' then 'Poll: ' || (p_payload->>'question')
                    else coalesce(v_body, 'Shared a link') end;
  perform public.chat_notify(p_conversation, v_id, v_uid, v_preview, v_mentions, false);
  perform public.chat_broadcast(p_conversation, 'message', jsonb_build_object('message_id', v_id));
  return jsonb_build_object('id', v_id, 'created_at', v_created);
end $$;

create or replace function public.chat_message_edit(p_message uuid, p_body text, p_envelopes jsonb default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := public.chat_actor(true);
  x public.chat_messages%rowtype;
  c public.chat_conversations%rowtype;
  v_minutes integer;
  v_filter record;
begin
  select * into x from public.chat_messages y where y.id = p_message;
  if not found or x.sender_id is distinct from v_uid or x.deleted_at is not null or x.kind not in ('text', 'e2ee') then perform public.chat_fail('not_allowed'); end if;
  select l.edit_minutes into v_minutes from public.chat_limits l where l.id;
  if x.created_at < now() - make_interval(mins => coalesce(v_minutes, 15)) then perform public.chat_fail('edit_window'); end if;
  select * into c from public.chat_conversations y where y.id = x.conversation_id;
  if c.kind = 'dm' and public.member_blocked_between(c.dm_low, c.dm_high) then perform public.chat_fail('blocked'); end if;
  if c.e2ee then
    if p_envelopes is null or jsonb_typeof(p_envelopes) <> 'array' or jsonb_array_length(p_envelopes) > 4096 then perform public.chat_fail('invalid'); end if;
    delete from public.chat_envelopes where message_id = p_message;
    insert into public.chat_envelopes (message_id, recipient_id, recipient_device, type, body)
    select p_message, (e->>'u')::uuid, (e->>'d')::integer, (e->>'t')::smallint, e->>'b' from jsonb_array_elements(p_envelopes) e
    where exists (select 1 from public.chat_members y where y.conversation_id = x.conversation_id and y.user_id = (e->>'u')::uuid)
    on conflict do nothing;
  else
    if char_length(btrim(coalesce(p_body, ''))) not between 1 and 4000 then perform public.chat_fail('invalid'); end if;
    for v_filter in select f.phrase from public.chat_word_filters f where f.action = 'block' loop
      if position(lower(v_filter.phrase) in lower(p_body)) > 0 then perform public.chat_fail('blocked_words'); end if;
    end loop;
    update public.chat_messages set body = btrim(p_body) where id = p_message;
  end if;
  update public.chat_messages set edited_at = now() where id = p_message;
  perform public.chat_broadcast(x.conversation_id, 'edit', jsonb_build_object('message_id', p_message), false);
end $$;

create or replace function public.chat_message_delete(p_message uuid, p_for_everyone boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := public.chat_actor(false);
  x public.chat_messages%rowtype;
  v_role text;
  v_kind text;
begin
  select * into x from public.chat_messages y where y.id = p_message;
  if not found then perform public.chat_fail('not_found'); end if;
  v_role := public.chat_role(x.conversation_id, v_uid);
  if v_role is null then perform public.chat_fail('not_member'); end if;
  if not coalesce(p_for_everyone, false) then
    insert into public.chat_hidden_messages (user_id, message_id) values (v_uid, p_message) on conflict do nothing;
    return;
  end if;
  select c.kind into v_kind from public.chat_conversations c where c.id = x.conversation_id;
  if not ((x.sender_id = v_uid and x.created_at > now() - interval '2 days')
          or (v_kind in ('group', 'channel') and v_role in ('owner', 'admin'))
          or (v_kind in ('general', 'channel') and public.chat_is_staff())) then
    perform public.chat_fail('not_allowed');
  end if;
  update public.chat_messages set deleted_at = now(), deleted_by = v_uid, body = null, media = null, payload = null, mentions = '{}'
    where id = p_message and deleted_at is null;
  delete from public.chat_envelopes where message_id = p_message;
  delete from public.chat_reactions where message_id = p_message;
  delete from public.chat_pins where message_id = p_message;
  delete from public.chat_poll_votes where message_id = p_message;
  perform public.chat_broadcast(x.conversation_id, 'delete', jsonb_build_object('message_id', p_message), false);
end $$;

create or replace function public.chat_react(p_message uuid, p_emoji text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := public.chat_actor(true);
  v_conv uuid;
begin
  select m.conversation_id into v_conv from public.chat_messages m where m.id = p_message and m.deleted_at is null;
  if v_conv is null or not public.chat_is_member(v_conv) then perform public.chat_fail('not_member'); end if;
  if p_emoji is null or btrim(p_emoji) = '' then
    delete from public.chat_reactions where message_id = p_message and user_id = v_uid;
  else
    if char_length(p_emoji) > 16 then perform public.chat_fail('invalid'); end if;
    insert into public.chat_reactions (message_id, user_id, emoji) values (p_message, v_uid, p_emoji)
      on conflict (message_id, user_id) do update set emoji = excluded.emoji, created_at = now();
  end if;
  perform public.chat_broadcast(v_conv, 'reaction', jsonb_build_object('message_id', p_message), false);
end $$;

create or replace function public.chat_star(p_message uuid, p_on boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := public.chat_actor(false);
  v_conv uuid;
begin
  select m.conversation_id into v_conv from public.chat_messages m where m.id = p_message;
  if v_conv is null or not public.chat_is_member(v_conv) then perform public.chat_fail('not_member'); end if;
  if p_on then insert into public.chat_stars (user_id, message_id) values (v_uid, p_message) on conflict do nothing;
  else delete from public.chat_stars where user_id = v_uid and message_id = p_message; end if;
end $$;

create or replace function public.chat_pin(p_message uuid, p_on boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := public.chat_actor(true);
  x public.chat_messages%rowtype;
  v_kind text;
  v_role text;
begin
  select * into x from public.chat_messages m where m.id = p_message and m.deleted_at is null;
  if not found then perform public.chat_fail('not_found'); end if;
  select c.kind into v_kind from public.chat_conversations c where c.id = x.conversation_id;
  v_role := public.chat_role(x.conversation_id, v_uid);
  if v_role is null then perform public.chat_fail('not_member'); end if;
  if not (v_kind in ('dm', 'saved') or (v_kind = 'group' and v_role in ('owner', 'admin'))
          or (v_kind in ('general', 'channel') and (public.chat_is_staff() or v_role in ('owner', 'admin')))) then
    perform public.chat_fail('admins_only');
  end if;
  if p_on then
    if (select count(*) from public.chat_pins p where p.conversation_id = x.conversation_id) >= 5 then perform public.chat_fail('pin_limit'); end if;
    insert into public.chat_pins (conversation_id, message_id, pinned_by) values (x.conversation_id, p_message, v_uid) on conflict do nothing;
  else
    delete from public.chat_pins where conversation_id = x.conversation_id and message_id = p_message;
  end if;
  perform public.chat_broadcast(x.conversation_id, 'pins', '{}'::jsonb, false);
end $$;

create or replace function public.chat_poll_vote(p_message uuid, p_options smallint[])
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := public.chat_actor(true);
  x public.chat_messages%rowtype;
  v_count integer;
  v_multi boolean;
begin
  select * into x from public.chat_messages m where m.id = p_message and m.deleted_at is null;
  if not found or not public.chat_is_member(x.conversation_id) then perform public.chat_fail('not_member'); end if;
  if x.kind = 'poll' then
    v_count := jsonb_array_length(x.payload->'options');
    v_multi := coalesce((x.payload->>'multi')::boolean, false);
  elsif x.kind = 'e2ee' and x.payload ? 'poll' then
    v_count := (x.payload->'poll'->>'options')::integer;
    v_multi := coalesce((x.payload->'poll'->>'multi')::boolean, false);
  else
    perform public.chat_fail('invalid');
  end if;
  if exists (select 1 from unnest(coalesce(p_options, '{}')) o where o < 0 or o >= v_count) then perform public.chat_fail('invalid'); end if;
  if not v_multi and coalesce(cardinality(p_options), 0) > 1 then perform public.chat_fail('invalid'); end if;
  delete from public.chat_poll_votes where message_id = p_message and user_id = v_uid;
  insert into public.chat_poll_votes (message_id, user_id, option_index) select p_message, v_uid, o from unnest(coalesce(p_options, '{}')) o on conflict do nothing;
  perform public.chat_broadcast(x.conversation_id, 'poll', jsonb_build_object('message_id', p_message), false);
end $$;

create or replace function public.chat_mark_read(p_conversation uuid, p_upto timestamptz default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := public.chat_actor(false);
  v_at timestamptz := least(coalesce(p_upto, now()), now());
begin
  update public.chat_members set last_read_at = greatest(coalesce(last_read_at, '-infinity'), v_at),
    last_delivered_at = greatest(coalesce(last_delivered_at, '-infinity'), v_at)
    where conversation_id = p_conversation and user_id = v_uid;
  if found and coalesce((select x.read_receipts from public.member_privacy x where x.user_id = v_uid), true) then
    perform public.chat_broadcast(p_conversation, 'read', jsonb_build_object('user_id', v_uid, 'at', v_at), false);
  end if;
end $$;

create or replace function public.chat_member_set(p_conversation uuid, p_patch jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := public.chat_actor(false);
begin
  if not exists (select 1 from public.chat_members m where m.conversation_id = p_conversation and m.user_id = v_uid) then perform public.chat_fail('not_member'); end if;
  if coalesce((p_patch->>'pinned')::boolean, false)
     and not exists (select 1 from public.chat_members m where m.conversation_id = p_conversation and m.user_id = v_uid and m.pinned_at is not null)
     and (select count(*) from public.chat_members m where m.user_id = v_uid and m.pinned_at is not null) >= 5 then
    perform public.chat_fail('chat_pin_limit');
  end if;
  update public.chat_members set
    muted_until = case when p_patch ? 'muted_until' then (p_patch->>'muted_until')::timestamptz else muted_until end,
    archived = coalesce((p_patch->>'archived')::boolean, archived),
    pinned_at = case when p_patch ? 'pinned' then case when (p_patch->>'pinned')::boolean then coalesce(pinned_at, now()) end else pinned_at end,
    locked = coalesce((p_patch->>'locked')::boolean, locked),
    notify_preview = coalesce((p_patch->>'notify_preview')::boolean, notify_preview),
    tone = case when p_patch->>'tone' in ('default', 'soft', 'bright', 'silent') then p_patch->>'tone' else tone end
  where conversation_id = p_conversation and user_id = v_uid;
end $$;

-- ---------------------------------------------------------------------------
-- 5. Reading
-- ---------------------------------------------------------------------------

create or replace function public.chat_inbox()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := public.chat_actor(false);
begin
  return coalesce((
    select jsonb_agg(item order by (item->>'kind' = 'general') desc, (item->>'pinned_at') desc nulls last, (item->>'last_message_at') desc nulls last)
    from (
      select jsonb_build_object(
        'id', c.id, 'kind', c.kind, 'e2ee', c.e2ee, 'role', m.role,
        'title', case c.kind when 'dm' then coalesce(peer.display_name, 'Deleted account') when 'saved' then 'Saved Messages' else c.title end,
        'photo_key', case when c.kind = 'dm' then case when peer.user_id is not null and public.chat_privacy_allows(peer.user_id, v_uid, 'photo') then peer.avatar_key end else c.photo_key end,
        'peer', case when c.kind = 'dm' and peer.user_id is not null then jsonb_build_object('user_id', peer.user_id, 'handle', peer.handle,
          'verified', coalesce(peer.is_verified and peer.verified_at is not null, false)) end,
        'muted', m.muted_until is not null and m.muted_until > now(), 'muted_until', m.muted_until,
        'archived', m.archived, 'pinned_at', m.pinned_at, 'locked', m.locked,
        'disabled', c.disabled_at is not null, 'conversation_locked', c.locked, 'post_policy', c.post_policy,
        'last_message_at', coalesce(c.last_message_at, c.created_at),
        'last', (select jsonb_build_object('id', x.id, 'sender_id', x.sender_id, 'kind', x.kind, 'deleted', x.deleted_at is not null,
                   'body', case when x.deleted_at is null then left(x.body, 140) end, 'created_at', x.created_at,
                   'sender_name', case when c.kind in ('group', 'general') and x.sender_id <> v_uid then public.member_display_name(x.sender_id) end)
                 from public.chat_messages x
                 where x.conversation_id = c.id and (x.expires_at is null or x.expires_at > now())
                   and not exists (select 1 from public.chat_hidden_messages h where h.user_id = v_uid and h.message_id = x.id)
                 order by x.created_at desc limit 1),
        'unread', (select count(*) from (select 1 from public.chat_messages x
                   where x.conversation_id = c.id and x.created_at > coalesce(m.last_read_at, m.joined_at) and x.sender_id is distinct from v_uid
                     and x.deleted_at is null and x.kind <> 'system' and (x.expires_at is null or x.expires_at > now()) limit 999) u),
        'mentioned', exists (select 1 from public.chat_messages x where x.conversation_id = c.id and x.created_at > coalesce(m.last_read_at, m.joined_at)
                     and v_uid = any(x.mentions) and x.deleted_at is null),
        'members', case when c.kind in ('group', 'general', 'channel') then (select count(*) from public.chat_members y where y.conversation_id = c.id) end
      ) as item
      from public.chat_members m
      join public.chat_conversations c on c.id = m.conversation_id and c.removed_at is null
      left join public.profiles peer on c.kind = 'dm' and peer.deleted_at is null
        and peer.user_id = case when c.dm_low = v_uid then c.dm_high else c.dm_low end
      where m.user_id = v_uid
    ) rows
  ), '[]'::jsonb);
end $$;

create or replace function public.chat_unread_total()
returns integer language sql stable security definer set search_path = '' as $$
  select coalesce(sum(least(n, 99)), 0)::integer from (
    select (select count(*) from public.chat_messages x
            where x.conversation_id = m.conversation_id and x.created_at > coalesce(m.last_read_at, m.joined_at)
              and x.sender_id is distinct from auth.uid() and x.deleted_at is null and x.kind <> 'system'
              and (x.expires_at is null or x.expires_at > now())) as n
    from public.chat_members m join public.chat_conversations c on c.id = m.conversation_id and c.removed_at is null
    where m.user_id = auth.uid() and (m.muted_until is null or m.muted_until < now()) and not m.archived
  ) t;
$$;

create or replace function public.chat_message_json(p_message public.chat_messages, p_uid uuid, p_device integer)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', p_message.id, 'conversation_id', p_message.conversation_id, 'sender_id', p_message.sender_id, 'sender_device', p_message.sender_device,
    'sender', case when p_message.sender_id is not null then (select jsonb_build_object('handle', p.handle, 'display_name', p.display_name,
               'avatar_key', case when public.chat_privacy_allows(p.user_id, p_uid, 'photo') then p.avatar_key end,
               'verified', coalesce(p.is_verified and p.verified_at is not null, false))
               from public.profiles p where p.user_id = p_message.sender_id) end,
    'as_org', p_message.as_org, 'kind', p_message.kind, 'body', p_message.body, 'media', p_message.media, 'payload', p_message.payload,
    'reply_to', p_message.reply_to, 'forwarded', p_message.forwarded, 'mentions', to_jsonb(p_message.mentions),
    'edited_at', p_message.edited_at, 'deleted', p_message.deleted_at is not null, 'created_at', p_message.created_at, 'expires_at', p_message.expires_at,
    'envelope', (select jsonb_build_object('type', e.type, 'body', e.body) from public.chat_envelopes e
                 where e.message_id = p_message.id and e.recipient_id = p_uid and e.recipient_device = p_device),
    'reactions', coalesce((select jsonb_agg(jsonb_build_object('emoji', r.emoji, 'count', r.n, 'mine', r.mine))
                 from (select emoji, count(*) n, bool_or(user_id = p_uid) mine from public.chat_reactions where message_id = p_message.id group by emoji) r), '[]'::jsonb),
    'starred', exists (select 1 from public.chat_stars s where s.user_id = p_uid and s.message_id = p_message.id),
    'poll', case when p_message.kind = 'poll' or (p_message.kind = 'e2ee' and p_message.payload ? 'poll') then jsonb_build_object(
              'counts', (select coalesce(jsonb_agg(coalesce(v.n, 0) order by i), '[]'::jsonb)
                         from generate_series(0, coalesce(jsonb_array_length(p_message.payload->'options'), (p_message.payload->'poll'->>'options')::integer, 0) - 1) i
                         left join (select option_index, count(*) n from public.chat_poll_votes where message_id = p_message.id group by option_index) v on v.option_index = i),
              'voters', (select count(distinct user_id) from public.chat_poll_votes where message_id = p_message.id),
              'mine', (select coalesce(jsonb_agg(option_index), '[]'::jsonb) from public.chat_poll_votes where message_id = p_message.id and user_id = p_uid)) end
  );
$$;
revoke all on function public.chat_message_json(public.chat_messages, uuid, integer) from public, anon, authenticated;

-- Newest first. Reading marks this device's envelopes as delivered.
create or replace function public.chat_messages_page(p_conversation uuid, p_device integer default null, p_before timestamptz default null, p_limit integer default 50)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := public.chat_actor(false);
  m public.chat_members%rowtype;
  c public.chat_conversations%rowtype;
  v_out jsonb;
begin
  select * into m from public.chat_members x where x.conversation_id = p_conversation and x.user_id = v_uid;
  if not found then perform public.chat_fail('not_member'); end if;
  select * into c from public.chat_conversations x where x.id = p_conversation;
  select coalesce(jsonb_agg(public.chat_message_json(t.msg, v_uid, p_device) order by (t.msg).created_at desc), '[]'::jsonb) into v_out
  from (
    select x as msg from public.chat_messages x
    where x.conversation_id = p_conversation
      and (p_before is null or x.created_at < p_before)
      and (x.expires_at is null or x.expires_at > now())
      and (not c.e2ee or c.kind = 'saved' or x.created_at >= m.joined_at - interval '1 minute')
      and not exists (select 1 from public.chat_hidden_messages h where h.user_id = v_uid and h.message_id = x.id)
    order by x.created_at desc
    limit greatest(1, least(coalesce(p_limit, 50), 200))
  ) t;
  if p_device is not null then
    update public.chat_envelopes e set delivered_at = now()
      where e.recipient_id = v_uid and e.recipient_device = p_device and e.delivered_at is null
        and e.message_id in (select x.id from public.chat_messages x where x.conversation_id = p_conversation);
  end if;
  update public.chat_members set last_delivered_at = now() where conversation_id = p_conversation and user_id = v_uid;
  return v_out;
end $$;

create or replace function public.chat_message_get(p_message uuid, p_device integer default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := public.chat_actor(false);
  x public.chat_messages%rowtype;
begin
  select * into x from public.chat_messages y where y.id = p_message;
  if not found or not public.chat_is_member(x.conversation_id) then return null; end if;
  if exists (select 1 from public.chat_hidden_messages h where h.user_id = v_uid and h.message_id = p_message) then return null; end if;
  return public.chat_message_json(x, v_uid, p_device);
end $$;

create or replace function public.chat_info(p_conversation uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := public.chat_actor(false);
  c public.chat_conversations%rowtype;
  m public.chat_members%rowtype;
  v_peer uuid;
  v_admin boolean;
begin
  select * into c from public.chat_conversations x where x.id = p_conversation and x.removed_at is null;
  if not found then return null; end if;
  select * into m from public.chat_members x where x.conversation_id = p_conversation and x.user_id = v_uid;
  if not found then
    if c.kind = 'group' and c.visibility = 'public' and c.disabled_at is null then
      return jsonb_build_object('id', c.id, 'kind', c.kind, 'title', c.title, 'about', c.about, 'photo_key', c.photo_key, 'visibility', c.visibility,
        'join_approval', c.join_approval, 'member', false, 'members_count', (select count(*) from public.chat_members y where y.conversation_id = c.id),
        'requested', exists (select 1 from public.chat_join_requests r where r.conversation_id = c.id and r.user_id = v_uid and r.status = 'pending'));
    end if;
    return null;
  end if;
  v_admin := m.role in ('owner', 'admin') or (c.kind in ('general', 'channel') and public.chat_is_staff());
  if c.kind = 'dm' then v_peer := case when c.dm_low = v_uid then c.dm_high else c.dm_low end; end if;
  return jsonb_build_object(
    'id', c.id, 'kind', c.kind, 'e2ee', c.e2ee, 'member', true,
    'title', case c.kind when 'dm' then (select p.display_name from public.profiles p where p.user_id = v_peer) when 'saved' then 'Saved Messages' else c.title end,
    'about', c.about, 'photo_key', c.photo_key, 'visibility', c.visibility, 'join_approval', c.join_approval,
    'post_policy', c.post_policy, 'slow_mode_seconds', c.slow_mode_seconds, 'locked', c.locked, 'rules', c.rules,
    'disappearing_seconds', c.disappearing_seconds, 'disabled', c.disabled_at is not null, 'disabled_reason', c.disabled_reason,
    'invite_code', case when v_admin then c.invite_code end, 'created_at', c.created_at,
    'me', jsonb_build_object('role', m.role, 'admin', v_admin, 'staff', public.chat_is_staff(), 'muted_until', m.muted_until, 'archived', m.archived,
      'pinned', m.pinned_at is not null, 'locked', m.locked, 'notify_preview', m.notify_preview, 'tone', m.tone, 'joined_at', m.joined_at,
      'post_muted_until', m.post_muted_until),
    'peer', case when v_peer is not null then (select jsonb_build_object('user_id', p.user_id, 'handle', p.handle, 'display_name', p.display_name,
        'avatar_key', case when public.chat_privacy_allows(p.user_id, v_uid, 'photo') then p.avatar_key end,
        'about', case when public.chat_privacy_allows(p.user_id, v_uid, 'about') then p.bio end,
        'verified', coalesce(p.is_verified and p.verified_at is not null, false),
        'last_seen_at', case when public.chat_privacy_allows(p.user_id, v_uid, 'last_seen') and public.chat_privacy_allows(v_uid, p.user_id, 'last_seen')
          then (select pr.last_seen_at from public.member_presence pr where pr.user_id = p.user_id) end,
        'send_block', public.dm_block_reason(p.user_id, not exists (select 1 from public.chat_messages x where x.conversation_id = c.id and x.kind <> 'system')),
        'blocked_by_me', exists (select 1 from public.member_blocks b where b.blocker_id = v_uid and b.blocked_id = p.user_id))
      from public.profiles p where p.user_id = v_peer) end,
    'members_count', (select count(*) from public.chat_members y where y.conversation_id = c.id),
    -- Large rooms list only admins; groups and DMs list everyone (for receipts and mentions).
    'members', (select coalesce(jsonb_agg(jsonb_build_object('user_id', y.user_id, 'role', y.role, 'handle', p.handle, 'display_name', p.display_name,
        'avatar_key', case when public.chat_privacy_allows(p.user_id, v_uid, 'photo') then p.avatar_key end,
        'verified', coalesce(p.is_verified and p.verified_at is not null, false),
        'last_read_at', case when coalesce(pv.read_receipts, true) then y.last_read_at end,
        'last_delivered_at', y.last_delivered_at) order by (y.role = 'owner') desc, (y.role = 'admin') desc, p.display_name), '[]'::jsonb)
      from (select * from public.chat_members z where z.conversation_id = c.id
              and (c.kind in ('dm', 'group', 'saved') or z.role in ('owner', 'admin')) limit 1100) y
      join public.profiles p on p.user_id = y.user_id
      left join public.member_privacy pv on pv.user_id = y.user_id),
    'pins', (select coalesce(jsonb_agg(jsonb_build_object('message_id', x.id, 'kind', x.kind, 'body', left(x.body, 200), 'created_at', x.created_at) order by pn.created_at desc), '[]'::jsonb)
      from public.chat_pins pn join public.chat_messages x on x.id = pn.message_id where pn.conversation_id = c.id),
    'requests', case when v_admin then (select count(*) from public.chat_join_requests r where r.conversation_id = c.id and r.status = 'pending') end,
    'bans', case when v_admin and c.kind in ('group', 'channel') then (select coalesce(jsonb_agg(jsonb_build_object('user_id', b.user_id, 'display_name', p.display_name, 'reason', b.reason)), '[]'::jsonb)
      from public.chat_bans b join public.profiles p on p.user_id = b.user_id where b.conversation_id = c.id) end
  );
end $$;

create or replace function public.chat_discover(p_query text default null, p_limit integer default 30)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(item order by (item->>'members')::integer desc), '[]'::jsonb) from (
    select jsonb_build_object('id', c.id, 'kind', c.kind, 'title', c.title, 'about', c.about, 'photo_key', c.photo_key, 'join_approval', c.join_approval,
      'members', (select count(*) from public.chat_members m where m.conversation_id = c.id),
      'joined', exists (select 1 from public.chat_members m where m.conversation_id = c.id and m.user_id = auth.uid()),
      'requested', exists (select 1 from public.chat_join_requests r where r.conversation_id = c.id and r.user_id = auth.uid() and r.status = 'pending')) as item
    from public.chat_conversations c
    where auth.uid() is not null and c.kind in ('group', 'channel') and c.visibility = 'public' and c.removed_at is null and c.disabled_at is null
      and (p_query is null or btrim(p_query) = '' or c.title ilike '%' || replace(replace(btrim(p_query), '%', ''), '_', '') || '%'
           or c.about ilike '%' || replace(replace(btrim(p_query), '%', ''), '_', '') || '%')
    order by c.last_message_at desc nulls last
    limit greatest(1, least(coalesce(p_limit, 30), 100))
  ) t;
$$;

-- Server search covers rooms the server can read (General Group, channels);
-- end-to-end encrypted chats are searched on the phone.
create or replace function public.chat_search(p_query text, p_conversation uuid default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := public.chat_actor(false);
  v_q text := btrim(coalesce(p_query, ''));
begin
  if char_length(v_q) < 2 then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(public.chat_message_json(t.msg, v_uid, null) || jsonb_build_object('conversation_title', t.title) order by (t.msg).created_at desc)
    from (select x as msg, c.title from public.chat_messages x
          join public.chat_members m on m.conversation_id = x.conversation_id and m.user_id = v_uid
          join public.chat_conversations c on c.id = x.conversation_id and not c.e2ee and c.removed_at is null
          where x.deleted_at is null and (x.expires_at is null or x.expires_at > now())
            and (p_conversation is null or x.conversation_id = p_conversation)
            and (x.search @@ plainto_tsquery('simple', v_q) or x.body ilike '%' || replace(replace(v_q, '%', ''), '_', '') || '%')
          order by x.created_at desc limit 50) t), '[]'::jsonb);
end $$;

create or replace function public.chat_starred()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := public.chat_actor(false);
begin
  return coalesce((select jsonb_agg(public.chat_message_json(x, v_uid, null) order by s.created_at desc)
    from public.chat_stars s join public.chat_messages x on x.id = s.message_id
    where s.user_id = v_uid and public.chat_is_member(x.conversation_id) and x.deleted_at is null), '[]'::jsonb);
end $$;

create or replace function public.chat_member_search(p_query text, p_limit integer default 20)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := public.chat_actor(false);
  v_q text := lower(btrim(coalesce(p_query, '')));
begin
  v_q := ltrim(v_q, '@');
  if char_length(v_q) < 2 then return '[]'::jsonb; end if;
  v_q := replace(replace(v_q, '%', ''), '_', '\_');
  return coalesce((select jsonb_agg(jsonb_build_object('user_id', p.user_id, 'handle', p.handle, 'display_name', p.display_name,
      'avatar_key', case when public.chat_privacy_allows(p.user_id, v_uid, 'photo') then p.avatar_key end,
      'verified', coalesce(p.is_verified and p.verified_at is not null, false),
      'follows_you', public.chat_is_contact(p.user_id, v_uid)))
    from (select * from public.profiles p
          where p.deleted_at is null and p.user_id <> v_uid
            and (p.handle::text like v_q || '%' or lower(p.display_name) like '%' || v_q || '%')
            and not public.member_blocked_between(p.user_id, v_uid)
          order by (p.handle::text = v_q) desc, p.display_name limit greatest(1, least(coalesce(p_limit, 20), 50))) p), '[]'::jsonb);
end $$;

-- ---------------------------------------------------------------------------
-- 6. Privacy, presence, phone discovery
-- ---------------------------------------------------------------------------

create or replace function public.member_privacy_get()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := public.chat_actor(false);
  v jsonb;
begin
  select to_jsonb(x) - 'user_id' - 'updated_at' into v from public.member_privacy x where x.user_id = v_uid;
  return coalesce(v, jsonb_build_object('last_seen', 'everyone', 'photo', 'everyone', 'about', 'everyone', 'online', 'everyone',
    'read_receipts', true, 'typing', true, 'who_can_add', 'contacts', 'disappearing_default', null))
    || jsonb_build_object('message_policy', (select p.message_policy from public.profiles p where p.user_id = v_uid),
       'phone_discoverable', exists (select 1 from public.member_phone_discovery d where d.user_id = v_uid));
end $$;

create or replace function public.member_privacy_set(p_patch jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := public.chat_actor(false);
  v_vis text[] := array['everyone', 'contacts', 'nobody'];
begin
  insert into public.member_privacy (user_id) values (v_uid) on conflict do nothing;
  update public.member_privacy set
    last_seen = case when p_patch->>'last_seen' = any(v_vis) then p_patch->>'last_seen' else last_seen end,
    photo = case when p_patch->>'photo' = any(v_vis) then p_patch->>'photo' else photo end,
    about = case when p_patch->>'about' = any(v_vis) then p_patch->>'about' else about end,
    online = case when p_patch->>'online' = any(v_vis) then p_patch->>'online' else online end,
    who_can_add = case when p_patch->>'who_can_add' = any(v_vis) then p_patch->>'who_can_add' else who_can_add end,
    read_receipts = coalesce((p_patch->>'read_receipts')::boolean, read_receipts),
    typing = coalesce((p_patch->>'typing')::boolean, typing),
    disappearing_default = case when p_patch ? 'disappearing_default' then nullif((p_patch->>'disappearing_default')::integer, 0) else disappearing_default end
  where user_id = v_uid;
  if p_patch->>'message_policy' in ('everyone', 'following', 'nobody') then
    update public.profiles set message_policy = p_patch->>'message_policy' where user_id = v_uid;
  end if;
end $$;

create or replace function public.chat_presence_ping()
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then return; end if;
  insert into public.member_presence (user_id, last_seen_at) select auth.uid(), now()
    where exists (select 1 from public.profiles p where p.user_id = auth.uid())
    on conflict (user_id) do update set last_seen_at = now();
end $$;

create or replace function public.chat_phone_set(p_hash text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := public.chat_actor(false);
begin
  if p_hash is null or p_hash = '' then
    delete from public.member_phone_discovery where user_id = v_uid;
    return;
  end if;
  if p_hash !~ '^[0-9a-f]{64}$' then perform public.chat_fail('invalid'); end if;
  delete from public.member_phone_discovery where phone_hash = p_hash and user_id <> v_uid;
  insert into public.member_phone_discovery (user_id, phone_hash) values (v_uid, p_hash)
    on conflict (user_id) do update set phone_hash = excluded.phone_hash;
end $$;

-- Finds members who chose to be found by phone. Hashes only; capped per call and per day.
create or replace function public.chat_phone_lookup(p_hashes text[])
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := public.chat_actor(true);
begin
  if coalesce(cardinality(p_hashes), 0) = 0 then return '[]'::jsonb; end if;
  if cardinality(p_hashes) > 1000 then perform public.chat_fail('invalid'); end if;
  if (select coalesce(sum(l.hashes), 0) from public.chat_lookup_log l where l.user_id = v_uid and l.kind = 'phone' and l.created_at > now() - interval '1 day') + cardinality(p_hashes) > 3000 then
    perform public.chat_fail('rate_limited');
  end if;
  insert into public.chat_lookup_log (user_id, kind, hashes) values (v_uid, 'phone', cardinality(p_hashes));
  return coalesce((select jsonb_agg(jsonb_build_object('hash', d.phone_hash, 'user_id', p.user_id, 'handle', p.handle, 'display_name', p.display_name,
      'avatar_key', case when public.chat_privacy_allows(p.user_id, v_uid, 'photo') then p.avatar_key end))
    from public.member_phone_discovery d join public.profiles p on p.user_id = d.user_id and p.deleted_at is null
    where d.phone_hash = any(p_hashes) and d.user_id <> v_uid and not public.member_blocked_between(d.user_id, v_uid)), '[]'::jsonb);
end $$;

-- ---------------------------------------------------------------------------
-- 7. Reports and staff moderation
-- ---------------------------------------------------------------------------

insert into public.admin_notification_events (key, label, description, urgent, sort_order) values
  ('report.chat', 'Chat report', 'A member reported a message, person or group in Square chats', false, 75)
on conflict (key) do nothing;
insert into public.admin_notification_rules (event_key, role_id, enabled, urgent)
select 'report.chat', r.id, true, false from public.staff_roles r where r.name in ('Owner', 'Super admin', 'Community manager')
on conflict do nothing;

create or replace function public.chat_report(p_target_kind text, p_conversation uuid, p_message uuid, p_user uuid, p_reason text, p_details text, p_evidence jsonb default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := public.chat_actor(false);
  v_id uuid;
  v_conv uuid := p_conversation;
  v_target uuid := p_user;
begin
  if (select count(*) from public.chat_reports r where r.reporter_id = v_uid and r.created_at > now() - interval '1 day') >= 30 then perform public.chat_fail('rate_limited'); end if;
  if p_message is not null then
    select m.conversation_id, coalesce(v_target, m.sender_id) into v_conv, v_target from public.chat_messages m where m.id = p_message;
  end if;
  if v_conv is not null and not public.chat_is_member(v_conv)
     and not exists (select 1 from public.chat_conversations c where c.id = v_conv and c.visibility = 'public') then
    perform public.chat_fail('not_member');
  end if;
  insert into public.chat_reports (reporter_id, target_kind, conversation_id, message_id, target_user, reason, details, evidence)
    values (v_uid, p_target_kind, v_conv, p_message, v_target, p_reason, left(nullif(btrim(coalesce(p_details, '')), ''), 1000), p_evidence)
    returning id into v_id;
  perform public.staff_notify('report.chat', 'New chat report', 'Reason: ' || replace(p_reason, '_', ' '), '/admin/chat-moderation', null, 'chat_report', v_id);
  return v_id;
end $$;

create or replace function public.staff_chat_guard()
returns uuid language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.chat_is_staff() then raise exception using errcode = '42501', message = 'forbidden'; end if;
  return auth.uid();
end $$;
revoke all on function public.staff_chat_guard() from public, anon, authenticated;

create or replace function public.staff_chat_overview()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_staff uuid := public.staff_chat_guard();
  v_general uuid := public.chat_general_id();
begin
  return jsonb_build_object(
    'general', (select jsonb_build_object('id', c.id, 'title', c.title, 'about', c.about, 'photo_key', c.photo_key, 'post_policy', c.post_policy,
                  'slow_mode_seconds', c.slow_mode_seconds, 'locked', c.locked, 'rules', c.rules,
                  'members', (select count(*) from public.chat_members m where m.conversation_id = c.id))
                from public.chat_conversations c where c.id = v_general),
    'limits', (select to_jsonb(l) - 'id' from public.chat_limits l where l.id),
    'filters', (select coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'phrase', f.phrase, 'action', f.action) order by f.phrase), '[]'::jsonb) from public.chat_word_filters f),
    'channels', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'title', c.title, 'about', c.about, 'disabled', c.disabled_at is not null,
                   'members', (select count(*) from public.chat_members m where m.conversation_id = c.id)) order by c.created_at), '[]'::jsonb)
                 from public.chat_conversations c where c.kind = 'channel' and c.removed_at is null),
    'stats', jsonb_build_object(
      'open_reports', (select count(*) from public.chat_reports r where r.status = 'open'),
      'groups', (select count(*) from public.chat_conversations c where c.kind = 'group' and c.removed_at is null),
      'messages_today', (select count(*) from public.chat_messages m where m.created_at > now() - interval '1 day'),
      'restricted', (select count(*) from public.chat_restrictions r where r.until is null or r.until > now()))
  );
end $$;

-- The open-report count alone, for the admin dashboards' live queue badges.
create or replace function public.staff_chat_open_reports()
returns integer language plpgsql stable security definer set search_path = '' as $$
declare
  v_staff uuid := public.staff_chat_guard();
begin
  return (select count(*)::integer from public.chat_reports r where r.status = 'open');
end $$;

create or replace function public.staff_chat_reports(p_status text default 'open', p_limit integer default 100)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_staff uuid := public.staff_chat_guard();
begin
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', r.id, 'target_kind', r.target_kind, 'reason', r.reason, 'details', r.details, 'evidence', r.evidence, 'status', r.status,
      'action', r.action, 'resolution_note', r.resolution_note, 'created_at', r.created_at, 'resolved_at', r.resolved_at,
      'reporter', (select jsonb_build_object('user_id', p.user_id, 'handle', p.handle, 'display_name', p.display_name) from public.profiles p where p.user_id = r.reporter_id),
      'target', (select jsonb_build_object('user_id', p.user_id, 'handle', p.handle, 'display_name', p.display_name,
                   'restriction', (select x.level from public.chat_restrictions x where x.user_id = p.user_id and (x.until is null or x.until > now())))
                 from public.profiles p where p.user_id = r.target_user),
      'conversation', (select jsonb_build_object('id', c.id, 'kind', c.kind, 'title', c.title, 'e2ee', c.e2ee, 'disabled', c.disabled_at is not null)
                       from public.chat_conversations c where c.id = r.conversation_id),
      'message', (select jsonb_build_object('id', m.id, 'kind', m.kind, 'body', m.body, 'deleted', m.deleted_at is not null, 'created_at', m.created_at)
                  from public.chat_messages m where m.id = r.message_id)
    ) order by r.created_at desc)
    from (select * from public.chat_reports x where (p_status is null or p_status = 'all' or x.status = p_status)
          order by x.created_at desc limit greatest(1, least(coalesce(p_limit, 100), 300))) r), '[]'::jsonb);
end $$;

-- Applies one moderation action and records it. p_hours: length of a mute or suspension (null = until lifted).
create or replace function public.staff_chat_act(p_action text, p_user uuid, p_conversation uuid, p_message uuid, p_reason text, p_hours integer default null, p_report uuid default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_staff uuid := public.staff_chat_guard();
  v_until timestamptz := case when p_hours is not null and p_hours > 0 then now() + make_interval(hours => least(p_hours, 24 * 3650)) end;
  v_reason text := btrim(coalesce(p_reason, ''));
  v_conv uuid := p_conversation;
begin
  if char_length(v_reason) < 3 then perform public.chat_fail('invalid'); end if;
  if p_action in ('warn', 'mute', 'suspend', 'ban', 'unban') and p_user is null then perform public.chat_fail('invalid'); end if;
  if p_action = 'warn' then
    perform public.member_notify(p_user, 'chat_moderation', 'A warning from Epe Lawa', 'About your chat activity: ' || v_reason, '/legal/guidelines', 'chat_moderation', null, false);
  elsif p_action in ('mute', 'suspend', 'ban') then
    insert into public.chat_restrictions (user_id, level, until, reason, set_by) values (p_user, p_action, case when p_action = 'ban' then null else v_until end, v_reason, v_staff)
      on conflict (user_id) do update set level = excluded.level, until = excluded.until, reason = excluded.reason, set_by = excluded.set_by;
    perform public.member_notify(p_user, 'chat_moderation',
      case p_action when 'mute' then 'You can read chats but not send for now' when 'suspend' then 'Your chats are suspended' else 'Your chat access was removed' end,
      v_reason, '/legal/guidelines', 'chat_moderation', null, false);
  elsif p_action = 'unban' then
    delete from public.chat_restrictions where user_id = p_user;
  elsif p_action = 'delete_message' then
    if p_message is null then perform public.chat_fail('invalid'); end if;
    select m.conversation_id into v_conv from public.chat_messages m where m.id = p_message;
    update public.chat_messages set deleted_at = now(), deleted_by = v_staff, body = null, media = null, payload = null where id = p_message;
    delete from public.chat_envelopes where message_id = p_message;
    delete from public.chat_pins where message_id = p_message;
    perform public.chat_broadcast(v_conv, 'delete', jsonb_build_object('message_id', p_message), false);
  elsif p_action in ('disable_group', 'enable_group', 'remove_group') then
    if p_conversation is null then perform public.chat_fail('invalid'); end if;
    if exists (select 1 from public.chat_conversations c where c.id = p_conversation and c.kind in ('general', 'dm', 'saved')) then perform public.chat_fail('not_allowed'); end if;
    update public.chat_conversations set
      disabled_at = case p_action when 'enable_group' then null else coalesce(disabled_at, now()) end,
      disabled_reason = case p_action when 'enable_group' then null else v_reason end,
      removed_at = case when p_action = 'remove_group' then now() else removed_at end
    where id = p_conversation;
    perform public.chat_broadcast(p_conversation, 'info', '{}'::jsonb);
  else
    perform public.chat_fail('invalid');
  end if;
  insert into public.chat_moderation_actions (user_id, conversation_id, report_id, action, reason, until, staff_id)
    values (p_user, v_conv, p_report, p_action, v_reason, v_until, v_staff);
  perform public.audit_event('staff', 'chat.' || p_action, 'chat', coalesce(p_report, p_message, v_conv, p_user), 'success',
    jsonb_build_object('user_id', p_user, 'conversation_id', v_conv, 'hours', p_hours));
end $$;

create or replace function public.staff_chat_report_resolve(p_report uuid, p_action text, p_reason text, p_hours integer default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_staff uuid := public.staff_chat_guard();
  r public.chat_reports%rowtype;
begin
  select * into r from public.chat_reports x where x.id = p_report;
  if not found then perform public.chat_fail('not_found'); end if;
  if p_action is not null and p_action <> 'dismiss' then
    perform public.staff_chat_act(p_action, r.target_user, r.conversation_id, r.message_id, p_reason, p_hours, p_report);
  end if;
  update public.chat_reports set status = case when p_action is null or p_action = 'dismiss' then 'dismissed' else 'actioned' end,
    action = coalesce(p_action, 'dismiss'), resolved_by = v_staff, resolved_at = now(), resolution_note = left(p_reason, 1000)
  where id = p_report;
end $$;

create or replace function public.staff_chat_general_update(p_patch jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_staff uuid := public.staff_chat_guard();
  v_general uuid := public.chat_general_id();
begin
  update public.chat_conversations set
    title = case when p_patch ? 'title' then btrim(p_patch->>'title') else title end,
    about = case when p_patch ? 'about' then nullif(btrim(coalesce(p_patch->>'about', '')), '') else about end,
    photo_key = case when p_patch ? 'photo_key' then nullif(p_patch->>'photo_key', '') else photo_key end,
    rules = case when p_patch ? 'rules' then nullif(btrim(coalesce(p_patch->>'rules', '')), '') else rules end,
    post_policy = case when p_patch->>'post_policy' in ('all', 'admins') then p_patch->>'post_policy' else post_policy end,
    slow_mode_seconds = coalesce((p_patch->>'slow_mode_seconds')::integer, slow_mode_seconds),
    locked = coalesce((p_patch->>'locked')::boolean, locked)
  where id = v_general;
  perform public.audit_event('staff', 'chat.general_update', 'chat', v_general, 'success', p_patch - 'rules' - 'about');
  perform public.chat_broadcast(v_general, 'info', '{}'::jsonb, false);
end $$;

-- Staff post into the General Group or a channel, as themselves or as "Epe Lawa".
-- An announcement pushes to every member.
create or replace function public.staff_chat_post(p_conversation uuid, p_body text, p_as_org boolean default true, p_announce boolean default false, p_pin boolean default false)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_staff uuid := public.staff_chat_guard();
  v_conv uuid := coalesce(p_conversation, public.chat_general_id());
  v_id uuid;
  v_created timestamptz;
begin
  if not exists (select 1 from public.chat_conversations c where c.id = v_conv and c.kind in ('general', 'channel') and c.removed_at is null) then perform public.chat_fail('not_found'); end if;
  if char_length(btrim(coalesce(p_body, ''))) not between 1 and 4000 then perform public.chat_fail('invalid'); end if;
  -- Staff with a member profile become room admins; staff accounts without one still post.
  if exists (select 1 from public.profiles p where p.user_id = v_staff and p.deleted_at is null) then
    insert into public.chat_members (conversation_id, user_id, role) values (v_conv, v_staff, 'admin')
      on conflict (conversation_id, user_id) do update set role = case when public.chat_members.role = 'owner' then 'owner' else 'admin' end;
  end if;
  insert into public.chat_messages (conversation_id, sender_id, as_org, kind, body, payload)
    values (v_conv, case when p_as_org then null else v_staff end, coalesce(p_as_org, true), 'text', btrim(p_body),
            case when p_announce then jsonb_build_object('announce', true) end)
    returning id, created_at into v_id, v_created;
  update public.chat_conversations set last_message_at = v_created where id = v_conv;
  if p_pin then
    delete from public.chat_pins where conversation_id = v_conv and message_id in (
      select message_id from public.chat_pins where conversation_id = v_conv order by created_at desc offset 4);
    insert into public.chat_pins (conversation_id, message_id, pinned_by) values (v_conv, v_id, v_staff) on conflict do nothing;
  end if;
  perform public.chat_notify(v_conv, v_id, case when p_as_org then null else v_staff end, left(btrim(p_body), 300), '{}', coalesce(p_announce, false));
  perform public.chat_broadcast(v_conv, 'message', jsonb_build_object('message_id', v_id), false);
  perform public.audit_event('staff', 'chat.post', 'chat', v_id, 'success', jsonb_build_object('conversation_id', v_conv, 'announce', p_announce, 'as_org', p_as_org));
  return v_id;
end $$;

create or replace function public.staff_chat_channel_create(p_title text, p_about text, p_photo_key text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_staff uuid := public.staff_chat_guard();
  v_id uuid;
begin
  if char_length(btrim(coalesce(p_title, ''))) not between 1 and 80 then perform public.chat_fail('invalid'); end if;
  insert into public.chat_conversations (kind, title, about, photo_key, visibility, e2ee, post_policy, created_by, last_message_at)
    values ('channel', btrim(p_title), nullif(btrim(coalesce(p_about, '')), ''), nullif(p_photo_key, ''), 'public', false, 'admins',
            (select p.user_id from public.profiles p where p.user_id = v_staff and p.deleted_at is null), now())
    returning id into v_id;
  if exists (select 1 from public.profiles p where p.user_id = v_staff and p.deleted_at is null) then
    insert into public.chat_members (conversation_id, user_id, role) values (v_id, v_staff, 'owner');
  end if;
  perform public.audit_event('staff', 'chat.channel_create', 'chat', v_id, 'success', '{}'::jsonb);
  return v_id;
end $$;

create or replace function public.staff_chat_word_filter(p_phrase text, p_action text, p_remove boolean default false)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_staff uuid := public.staff_chat_guard();
begin
  if coalesce(p_remove, false) then
    delete from public.chat_word_filters where lower(phrase) = lower(btrim(p_phrase));
  else
    insert into public.chat_word_filters (phrase, action, created_by) values (lower(btrim(p_phrase)), case when p_action = 'flag' then 'flag' else 'block' end, v_staff)
      on conflict (phrase) do update set action = excluded.action;
  end if;
end $$;

create or replace function public.staff_chat_limits_set(p_patch jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_staff uuid := public.staff_chat_guard();
begin
  update public.chat_limits set
    max_group_members = coalesce((p_patch->>'max_group_members')::integer, max_group_members),
    max_file_mb = coalesce((p_patch->>'max_file_mb')::integer, max_file_mb),
    general_retention_days = coalesce((p_patch->>'general_retention_days')::integer, general_retention_days),
    new_account_hours = coalesce((p_patch->>'new_account_hours')::integer, new_account_hours),
    new_account_daily_messages = coalesce((p_patch->>'new_account_daily_messages')::integer, new_account_daily_messages),
    edit_minutes = coalesce((p_patch->>'edit_minutes')::integer, edit_minutes),
    updated_by = v_staff
  where id;
  perform public.audit_event('staff', 'chat.limits_set', 'chat', null, 'success', p_patch);
end $$;

create or replace function public.staff_chat_groups(p_query text default null, p_limit integer default 100)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_staff uuid := public.staff_chat_guard();
begin
  return coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'kind', c.kind, 'title', c.title, 'visibility', c.visibility,
      'disabled', c.disabled_at is not null, 'disabled_reason', c.disabled_reason, 'created_at', c.created_at, 'last_message_at', c.last_message_at,
      'members', (select count(*) from public.chat_members m where m.conversation_id = c.id),
      'owner', (select p.display_name from public.chat_members m join public.profiles p on p.user_id = m.user_id where m.conversation_id = c.id and m.role = 'owner' limit 1),
      'reports', (select count(*) from public.chat_reports r where r.conversation_id = c.id and r.status = 'open')) order by c.last_message_at desc nulls last)
    from (select * from public.chat_conversations x where x.kind in ('group', 'channel') and x.removed_at is null
            and (p_query is null or btrim(p_query) = '' or x.title ilike '%' || replace(replace(btrim(p_query), '%', ''), '_', '') || '%')
          order by x.last_message_at desc nulls last limit greatest(1, least(coalesce(p_limit, 100), 300))) c), '[]'::jsonb);
end $$;

create or replace function public.staff_chat_restrictions()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_staff uuid := public.staff_chat_guard();
begin
  return coalesce((select jsonb_agg(jsonb_build_object('user_id', r.user_id, 'level', r.level, 'until', r.until, 'reason', r.reason, 'updated_at', r.updated_at,
      'handle', p.handle, 'display_name', p.display_name) order by r.updated_at desc)
    from public.chat_restrictions r join public.profiles p on p.user_id = r.user_id where r.until is null or r.until > now()), '[]'::jsonb);
end $$;

-- ---------------------------------------------------------------------------
-- 8. End-to-end encryption keys
-- ---------------------------------------------------------------------------

create or replace function public.e2ee_device_register(
  p_device_id integer, p_registration_id integer, p_identity_key text, p_signed_prekey_id integer,
  p_signed_prekey text, p_signature text, p_name text, p_prekeys jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := public.chat_actor(false);
  d public.e2ee_devices%rowtype;
  v_has_approved boolean;
  v_approved boolean;
begin
  select * into d from public.e2ee_devices x where x.user_id = v_uid and x.device_id = p_device_id;
  v_has_approved := exists (select 1 from public.e2ee_devices x where x.user_id = v_uid and x.device_id <> p_device_id and x.approved_at is not null and x.revoked_at is null);
  if (select count(*) from public.e2ee_devices x where x.user_id = v_uid and x.revoked_at is null and x.device_id <> p_device_id) >= 5 then
    perform public.chat_fail('device_limit');
  end if;
  if d.device_id is not null and d.identity_key = p_identity_key and d.revoked_at is null then
    update public.e2ee_devices set registration_id = p_registration_id, signed_prekey_id = p_signed_prekey_id, signed_prekey = p_signed_prekey,
      signed_prekey_signature = p_signature, name = coalesce(left(p_name, 80), name), last_seen_at = now()
      where user_id = v_uid and device_id = p_device_id;
  else
    -- A new or reinstalled device: approved straight away only if it is the first one.
    delete from public.e2ee_devices where user_id = v_uid and device_id = p_device_id;
    insert into public.e2ee_devices (user_id, device_id, registration_id, identity_key, signed_prekey_id, signed_prekey, signed_prekey_signature, name, approved_at)
      values (v_uid, p_device_id, p_registration_id, p_identity_key, p_signed_prekey_id, p_signed_prekey, p_signature, left(p_name, 80),
              case when v_has_approved then null else now() end);
    if v_has_approved then
      perform public.member_notify(v_uid, 'chat_moderation', 'New device wants your chats', coalesce(left(p_name, 80), 'A new device') || ' is waiting for approval from one of your phones.', '/me/devices', 'e2ee_device', null, false);
    end if;
  end if;
  if p_prekeys is not null and jsonb_typeof(p_prekeys) = 'array' then
    insert into public.e2ee_prekeys (user_id, device_id, key_id, public_key)
    select v_uid, p_device_id, (k->>'id')::integer, k->>'key' from jsonb_array_elements(p_prekeys) k limit 200
    on conflict (user_id, device_id, key_id) do update set public_key = excluded.public_key;
  end if;
  select approved_at is not null into v_approved from public.e2ee_devices where user_id = v_uid and device_id = p_device_id;
  return jsonb_build_object('approved', v_approved, 'prekeys', (select count(*) from public.e2ee_prekeys k where k.user_id = v_uid and k.device_id = p_device_id));
end $$;

create or replace function public.e2ee_prekeys_add(p_device_id integer, p_prekeys jsonb)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := public.chat_actor(false);
begin
  if not exists (select 1 from public.e2ee_devices d where d.user_id = v_uid and d.device_id = p_device_id and d.revoked_at is null) then perform public.chat_fail('not_found'); end if;
  insert into public.e2ee_prekeys (user_id, device_id, key_id, public_key)
  select v_uid, p_device_id, (k->>'id')::integer, k->>'key' from jsonb_array_elements(coalesce(p_prekeys, '[]'::jsonb)) k limit 200
  on conflict (user_id, device_id, key_id) do update set public_key = excluded.public_key;
  return (select count(*) from public.e2ee_prekeys k where k.user_id = v_uid and k.device_id = p_device_id);
end $$;

create or replace function public.e2ee_status(p_device_id integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := public.chat_actor(false);
  d public.e2ee_devices%rowtype;
begin
  select * into d from public.e2ee_devices x where x.user_id = v_uid and x.device_id = p_device_id;
  update public.e2ee_devices set last_seen_at = now() where user_id = v_uid and device_id = p_device_id;
  return jsonb_build_object(
    'registered', d.device_id is not null, 'approved', d.approved_at is not null, 'revoked', d.revoked_at is not null, 'identity_key', d.identity_key,
    'prekeys', (select count(*) from public.e2ee_prekeys k where k.user_id = v_uid and k.device_id = p_device_id),
    'pending', (select coalesce(jsonb_agg(jsonb_build_object('device_id', x.device_id, 'name', x.name, 'identity_key', x.identity_key, 'created_at', x.created_at)), '[]'::jsonb)
                from public.e2ee_devices x where x.user_id = v_uid and x.approved_at is null and x.revoked_at is null and x.device_id <> p_device_id),
    'backup', exists (select 1 from public.e2ee_backups b where b.user_id = v_uid));
end $$;

create or replace function public.e2ee_devices_mine()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := public.chat_actor(false);
begin
  return coalesce((select jsonb_agg(jsonb_build_object('device_id', d.device_id, 'name', d.name, 'identity_key', d.identity_key, 'approved', d.approved_at is not null,
      'revoked', d.revoked_at is not null, 'last_seen_at', d.last_seen_at, 'created_at', d.created_at) order by d.created_at)
    from public.e2ee_devices d where d.user_id = v_uid and d.revoked_at is null), '[]'::jsonb);
end $$;

-- Approval and removal are only accepted from an already-approved device of the same account.
create or replace function public.e2ee_device_decide(p_my_device integer, p_device_id integer, p_approve boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := public.chat_actor(false);
  v_n integer;
begin
  if not exists (select 1 from public.e2ee_devices d where d.user_id = v_uid and d.device_id = p_my_device and d.approved_at is not null and d.revoked_at is null) then
    perform public.chat_fail('not_allowed');
  end if;
  if p_approve then
    update public.e2ee_devices set approved_at = now(), approved_by_device = p_my_device where user_id = v_uid and device_id = p_device_id and revoked_at is null;
    get diagnostics v_n = row_count;
  else
    update public.e2ee_devices set revoked_at = now() where user_id = v_uid and device_id = p_device_id;
    get diagnostics v_n = row_count;
    delete from public.e2ee_prekeys where user_id = v_uid and device_id = p_device_id;
    delete from public.chat_envelopes where recipient_id = v_uid and recipient_device = p_device_id;
  end if;
  if v_n = 0 then perform public.chat_fail('not_found'); end if;
end $$;

-- A device signing itself out removes its own keys.
create or replace function public.e2ee_device_retire(p_device_id integer)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then return; end if;
  update public.e2ee_devices set revoked_at = now() where user_id = v_uid and device_id = p_device_id;
  delete from public.e2ee_prekeys where user_id = v_uid and device_id = p_device_id;
  delete from public.chat_envelopes where recipient_id = v_uid and recipient_device = p_device_id;
end $$;

-- Approved devices of these members (for fan-out), without using up prekeys.
create or replace function public.e2ee_devices_of(p_users uuid[])
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := public.chat_actor(false);
begin
  if coalesce(cardinality(p_users), 0) > 1100 then perform public.chat_fail('invalid'); end if;
  return coalesce((select jsonb_agg(jsonb_build_object('user_id', d.user_id, 'device_id', d.device_id, 'identity_key', d.identity_key))
    from public.e2ee_devices d
    where d.user_id = any(p_users) and d.approved_at is not null and d.revoked_at is null
      and (d.user_id = v_uid or exists (select 1 from public.chat_members a join public.chat_members b on b.conversation_id = a.conversation_id
            where a.user_id = v_uid and b.user_id = d.user_id))), '[]'::jsonb);
end $$;

-- Pre-key bundles for specific devices: [{"u": uuid, "d": device}]. Each one-time prekey is handed out once.
create or replace function public.e2ee_bundles(p_targets jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := public.chat_actor(false);
  t jsonb;
  d public.e2ee_devices%rowtype;
  k public.e2ee_prekeys%rowtype;
  v_out jsonb := '[]'::jsonb;
begin
  if p_targets is null or jsonb_typeof(p_targets) <> 'array' or jsonb_array_length(p_targets) > 300 then perform public.chat_fail('invalid'); end if;
  for t in select * from jsonb_array_elements(p_targets) loop
    select * into d from public.e2ee_devices x where x.user_id = (t->>'u')::uuid and x.device_id = (t->>'d')::integer and x.approved_at is not null and x.revoked_at is null;
    continue when not found;
    continue when d.user_id <> v_uid and not exists (select 1 from public.chat_members a join public.chat_members b on b.conversation_id = a.conversation_id
                                                     where a.user_id = v_uid and b.user_id = d.user_id);
    delete from public.e2ee_prekeys x where (x.user_id, x.device_id, x.key_id) = (
      select y.user_id, y.device_id, y.key_id from public.e2ee_prekeys y where y.user_id = d.user_id and y.device_id = d.device_id order by y.key_id limit 1 for update skip locked)
      returning * into k;
    v_out := v_out || jsonb_build_object('user_id', d.user_id, 'device_id', d.device_id, 'registration_id', d.registration_id, 'identity_key', d.identity_key,
      'signed_prekey', jsonb_build_object('id', d.signed_prekey_id, 'key', d.signed_prekey, 'signature', d.signed_prekey_signature),
      'prekey', case when k.key_id is not null then jsonb_build_object('id', k.key_id, 'key', k.public_key) end);
    k := null;
  end loop;
  return v_out;
end $$;

create or replace function public.e2ee_backup_put(p_ciphertext text, p_kdf jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := public.chat_actor(false);
begin
  insert into public.e2ee_backups (user_id, ciphertext, kdf) values (v_uid, p_ciphertext, p_kdf)
    on conflict (user_id) do update set ciphertext = excluded.ciphertext, kdf = excluded.kdf;
end $$;

create or replace function public.e2ee_backup_get()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('ciphertext', b.ciphertext, 'kdf', b.kdf, 'updated_at', b.updated_at) from public.e2ee_backups b where b.user_id = auth.uid();
$$;

create or replace function public.e2ee_backup_delete()
returns void language sql security definer set search_path = '' as $$
  delete from public.e2ee_backups where user_id = auth.uid();
$$;

-- ---------------------------------------------------------------------------
-- 9. Housekeeping: disappearing messages, General Group retention, old envelopes
-- ---------------------------------------------------------------------------

create or replace function public.chat_purge()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_expired integer;
  v_old integer;
  v_days integer;
begin
  delete from public.chat_messages where id in (select id from public.chat_messages where expires_at < now() limit 20000);
  get diagnostics v_expired = row_count;
  select l.general_retention_days into v_days from public.chat_limits l where l.id;
  v_old := 0;
  if coalesce(v_days, 0) > 0 then
    delete from public.chat_messages where id in (
      select m.id from public.chat_messages m join public.chat_conversations c on c.id = m.conversation_id
      where c.kind = 'general' and m.created_at < now() - make_interval(days => v_days)
        and not exists (select 1 from public.chat_pins p where p.message_id = m.id) limit 20000);
    get diagnostics v_old = row_count;
  end if;
  delete from public.chat_envelopes where created_at < now() - interval '30 days';
  delete from public.chat_lookup_log where created_at < now() - interval '3 days';
  delete from public.chat_join_requests where status <> 'pending' and decided_at < now() - interval '30 days';
  delete from public.member_presence where last_seen_at < now() - interval '400 days';
  return jsonb_build_object('expired', v_expired, 'retention', v_old);
end $$;
revoke all on function public.chat_purge() from public, anon, authenticated;
grant execute on function public.chat_purge() to service_role;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'epe-chat-purge';
    perform cron.schedule('epe-chat-purge', '*/15 * * * *', $c$set statement_timeout = '60s'; select public.chat_purge()$c$);
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 10. Grants: members call the chat functions; staff functions check inside.
-- ---------------------------------------------------------------------------

do $$
declare
  r record;
begin
  for r in
    select p.oid::regprocedure as sig, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in (
      'chat_open_dm', 'chat_saved_id', 'chat_group_create', 'chat_group_update', 'chat_members_add', 'chat_member_set_role', 'chat_member_remove',
      'chat_unban', 'chat_leave', 'chat_invite_link', 'chat_invite_preview', 'chat_join', 'chat_join_requests_list', 'chat_join_decide', 'chat_send',
      'chat_message_edit', 'chat_message_delete', 'chat_react', 'chat_star', 'chat_pin', 'chat_poll_vote', 'chat_mark_read', 'chat_member_set',
      'chat_inbox', 'chat_unread_total', 'chat_messages_page', 'chat_message_get', 'chat_info', 'chat_discover', 'chat_search', 'chat_starred',
      'chat_member_search', 'member_privacy_get', 'member_privacy_set', 'chat_presence_ping', 'chat_phone_set', 'chat_phone_lookup', 'chat_report',
      'staff_chat_overview', 'staff_chat_open_reports', 'staff_chat_reports', 'staff_chat_act', 'staff_chat_report_resolve', 'staff_chat_general_update', 'staff_chat_post',
      'staff_chat_channel_create', 'staff_chat_word_filter', 'staff_chat_limits_set', 'staff_chat_groups', 'staff_chat_restrictions',
      'e2ee_device_register', 'e2ee_prekeys_add', 'e2ee_status', 'e2ee_devices_mine', 'e2ee_device_decide', 'e2ee_device_retire', 'e2ee_devices_of',
      'e2ee_bundles', 'e2ee_backup_put', 'e2ee_backup_get', 'e2ee_backup_delete')
  loop
    execute format('revoke all on function %s from public, anon', r.sig);
    execute format('grant execute on function %s to authenticated', r.sig);
  end loop;
end $$;
