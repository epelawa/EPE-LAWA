-- Member privacy settings, enforced everywhere they show (turn 132).
--
-- Members can now set their privacy from Me -> Privacy in the app. The
-- settings already existed in public.member_privacy; this makes the server
-- honour all of them:
--
-- * Online: "online" shows only to the people the member allows, and only
--   when the viewer shares theirs too (like last seen). Before, anyone who
--   could see last seen could also see "online".
-- * Last seen: unchanged rule (both people must share it), now in one helper.
-- * Read receipts: they work both ways. Turn yours off and other people's
--   blue ticks / "seen" disappear for you too. Your own read position is
--   always returned to you.
-- * chat_presence_many(): the online dots in the Square list, for people you
--   already have a private chat with, under the same rules.

-- What a viewer may see of someone's presence: the time while they're active
-- (< 90 s, shown as "online") needs the online setting; older times need last seen.
create or replace function public.chat_presence_visible(p_owner uuid, p_viewer uuid)
returns timestamptz language sql stable security definer set search_path = '' as $$
  select case
    when pr.last_seen_at > now() - interval '90 seconds' then
      case when public.chat_privacy_allows(p_owner, p_viewer, 'online') and public.chat_privacy_allows(p_viewer, p_owner, 'online') then pr.last_seen_at end
    else
      case when public.chat_privacy_allows(p_owner, p_viewer, 'last_seen') and public.chat_privacy_allows(p_viewer, p_owner, 'last_seen') then pr.last_seen_at end
  end
  from public.member_presence pr where pr.user_id = p_owner;
$$;
revoke all on function public.chat_presence_visible(uuid, uuid) from public, anon, authenticated;

create or replace function public.chat_info(p_conversation uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := public.chat_actor(false);
  c public.chat_conversations%rowtype;
  m public.chat_members%rowtype;
  v_peer uuid;
  v_admin boolean;
  -- Read receipts work both ways: turn yours off and you stop seeing other people's.
  v_receipts boolean := coalesce((select x.read_receipts from public.member_privacy x where x.user_id = auth.uid()), true);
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
        'last_seen_at', public.chat_presence_visible(p.user_id, v_uid),
        'send_block', public.dm_block_reason(p.user_id, not exists (select 1 from public.chat_messages x where x.conversation_id = c.id and x.kind <> 'system')),
        'blocked_by_me', exists (select 1 from public.member_blocks b where b.blocker_id = v_uid and b.blocked_id = p.user_id))
      from public.profiles p where p.user_id = v_peer) end,
    'members_count', (select count(*) from public.chat_members y where y.conversation_id = c.id),
    -- Large rooms list only admins; groups and DMs list everyone (for receipts and mentions).
    'members', (select coalesce(jsonb_agg(jsonb_build_object('user_id', y.user_id, 'role', y.role, 'handle', p.handle, 'display_name', p.display_name,
        'avatar_key', case when public.chat_privacy_allows(p.user_id, v_uid, 'photo') then p.avatar_key end,
        'verified', coalesce(p.is_verified and p.verified_at is not null, false),
        'last_read_at', case when y.user_id = v_uid or (coalesce(pv.read_receipts, true) and v_receipts) then y.last_read_at end,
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

-- Online dots for the Square list: only people you share a private chat with,
-- at most 200 per call, under the rules above.
create or replace function public.chat_presence_many(p_users uuid[])
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := public.chat_actor(false);
begin
  if coalesce(cardinality(p_users), 0) = 0 then return '[]'::jsonb; end if;
  if cardinality(p_users) > 200 then perform public.chat_fail('invalid'); end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('user_id', u.id, 'online', true))
    from (select distinct x as id from unnest(p_users) x) u
    where u.id <> v_uid
      and exists (select 1 from public.chat_conversations c join public.chat_members m on m.conversation_id = c.id and m.user_id = v_uid
                  where c.kind = 'dm' and c.removed_at is null
                    and ((c.dm_low = v_uid and c.dm_high = u.id) or (c.dm_high = v_uid and c.dm_low = u.id)))
      and public.chat_presence_visible(u.id, v_uid) > now() - interval '90 seconds'
  ), '[]'::jsonb);
end $$;
revoke all on function public.chat_presence_many(uuid[]) from public, anon;
grant execute on function public.chat_presence_many(uuid[]) to authenticated;
