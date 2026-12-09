-- Chats on any phone, and chat tools (T135).
--
-- 1. Cloud history: alongside the per-device envelopes, the sending phone
--    uploads one copy of each encrypted-chat message sealed with the chat's
--    history key (AES-256-GCM on the phone). The key is kept by Epe Lawa and
--    handed only to current members, so a new or reinstalled phone shows the
--    history at once, even when no other phone is online. Members only get
--    copies of messages sent while they were in the chat; deleted, hidden and
--    expired messages are never returned, and deleting a message for everyone
--    removes its copy.
-- 2. New phones are approved straight away (no more "waiting for approval");
--    the member's other phones get a notice so a phone they don't know can be
--    removed in Me → Privacy → Chat devices.
-- 3. Tools: clear chat, delete several messages, mark as unread, remove friend.

create table if not exists public.chat_history_keys (
  conversation_id uuid primary key references public.chat_conversations (id) on delete cascade,
  key text not null check (char_length(key) between 40 and 60),
  created_at timestamptz not null default now()
);
alter table public.chat_history_keys enable row level security;
revoke all on public.chat_history_keys from public, anon, authenticated;

create table if not exists public.chat_history_copies (
  message_id uuid primary key references public.chat_messages (id) on delete cascade,
  conversation_id uuid not null references public.chat_conversations (id) on delete cascade,
  sealed text not null check (char_length(sealed) between 16 and 120000),
  updated_at timestamptz not null default now()
);
create index if not exists chat_history_copies_conversation on public.chat_history_copies (conversation_id);
alter table public.chat_history_copies enable row level security;
drop trigger if exists chat_history_copies_updated_at on public.chat_history_copies;
create trigger chat_history_copies_updated_at before update on public.chat_history_copies
  for each row execute function public.set_updated_at();
revoke all on public.chat_history_copies from public, anon, authenticated;

-- The chat's history key (made on first use). Members only.
create or replace function public.chat_history_key(p_conversation uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := public.chat_actor(false);
  v_key text;
begin
  if public.chat_role(p_conversation, v_uid) is null then perform public.chat_fail('not_member'); end if;
  if not exists (select 1 from public.chat_conversations c where c.id = p_conversation and c.e2ee) then perform public.chat_fail('not_allowed'); end if;
  select k.key into v_key from public.chat_history_keys k where k.conversation_id = p_conversation;
  if v_key is null then
    insert into public.chat_history_keys (conversation_id, key)
      values (p_conversation, encode(decode(replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''), 'hex'), 'base64'))
    on conflict (conversation_id) do nothing;
    select k.key into v_key from public.chat_history_keys k where k.conversation_id = p_conversation;
  end if;
  return v_key;
end $$;
revoke all on function public.chat_history_key(uuid) from public, anon;
grant execute on function public.chat_history_key(uuid) to authenticated;

-- The sender stores (or, after an edit, replaces) the cloud copy of a message.
create or replace function public.chat_history_put(p_message uuid, p_sealed text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := public.chat_actor(false);
  x public.chat_messages%rowtype;
begin
  select * into x from public.chat_messages m where m.id = p_message;
  if not found or x.sender_id is distinct from v_uid or x.deleted_at is not null then perform public.chat_fail('not_found'); end if;
  if p_sealed is null or char_length(p_sealed) not between 16 and 120000 then perform public.chat_fail('too_long'); end if;
  insert into public.chat_history_copies (message_id, conversation_id, sealed)
    values (p_message, x.conversation_id, p_sealed)
  on conflict (message_id) do update set sealed = excluded.sealed, updated_at = now();
end $$;
revoke all on function public.chat_history_put(uuid, text) from public, anon;
grant execute on function public.chat_history_put(uuid, text) to authenticated;

-- Cloud copies of these messages, for a phone that has no envelope for them.
create or replace function public.chat_history_get(p_conversation uuid, p_ids uuid[])
returns table (message_id uuid, sealed text, updated_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := public.chat_actor(false);
  v_joined timestamptz;
begin
  select m.joined_at into v_joined from public.chat_members m where m.conversation_id = p_conversation and m.user_id = v_uid;
  if v_joined is null then perform public.chat_fail('not_member'); end if;
  return query
    select c.message_id, c.sealed, c.updated_at
    from public.chat_history_copies c
    join public.chat_messages x on x.id = c.message_id
    where c.conversation_id = p_conversation
      and c.message_id = any (coalesce(p_ids[1:200], '{}'))
      and x.deleted_at is null
      and (x.expires_at is null or x.expires_at > now())
      and (x.created_at >= v_joined - interval '1 minute' or x.sender_id = v_uid)
      and not exists (select 1 from public.chat_hidden_messages h where h.user_id = v_uid and h.message_id = x.id);
end $$;
revoke all on function public.chat_history_get(uuid, uuid[]) from public, anon;
grant execute on function public.chat_history_get(uuid, uuid[]) to authenticated;

-- Back-fill: which of my own messages (sent before cloud copies existed) still need one.
create or replace function public.chat_history_missing(p_conversation uuid, p_ids uuid[])
returns setof uuid language plpgsql stable security definer set search_path = '' as $$
declare v_uid uuid := public.chat_actor(false);
begin
  if public.chat_role(p_conversation, v_uid) is null then perform public.chat_fail('not_member'); end if;
  return query
    select x.id from public.chat_messages x
    where x.conversation_id = p_conversation and x.id = any (coalesce(p_ids[1:200], '{}'))
      and x.sender_id = v_uid and x.deleted_at is null and x.kind = 'e2ee'
      and not exists (select 1 from public.chat_history_copies c where c.message_id = x.id);
end $$;
revoke all on function public.chat_history_missing(uuid, uuid[]) from public, anon;
grant execute on function public.chat_history_missing(uuid, uuid[]) to authenticated;

-- Deleted for everyone: the cloud copy goes too.
create or replace function public.chat_history_drop_deleted()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.deleted_at is not null and old.deleted_at is null then
    delete from public.chat_history_copies where message_id = new.id;
  end if;
  return new;
end $$;
revoke all on function public.chat_history_drop_deleted() from public, anon, authenticated;
drop trigger if exists chat_history_drop_deleted on public.chat_messages;
create trigger chat_history_drop_deleted after update of deleted_at on public.chat_messages
  for each row execute function public.chat_history_drop_deleted();

-- Clear chat (for me): every message so far is hidden on all my phones.
create or replace function public.chat_clear(p_conversation uuid)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := public.chat_actor(false);
  v_count integer;
begin
  if public.chat_role(p_conversation, v_uid) is null then perform public.chat_fail('not_member'); end if;
  insert into public.chat_hidden_messages (user_id, message_id)
    select v_uid, x.id from public.chat_messages x
    where x.conversation_id = p_conversation and x.created_at <= now() and x.deleted_at is null
  on conflict do nothing;
  get diagnostics v_count = row_count;
  update public.chat_members set last_read_at = now() where conversation_id = p_conversation and user_id = v_uid;
  return v_count;
end $$;
revoke all on function public.chat_clear(uuid) from public, anon;
grant execute on function public.chat_clear(uuid) to authenticated;

-- Several messages at once (select mode). Each one is checked like a single delete.
create or replace function public.chat_messages_delete(p_messages uuid[], p_for_everyone boolean)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  v_done integer := 0;
begin
  if coalesce(cardinality(p_messages), 0) > 200 then perform public.chat_fail('too_many'); end if;
  foreach v_id in array coalesce(p_messages, '{}') loop
    perform public.chat_message_delete(v_id, p_for_everyone);
    v_done := v_done + 1;
  end loop;
  return v_done;
end $$;
revoke all on function public.chat_messages_delete(uuid[], boolean) from public, anon;
grant execute on function public.chat_messages_delete(uuid[], boolean) to authenticated;

-- Mark as unread: the latest message from someone else counts as new again.
create or replace function public.chat_mark_unread(p_conversation uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := public.chat_actor(false);
  v_last timestamptz;
begin
  if public.chat_role(p_conversation, v_uid) is null then perform public.chat_fail('not_member'); end if;
  select max(x.created_at) into v_last from public.chat_messages x
    where x.conversation_id = p_conversation and x.sender_id is distinct from v_uid and x.deleted_at is null and x.kind <> 'system';
  if v_last is null then return; end if;
  update public.chat_members set last_read_at = v_last - interval '1 millisecond'
    where conversation_id = p_conversation and user_id = v_uid;
end $$;
revoke all on function public.chat_mark_unread(uuid) from public, anon;
grant execute on function public.chat_mark_unread(uuid) to authenticated;

-- Remove a friend (both follows go; chats and blocks are untouched).
create or replace function public.friend_remove(p_user uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception using errcode = '42501', message = 'not_signed_in'; end if;
  delete from public.member_follows
    where (follower_id = v_uid and followee_id = p_user) or (follower_id = p_user and followee_id = v_uid);
end $$;
revoke all on function public.friend_remove(uuid) from public, anon;
grant execute on function public.friend_remove(uuid) to authenticated;

-- New phones: approved straight away; the member's other phones are told.
do $$
declare
  v_sig text := 'public.e2ee_device_register(integer,integer,text,integer,text,text,text,jsonb)';
  v_def text := pg_get_functiondef(v_sig::regprocedure);
  v_new text;
begin
  if position('case when v_has_approved then null else now() end' in v_def) = 0 then return; end if;
  v_new := replace(v_def, 'case when v_has_approved then null else now() end', 'now()');
  v_new := replace(v_new, '''New device wants your chats''', '''New phone added to your chats''');
  v_new := replace(v_new, ''' is waiting for approval from one of your phones.''', ''' can now read your chats. Not you? Remove it in Me → Privacy → Chat devices and change your password.''');
  execute v_new;
end $$;

-- Danger zone "Delete all data" empties the new tables with the chats.
do $$
declare
  v_def text := pg_get_functiondef('public.admin_danger_wipe_content(text)'::regprocedure);
  v_new text;
begin
  if position('chat_history_copies' in v_def) > 0 then return; end if;
  v_new := replace(v_def, 'public.chat_envelope_requests', 'public.chat_envelope_requests, public.chat_history_copies, public.chat_history_keys');
  if v_new = v_def then raise exception 'admin_danger_wipe_content: expected text not found'; end if;
  execute v_new;
end $$;

-- Phones already waiting for approval are let in too.
update public.e2ee_devices set approved_at = now() where approved_at is null and revoked_at is null;
