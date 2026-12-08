-- "Default timer for new chats" in Me -> Privacy actually applies (turn 132).
--
-- member_privacy.disappearing_default was stored but never used. Now a new
-- private chat or group that its creator starts gets the creator's default
-- disappearing-message timer (24 hours, 7 days or 30 days). Existing chats
-- are not changed, and anyone in the chat can still change it as before.

create or replace function public.chat_conversation_default_timer()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.kind in ('dm', 'group') and new.disappearing_seconds is null and new.created_by is not null then
    new.disappearing_seconds := (select x.disappearing_default from public.member_privacy x where x.user_id = new.created_by);
  end if;
  return new;
end $$;
revoke all on function public.chat_conversation_default_timer() from public, anon, authenticated;

drop trigger if exists chat_conversations_default_timer on public.chat_conversations;
create trigger chat_conversations_default_timer before insert on public.chat_conversations
  for each row execute function public.chat_conversation_default_timer();
