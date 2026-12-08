-- Turn 117: chat polish.
-- 1. A message deleted for everyone leaves nothing behind: the chat list shows
--    the message before it, never "Message deleted".
-- 2. Stickers (image and short looping video) in rooms the server can read.
--    In encrypted chats a sticker is just encrypted content, so nothing changes there.
-- 3. @all / @everyone: in encrypted groups the phone lists every member as
--    mentioned (the server can't read the text). In the open rooms (General
--    Group, channels) an admin's @all notifies everyone like an announcement.
--    "all", "everyone" and "here" can no longer be taken as usernames.
-- 4. Personal QR codes: everyone has a private friend code. Scanning it makes the
--    two people friends (they follow each other), which also opens "people I
--    follow" message settings to each other. The code can be reset at any time.

-- 1. Chat list preview skips deleted messages.
do $$
declare
  v_def text := pg_get_functiondef('public.chat_inbox()'::regprocedure);
  v_old text := $x$and not exists (select 1 from public.chat_hidden_messages h where h.user_id = v_uid and h.message_id = x.id)$x$;
  v_new text;
begin
  v_new := replace(v_def, v_old, v_old || ' and x.deleted_at is null');
  if v_new = v_def then raise exception 'chat_inbox: expected text not found'; end if;
  execute v_new;
end $$;

-- 2. Sticker messages.
alter table public.chat_messages drop constraint if exists chat_messages_kind_check;
alter table public.chat_messages add constraint chat_messages_kind_check
  check (kind in ('text', 'image', 'video', 'voice', 'document', 'location', 'poll', 'share', 'sticker', 'system', 'e2ee'));

do $$
declare
  v_sig regprocedure := 'public.chat_send(uuid,text,text,jsonb,jsonb,uuid,boolean,uuid[],jsonb,integer)'::regprocedure;
  v_def text := pg_get_functiondef(v_sig);
  v_new text;
begin
  v_new := replace(v_def, $x$'poll', 'share') then perform$x$, $x$'poll', 'share', 'sticker') then perform$x$);
  v_new := replace(v_new, $x$when p_kind = 'location' then 'Location'$x$, $x$when p_kind = 'location' then 'Location' when p_kind = 'sticker' then 'Sticker'$x$);
  -- @all from an admin in an open room notifies everyone (an announcement).
  v_new := replace(v_new, $x$perform public.chat_notify(p_conversation, v_id, v_uid, v_preview, v_mentions, false);$x$,
    $x$perform public.chat_notify(p_conversation, v_id, v_uid, v_preview, v_mentions,
    not c.e2ee and coalesce(v_body, '') ~* '(^|\s)@(all|everyone)([^a-z0-9_]|$)' and (m.role in ('owner', 'admin') or v_is_staff));$x$);
  if position($x$'share', 'sticker') then perform$x$ in v_new) = 0
     or position($x$then 'Sticker'$x$ in v_new) = 0
     or position($x$@(all|everyone)$x$ in v_new) = 0 then
    raise exception 'chat_send: expected text not found';
  end if;
  execute v_new;
end $$;

-- 3. Usernames that read as "everyone".
do $$
declare
  v_def text := pg_get_functiondef('public.handle_is_reserved(text)'::regprocedure);
  v_new text := replace(v_def, $x$'deleted'$x$, $x$'deleted', 'all', 'everyone', 'here'$x$);
begin
  if v_new = v_def then raise exception 'handle_is_reserved: expected text not found'; end if;
  execute v_new;
end $$;

-- 4. Friend codes.
create table if not exists public.member_friend_codes (
  user_id uuid primary key references auth.users(id) on delete cascade,
  code text not null unique check (code ~ '^[a-z0-9]{16}$'),
  created_at timestamptz not null default now()
);
alter table public.member_friend_codes enable row level security;
revoke all on public.member_friend_codes from anon, authenticated;

create or replace function public.friend_code_mine(p_reset boolean default false)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_code text;
begin
  if v_uid is null then raise exception using errcode = 'P0001', message = 'sign_in'; end if;
  if not public.is_member_active() then raise exception using errcode = 'P0001', message = 'profile_required'; end if;
  select f.code into v_code from public.member_friend_codes f where f.user_id = v_uid;
  if v_code is null or coalesce(p_reset, false) then
    v_code := left(replace(gen_random_uuid()::text, '-', ''), 16);
    insert into public.member_friend_codes (user_id, code) values (v_uid, v_code)
      on conflict (user_id) do update set code = excluded.code, created_at = now();
  end if;
  return v_code;
end;
$$;

create or replace function public.friend_add_by_code(p_code text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_owner uuid;
  p public.profiles%rowtype;
begin
  if v_uid is null then raise exception using errcode = 'P0001', message = 'sign_in'; end if;
  if not public.is_member_active() then raise exception using errcode = 'P0001', message = 'profile_required'; end if;
  if public.is_member_banned() then raise exception using errcode = 'P0001', message = 'restricted'; end if;
  select f.user_id into v_owner from public.member_friend_codes f where f.code = lower(btrim(coalesce(p_code, '')));
  if v_owner is null then raise exception using errcode = 'P0001', message = 'friend_code_invalid'; end if;
  if v_owner = v_uid then raise exception using errcode = 'P0001', message = 'self'; end if;
  select * into p from public.profiles x where x.user_id = v_owner and x.deleted_at is null;
  if not found then raise exception using errcode = 'P0001', message = 'unavailable'; end if;
  if public.member_blocked_between(v_uid, v_owner) then raise exception using errcode = 'P0001', message = 'blocked'; end if;
  -- Scanning many codes in a row looks like scraping.
  if (select count(*) from public.member_follows f where f.follower_id = v_uid and f.created_at > now() - interval '1 hour') >= 60 then
    raise exception using errcode = 'P0001', message = 'rate_limited';
  end if;
  insert into public.member_follows (follower_id, followee_id) values (v_uid, v_owner) on conflict do nothing;
  insert into public.member_follows (follower_id, followee_id) values (v_owner, v_uid) on conflict do nothing;
  return jsonb_build_object('user_id', p.user_id, 'handle', p.handle, 'display_name', p.display_name, 'avatar_key', p.avatar_key,
    'verified', coalesce(p.is_verified and p.verified_at is not null and p.verified_at <= now(), false));
end;
$$;

create or replace function public.friends_list()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then return '[]'::jsonb; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('user_id', p.user_id, 'handle', p.handle, 'display_name', p.display_name,
             'avatar_key', p.avatar_key, 'verified', coalesce(p.is_verified and p.verified_at is not null and p.verified_at <= now(), false), 'since', greatest(a.created_at, b.created_at))
           order by lower(p.display_name))
    from public.member_follows a
    join public.member_follows b on b.follower_id = a.followee_id and b.followee_id = a.follower_id
    join public.profiles p on p.user_id = a.followee_id and p.deleted_at is null
    where a.follower_id = v_uid and not public.member_blocked_between(v_uid, p.user_id)
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.friend_code_mine(boolean) from public, anon;
revoke all on function public.friend_add_by_code(text) from public, anon;
revoke all on function public.friends_list() from public, anon;
grant execute on function public.friend_code_mine(boolean) to authenticated;
grant execute on function public.friend_add_by_code(text) to authenticated;
grant execute on function public.friends_list() to authenticated;
