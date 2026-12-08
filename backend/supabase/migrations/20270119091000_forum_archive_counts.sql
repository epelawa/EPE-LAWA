-- Archived forum: media and counts (item 17).
--
-- The forum was retired into the `archive` schema (20270115090000). Two things
-- still reached into it:
--   - member_profile_card returned "threads", "posts" and "answers" counted
--     from the archive: numbers for discussions nobody can see any more
--     (no screen shows them since the forum went; the API still did).
--   - topic_follow_toggle still let members follow a forum category.
-- Both now stop, and the one leftover forum-category follow is removed.
--
-- Media: the forum never stored pictures (posts were text; only avatars, which
-- belong to profiles). Checked live on 2026-11-26: no media columns in
-- archive.forum_*, no forum storage bucket (only chat-media), and no public
-- table references the archive. Nothing to move or delete.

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
    'is_self', v_uid is not null and v_uid = p.user_id,
    'viewer_follows', v_uid is not null and exists (select 1 from public.member_follows f where f.follower_id = v_uid and f.followee_id = p.user_id),
    'follows_viewer', v_uid is not null and exists (select 1 from public.member_follows f where f.follower_id = p.user_id and f.followee_id = v_uid),
    'viewer_blocked', v_uid is not null and exists (select 1 from public.member_blocks b where b.blocker_id = v_uid and b.blocked_id = p.user_id),
    'message_block', case when v_uid is null then 'sign_in' when v_uid = p.user_id then 'self' else public.dm_block_reason(p.user_id, true) end,
    'message_policy', case when v_uid = p.user_id then p.message_policy end
  );
end;
$$;

create or replace function public.topic_follow_toggle(p_topic_type text, p_topic_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare v_exists boolean;
begin
  if auth.uid() is null then raise exception using errcode = '42501', message = 'follow_forbidden'; end if;
  -- Only news categories: the forum is retired.
  if p_topic_type is distinct from 'news_category' then
    raise exception using errcode = '22023', message = 'follow_type_invalid';
  end if;
  if p_topic_id is null or not exists (select 1 from public.categories c where c.id = p_topic_id) then
    raise exception using errcode = '22023', message = 'follow_topic_unknown';
  end if;
  select exists (select 1 from public.topic_follows
    where user_id = auth.uid() and topic_type = p_topic_type and topic_id = p_topic_id) into v_exists;
  if v_exists then
    delete from public.topic_follows where user_id = auth.uid() and topic_type = p_topic_type and topic_id = p_topic_id;
    return false;
  end if;
  insert into public.topic_follows (user_id, topic_type, topic_id) values (auth.uid(), p_topic_type, p_topic_id);
  perform public.audit_event('member', 'follow.toggle', p_topic_type, p_topic_id, 'success', jsonb_build_object('following', true));
  return true;
end;
$$;

delete from public.topic_follows where topic_type = 'forum_category';
