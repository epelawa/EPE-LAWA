-- One greeting per newcomer.
--
-- 20270128090000 added the automatic "👋 Welcome to …, @name!" message (a
-- trigger on chat_members). Joining by link and being approved still posted
-- their own "Name joined" line as well, so every newcomer got two messages.
-- The welcome replaces those lines; "Admin added N people" stays (it says who
-- added them, which the welcome doesn't).
--
-- Edits the live definitions in place (the same pattern as 20270122090000),
-- and does nothing when they were already changed.

do $$
declare
  v_def text := pg_get_functiondef('public.chat_join(uuid, text, text)'::regprocedure);
  v_new text;
begin
  if position('|| '' joined''' in v_def) = 0 then return; end if;
  v_new := replace(v_def,
    'if c.kind = ''group'' then perform public.chat_system_message(c.id, v_uid, public.member_display_name(v_uid) || '' joined''); end if;',
    '-- The welcome trigger greets the newcomer (one message, not two).');
  if v_new = v_def then raise exception 'chat_join: expected text not found'; end if;
  execute v_new;
end $$;

do $$
declare
  v_def text := pg_get_functiondef('public.chat_join_decide(uuid, uuid, boolean)'::regprocedure);
  v_new text;
begin
  if position('|| '' joined''' in v_def) = 0 then return; end if;
  v_new := replace(v_def,
    'perform public.chat_system_message(p_conversation, v_uid, public.member_display_name(p_user) || '' joined'');',
    '-- The welcome trigger greets the newcomer (one message, not two).');
  if v_new = v_def then raise exception 'chat_join_decide: expected text not found'; end if;
  execute v_new;
end $$;
