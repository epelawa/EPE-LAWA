-- Blocked words must also stop messages in private and group chats (2026-11-26 request).
--
-- chat_word_filters (20270115090000) is enforced inside chat_send, but only where the
-- server can read the text: `if not c.e2ee` (General Group and channels). Personal
-- chats, groups and Saved Messages are end-to-end encrypted — the server sees sealed
-- envelopes, so no server-side check can ever match a word there, by design.
--
-- The enforcement for those chats happens on the member's phone: before a message is
-- sealed and queued, the app compares its text against the blocked list. For that the
-- phone needs the phrase strings, so this function gives signed-in members exactly and
-- only the phrases whose action is 'block' — not who added them, when, or any report
-- or moderation history (that stays staff-only under the table's RLS, unchanged).
-- 'flag' filters stay a server-side, readable-text concern: flagging files a report
-- with the message text, which only the server can do.
--
-- Additive: one new function. No table, policy or grant changes.

create or replace function public.chat_blocked_words()
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    array_agg(f.phrase order by f.phrase),
    array[]::text[]
  )
    from public.chat_word_filters f
   where f.action = 'block'
$$;

revoke all on function public.chat_blocked_words() from public;
revoke all on function public.chat_blocked_words() from anon;
grant execute on function public.chat_blocked_words() to authenticated;

comment on function public.chat_blocked_words() is
  'Blocked-word phrases for the member-side check that runs before a message is sealed; the list only, no moderation data.';
