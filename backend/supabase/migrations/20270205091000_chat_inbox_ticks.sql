-- The chat list shows whether THEY have seen your last message (2026-12-15 request).
--
-- chat_inbox already carries the newest message of each chat ("last"). This adds, for
-- the member asking: their own newest message in the chat ("last_mine") and two flags
-- computed from chat_members.last_read_at / last_delivered_at, which the app already
-- maintains everywhere a chat is opened or read:
--   mine_read      — someone else has read your last message since it was sent;
--   mine_delivered — someone else's phone has received it (or read it).
-- Groups: any other member counts (WhatsApp-style grey ticks); DMs: the peer, and
-- their read receipt privacy is honoured — a person who turned receipts off never
-- reports "read" to anyone, exactly like the in-chat receipts (20270127090000).
--
-- Additive: chat_inbox keeps every field it returns today and gains three. No table,
-- policy or grant changes.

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
        -- Your own newest message in this chat, with its delivery/read state.
        'last_mine', (select jsonb_build_object('id', x.id, 'kind', x.kind,
                      'body', case when x.deleted_at is null then left(x.body, 140) end, 'created_at', x.created_at)
                    from public.chat_messages x
                    where x.conversation_id = c.id and x.sender_id = v_uid and x.deleted_at is null
                      and x.kind <> 'system' and (x.expires_at is null or x.expires_at > now())
                    order by x.created_at desc limit 1),
        'mine_read', case when c.kind = 'saved' then false else exists (
          select 1 from public.chat_members y
           where y.conversation_id = c.id and y.user_id <> v_uid
             and y.last_read_at is not null
             and (c.kind <> 'dm' or coalesce(pr.receipts_ok, true))
             and y.last_read_at >= (select x.created_at from public.chat_messages x
                                    where x.conversation_id = c.id and x.sender_id = v_uid and x.deleted_at is null
                                      and x.kind <> 'system' and (x.expires_at is null or x.expires_at > now())
                                    order by x.created_at desc limit 1)
        ) end,
        'mine_delivered', case when c.kind = 'saved' then false else exists (
          select 1 from public.chat_members y
           where y.conversation_id = c.id and y.user_id <> v_uid
             and greatest(coalesce(y.last_delivered_at, '-infinity'), coalesce(y.last_read_at, '-infinity')) >=
                 (select x.created_at from public.chat_messages x
                  where x.conversation_id = c.id and x.sender_id = v_uid and x.deleted_at is null
                    and x.kind <> 'system' and (x.expires_at is null or x.expires_at > now())
                  order by x.created_at desc limit 1)
        ) end,
        'unread', (select count(*) from (select 1 from public.chat_messages x
                   where x.conversation_id = c.id and x.created_at > coalesce(m.last_read_at, m.joined_at) and x.sender_id is distinct from v_uid
                     and x.deleted_at is null and x.kind <> 'system' and (x.expires_at is null or x.expires_at > now()) limit 999) u),
        'mentioned', exists (select 1 from public.chat_messages x where x.conversation_id = c.id and x.created_at > coalesce(m.last_read_at, m.joined_at)
                     and v_uid = any(x.mentions) and x.deleted_at is null),
        'members', case when c.kind in ('group', 'general', 'channel') then (select count(*) from public.chat_members y where y.conversation_id = c.id) end
      ) as item
      from public.chat_members m
      join public.chat_conversations c on c.id = m.conversation_id and c.removed_at is null
        -- A chat the member deleted stays out of the list until a newer message (20270130090000).
        and (m.hidden_at is null or coalesce(c.last_message_at, c.created_at) > m.hidden_at)
      left join public.profiles peer on c.kind = 'dm' and peer.deleted_at is null
        and peer.user_id = case when c.dm_low = v_uid then c.dm_high else c.dm_low end
      left join lateral (
        -- The DM peer's read-receipt choice (20270127090000): receipts work both ways.
        select (x.read_receipts is null or x.read_receipts) as receipts_ok
          from public.member_privacy x where x.user_id = peer.user_id
      ) pr on true
      where m.user_id = v_uid
    ) rows
  ), '[]'::jsonb);
end $$;
