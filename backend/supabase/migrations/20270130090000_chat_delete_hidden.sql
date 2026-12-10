-- T135 D: "Delete chat" for one-to-one chats and Saved Messages.
-- Before: deleting a DM moved it to Archive (with its history hidden), so it
-- still sat in the Archive list. Now it leaves the chat list entirely and
-- comes back by itself when a newer message arrives (like WhatsApp/Telegram).
-- Groups are still left with chat_leave as before.

alter table public.chat_members add column if not exists hidden_at timestamptz;
comment on column public.chat_members.hidden_at is
  'Deleted from my chat list at this time (DMs / Saved). Shown again once a newer message arrives.';

-- chat_leave, DM / Saved branch: hide instead of archive, and nothing stays unread.
do $$
declare
  v_def text := pg_get_functiondef('public.chat_leave(uuid)'::regprocedure);
  v_old text := 'update public.chat_members set archived = true, pinned_at = null where conversation_id = p_conversation and user_id = v_uid;';
  v_new text := 'update public.chat_members set hidden_at = now(), archived = false, pinned_at = null, last_read_at = now() where conversation_id = p_conversation and user_id = v_uid;';
begin
  if position('hidden_at = now()' in v_def) > 0 then return; end if;
  if position(v_old in v_def) = 0 then raise exception 'chat_leave changed: patch anchor not found'; end if;
  execute replace(v_def, v_old, v_new);
end $$;

-- chat_inbox: a deleted chat stays out of the list until a newer message.
do $$
declare
  v_def text := pg_get_functiondef('public.chat_inbox()'::regprocedure);
  v_old text := 'where m.user_id = v_uid
    ) rows';
  v_new text := 'where m.user_id = v_uid
        and (m.hidden_at is null or coalesce(c.last_message_at, c.created_at) > m.hidden_at)
    ) rows';
begin
  if position('m.hidden_at is null' in v_def) > 0 then return; end if;
  if position(v_old in v_def) = 0 then raise exception 'chat_inbox changed: patch anchor not found'; end if;
  execute replace(v_def, v_old, v_new);
end $$;
