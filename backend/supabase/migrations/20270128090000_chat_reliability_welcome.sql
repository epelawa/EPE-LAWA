-- T133: chat reliability, member lists for everyone, welcome messages.
--
-- 1. chat_send(..., p_client_id): every message carries the phone's own id for it.
--    Sending the same message again (a retry after the reply was lost on a bad
--    connection) returns the first copy instead of posting it twice.
-- 2. Envelope requests: a message sent before the recipient's phone was set up
--    has nothing that phone can open. The phone asks for it; the sender's phone
--    re-encrypts it from its own copy the next time it is online.
-- 3. chat_members_list(): every member can see who is in a group, the General
--    chat or a channel (searchable, in pages), not only the admins.
-- 4. A new member is welcomed by name (tagged) and the chat's admins are told.

-- ---------------------------------------------------------------------------
-- 1. One message, once.
-- ---------------------------------------------------------------------------
alter table public.chat_messages add column if not exists client_id uuid;
create unique index if not exists chat_messages_sender_client_idx
  on public.chat_messages (sender_id, client_id) where client_id is not null;

do $$
declare
  v_old regprocedure := 'public.chat_send(uuid,text,text,jsonb,jsonb,uuid,boolean,uuid[],jsonb,integer)'::regprocedure;
  v_def text := pg_get_functiondef(v_old);
  v_new text;
begin
  v_new := replace(v_def, 'p_device integer DEFAULT NULL::integer)', 'p_device integer DEFAULT NULL::integer, p_client_id uuid DEFAULT NULL::uuid)');
  v_new := replace(v_new, $x$if not found then perform public.chat_fail('not_member'); end if;$x$,
    $x$if not found then perform public.chat_fail('not_member'); end if;
  -- Sent again after a lost reply: the first copy is the answer, nothing is posted twice.
  if p_client_id is not null then
    select x.id, x.created_at into v_id, v_created from public.chat_messages x where x.sender_id = v_uid and x.client_id = p_client_id;
    if v_id is not null then return jsonb_build_object('id', v_id, 'created_at', v_created, 'duplicate', true); end if;
  end if;$x$);
  v_new := replace(v_new, 'reply_to, forwarded, mentions, expires_at)', 'reply_to, forwarded, mentions, expires_at, client_id)');
  v_new := replace(v_new, $x$make_interval(secs => c.disappearing_seconds) end)$x$, $x$make_interval(secs => c.disappearing_seconds) end, p_client_id)$x$);
  if position('p_client_id uuid DEFAULT' in v_new) = 0 or position('x.client_id = p_client_id' in v_new) = 0
     or position('expires_at, client_id)' in v_new) = 0 or position('end, p_client_id)' in v_new) = 0 then
    raise exception 'chat_send: expected text not found';
  end if;
  execute v_new;
  execute format('drop function %s', v_old);
end $$;
revoke all on function public.chat_send(uuid, text, text, jsonb, jsonb, uuid, boolean, uuid[], jsonb, integer, uuid) from public, anon;
grant execute on function public.chat_send(uuid, text, text, jsonb, jsonb, uuid, boolean, uuid[], jsonb, integer, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. "Waiting for this message": ask the sender's phone to encrypt it again.
-- ---------------------------------------------------------------------------
create table if not exists public.chat_envelope_requests (
  message_id uuid not null references public.chat_messages (id) on delete cascade,
  requester_id uuid not null references public.profiles (user_id) on delete cascade,
  requester_device integer not null check (requester_device between 1 and 2147483647),
  sender_id uuid not null references public.profiles (user_id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (message_id, requester_id, requester_device)
);
create index if not exists chat_envelope_requests_sender_idx on public.chat_envelope_requests (sender_id, created_at);
create index if not exists chat_envelope_requests_requester_idx on public.chat_envelope_requests (requester_id);
alter table public.chat_envelope_requests enable row level security;
revoke all on public.chat_envelope_requests from anon, authenticated;

-- The recipient's phone: these messages arrived with nothing it can open.
create or replace function public.chat_envelope_request(p_messages uuid[], p_device integer)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := public.chat_actor(true);
  v_count integer;
begin
  if coalesce(cardinality(p_messages), 0) = 0 then return 0; end if;
  if cardinality(p_messages) > 200 then perform public.chat_fail('invalid'); end if;
  if not exists (select 1 from public.e2ee_devices d where d.user_id = v_uid and d.device_id = p_device and d.approved_at is not null and d.revoked_at is null) then
    perform public.chat_fail('device_pending');
  end if;
  insert into public.chat_envelope_requests (message_id, requester_id, requester_device, sender_id)
  select x.id, v_uid, p_device, x.sender_id
  from public.chat_messages x
  join public.chat_conversations c on c.id = x.conversation_id and c.e2ee
  where x.id = any(p_messages) and x.kind = 'e2ee' and x.deleted_at is null and x.sender_id is not null and x.sender_id <> v_uid
    and x.created_at > now() - interval '30 days'
    and exists (select 1 from public.chat_members m where m.conversation_id = x.conversation_id and m.user_id = v_uid)
  on conflict do nothing;
  get diagnostics v_count = row_count;
  return v_count;
end $$;

-- The sender's phone: what others are waiting for (only messages this phone sent).
create or replace function public.chat_envelope_requests_pending(p_device integer)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := public.chat_actor(false);
begin
  return coalesce((select jsonb_agg(jsonb_build_object('message_id', r.message_id, 'conversation_id', x.conversation_id,
      'user_id', r.requester_id, 'device_id', r.requester_device) order by r.created_at)
    from (select * from public.chat_envelope_requests q where q.sender_id = v_uid order by q.created_at limit 200) r
    join public.chat_messages x on x.id = r.message_id and x.deleted_at is null and x.sender_device is not distinct from p_device), '[]'::jsonb);
end $$;

-- The sender's phone hands over the new envelopes; the waiting phones are told.
create or replace function public.chat_envelope_fulfil(p_message uuid, p_envelopes jsonb)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := public.chat_actor(true);
  x public.chat_messages%rowtype;
  v_count integer;
begin
  select * into x from public.chat_messages y where y.id = p_message;
  if not found or x.sender_id is distinct from v_uid or x.deleted_at is not null then perform public.chat_fail('not_allowed'); end if;
  if p_envelopes is null or jsonb_typeof(p_envelopes) <> 'array' or jsonb_array_length(p_envelopes) > 200 then perform public.chat_fail('invalid'); end if;
  insert into public.chat_envelopes (message_id, recipient_id, recipient_device, type, body)
  select p_message, (e->>'u')::uuid, (e->>'d')::integer, (e->>'t')::smallint, e->>'b'
  from jsonb_array_elements(p_envelopes) e
  where exists (select 1 from public.chat_envelope_requests r where r.message_id = p_message
                  and r.requester_id = (e->>'u')::uuid and r.requester_device = (e->>'d')::integer)
  on conflict (message_id, recipient_id, recipient_device) do update set type = excluded.type, body = excluded.body, delivered_at = null, created_at = now();
  get diagnostics v_count = row_count;
  delete from public.chat_envelope_requests r where r.message_id = p_message
    and exists (select 1 from jsonb_array_elements(p_envelopes) e where (e->>'u')::uuid = r.requester_id and (e->>'d')::integer = r.requester_device);
  if v_count > 0 then perform public.chat_broadcast(x.conversation_id, 'edit', jsonb_build_object('message_id', p_message), false); end if;
  return v_count;
end $$;

revoke all on function public.chat_envelope_request(uuid[], integer) from public, anon;
revoke all on function public.chat_envelope_requests_pending(integer) from public, anon;
revoke all on function public.chat_envelope_fulfil(uuid, jsonb) from public, anon;
grant execute on function public.chat_envelope_request(uuid[], integer) to authenticated;
grant execute on function public.chat_envelope_requests_pending(integer) to authenticated;
grant execute on function public.chat_envelope_fulfil(uuid, jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Who is in this chat: every member can look (50 at a time, searchable).
-- ---------------------------------------------------------------------------
create or replace function public.chat_members_list(p_conversation uuid, p_query text default null, p_offset integer default 0)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := public.chat_actor(false);
  v_q text := nullif(lower(btrim(coalesce(p_query, ''))), '');
begin
  if not exists (select 1 from public.chat_members m join public.chat_conversations c on c.id = m.conversation_id
                 where m.conversation_id = p_conversation and m.user_id = v_uid and c.removed_at is null and c.kind in ('group', 'general', 'channel')) then
    perform public.chat_fail('not_member');
  end if;
  v_q := left(v_q, 40);
  return coalesce((select jsonb_agg(jsonb_build_object('user_id', y.user_id, 'role', y.role, 'handle', y.handle, 'display_name', y.display_name,
        'avatar_key', case when public.chat_privacy_allows(y.user_id, v_uid, 'photo') then y.avatar_key end, 'verified', y.verified)
      order by y.rank, y.display_name)
    from (select m.user_id, m.role, p.handle, p.display_name, p.avatar_key,
            coalesce(p.is_verified and p.verified_at is not null, false) as verified,
            case m.role when 'owner' then 0 when 'admin' then 1 else 2 end as rank
          from public.chat_members m join public.profiles p on p.user_id = m.user_id and p.deleted_at is null
          where m.conversation_id = p_conversation
            and not exists (select 1 from public.member_blocks b where b.blocker_id = v_uid and b.blocked_id = m.user_id)
            and (v_q is null or position(v_q in lower(p.display_name)) > 0 or starts_with(lower(coalesce(p.handle, '')), ltrim(v_q, '@')))
          order by case m.role when 'owner' then 0 when 'admin' then 1 else 2 end, p.display_name
          offset greatest(0, least(coalesce(p_offset, 0), 100000)) limit 50) y), '[]'::jsonb);
end $$;
revoke all on function public.chat_members_list(uuid, text, integer) from public, anon;
grant execute on function public.chat_members_list(uuid, text, integer) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Welcome, @newcomer — and the admins hear about it.
-- ---------------------------------------------------------------------------
create or replace function public.chat_member_welcome()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  c public.chat_conversations%rowtype;
  v_name text;
  v_handle text;
  v_title text;
  v_id uuid;
  a record;
begin
  if new.role = 'owner' then return new; end if;
  select * into c from public.chat_conversations x where x.id = new.conversation_id and x.removed_at is null;
  if not found or c.kind not in ('group', 'general') then return new; end if;
  -- The people a group starts with aren't "joining": no welcome burst at creation.
  if c.created_at > now() - interval '15 seconds' then return new; end if;
  select p.display_name, p.handle into v_name, v_handle from public.profiles p where p.user_id = new.user_id and p.deleted_at is null;
  if v_name is null then return new; end if;
  v_title := coalesce(nullif(btrim(c.title), ''), 'the group');
  insert into public.chat_messages (conversation_id, sender_id, kind, body, payload, mentions)
    values (c.id, null, 'system',
            left('👋 Welcome to ' || v_title || ', ' || case when v_handle is not null then '@' || v_handle else v_name end || '! Say hello and introduce yourself.', 300),
            jsonb_build_object('welcome', new.user_id, 'name', v_name, 'handle', v_handle), array[new.user_id])
    returning id into v_id;
  update public.chat_conversations set last_message_at = now() where id = c.id;
  perform public.chat_broadcast(c.id, 'message', jsonb_build_object('message_id', v_id));
  -- The newcomer is tagged: it shows under Notifications (and as a push when allowed).
  perform public.member_notify(new.user_id, 'chat_mention', left('Welcome to ' || v_title, 140),
    'You were welcomed in ' || v_title || '. Say hello!', '/chats/' || c.id::text, 'chat_message', v_id, true);
  -- The admins hear about every new member (one notification per chat until read).
  for a in select m.user_id from public.chat_members m
           where m.conversation_id = c.id and m.role in ('owner', 'admin') and m.user_id <> new.user_id limit 50
  loop
    perform public.member_notify(a.user_id, 'chat_moderation', left('New member in ' || v_title, 140),
      v_name || case when v_handle is not null then ' (@' || v_handle || ')' else '' end || ' just joined.', '/chat-info/' || c.id::text, 'chat_conversation', c.id, true);
  end loop;
  return new;
exception when others then
  -- A welcome must never stop someone from joining.
  return new;
end $$;
revoke all on function public.chat_member_welcome() from public, anon, authenticated;

drop trigger if exists chat_members_welcome on public.chat_members;
create trigger chat_members_welcome after insert on public.chat_members
  for each row execute function public.chat_member_welcome();

-- "Delete all data" (Admin → Danger zone) also empties the new request list.
do $$
declare
  v_def text := pg_get_functiondef('public.admin_danger_wipe_content(text)'::regprocedure);
  v_new text := replace(v_def, 'public.chat_lookup_log,', 'public.chat_lookup_log, public.chat_envelope_requests,');
begin
  if v_new = v_def then raise exception 'admin_danger_wipe_content: expected text not found'; end if;
  execute v_new;
end $$;

-- The sender sees its own client_id on its messages, so the app can swap the
-- "sending" bubble for the real one even when the live update arrives first
-- (no doubled bubble, no gap). Other members never see it.
do $$
declare
  v_def text := pg_get_functiondef('public.chat_message_json(public.chat_messages, uuid, integer)'::regprocedure);
  v_new text;
begin
  if position('''client_id''' in v_def) > 0 then return; end if;
  v_new := replace(v_def, '''expires_at'', p_message.expires_at,',
    '''expires_at'', p_message.expires_at, ''client_id'', case when p_message.sender_id = p_uid then p_message.client_id end,');
  if v_new = v_def then raise exception 'chat_message_json: expected text not found'; end if;
  execute v_new;
end $$;
