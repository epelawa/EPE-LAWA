-- Serialize member support limits across concurrent RPC calls. No browser challenge in native RPC.
-- Private ticket ownership, attachment validation and authenticated-only ACLs are preserved.
begin;
create or replace function public.member_support_open(p_category text, p_subject text, p_message text, p_attachments jsonb default '[]'::jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_email text;
  v_name text;
  v_ref text;
  v_id uuid;
  v_attach jsonb := coalesce(p_attachments, '[]'::jsonb);
begin
  if v_uid is null then raise exception using errcode = '42501', message = 'not_authenticated'; end if;
  if public.is_member_banned() then raise exception using errcode = '42501', message = 'member_not_active'; end if;
  if char_length(btrim(coalesce(p_subject, ''))) not between 3 and 160 or char_length(btrim(coalesce(p_message, ''))) not between 5 and 8000 then
    raise exception using errcode = '22023', message = 'ticket_fields_invalid'; end if;
  if jsonb_typeof(v_attach) <> 'array' or jsonb_array_length(v_attach) > 5 or exists (
    select 1 from jsonb_array_elements(v_attach) a where jsonb_typeof(a) <> 'string' or a #>> '{}' !~ '^media/support/[a-z0-9][a-z0-9/._-]{2,}$') then
    raise exception using errcode = '22023', message = 'invalid_attachments'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('member-support:' || v_uid::text, 0));
  if (select count(*) from public.support_tickets where requester_user_id = v_uid and created_at > now() - interval '1 hour') >= 5 then
    raise exception using errcode = '54000', message = 'too_many_tickets'; end if;
  select u.email, coalesce(p.display_name, split_part(u.email, '@', 1)) into v_email, v_name
    from auth.users u left join public.profiles p on p.user_id = u.id where u.id = v_uid;
  if v_email is null then raise exception using errcode = '22023', message = 'email_required'; end if;
  for attempt in 1..6 loop
    v_ref := public.listing_new_code('EPE-');
    exit when not exists (select 1 from public.support_tickets where reference = v_ref);
  end loop;
  insert into public.support_tickets (reference, access_hash, requester_name, requester_email, requester_user_id, category, subject, status, priority, last_message_at)
    values (v_ref, encode(sha256(convert_to(gen_random_uuid()::text || clock_timestamp()::text, 'UTF8')), 'hex'),
      left(case when char_length(btrim(v_name)) >= 2 then btrim(v_name) else 'EPE LAWA member' end, 120), v_email, v_uid,
      case when p_category in ('general', 'account', 'technical', 'business', 'advertising', 'news', 'privacy', 'other') then p_category else 'general' end,
      btrim(p_subject), 'open', 'normal', now())
    returning id into v_id;
  insert into public.support_ticket_messages (ticket_id, author_kind, author_user_id, body, attachments)
    values (v_id, 'customer', v_uid, btrim(p_message), v_attach);
  begin
    perform public.staff_notify('ticket.new', 'New support ticket', v_ref || ' · ' || left(btrim(p_subject), 100), '/admin/support/' || v_id, v_ref, 'support_ticket', v_id);
  exception when others then null;
  end;
  return jsonb_build_object('id', v_id, 'reference', v_ref);
end $$;
revoke all on function public.member_support_open(text, text, text, jsonb) from public, anon;
grant execute on function public.member_support_open(text, text, text, jsonb) to authenticated;

create or replace function public.member_support_reply(p_ticket_id uuid, p_body text, p_attachments jsonb default '[]'::jsonb, p_resolve boolean default false)
returns void language plpgsql security definer set search_path = '' as $$
declare t public.support_tickets; v_attach jsonb := coalesce(p_attachments, '[]'::jsonb);
begin
  if auth.uid() is null or public.is_member_banned() then raise exception using errcode = '42501', message = 'member_not_active'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('member-support:' || auth.uid()::text, 0));
  if (select count(*) from public.support_ticket_messages where author_user_id = auth.uid() and author_kind = 'customer' and created_at > now() - interval '1 hour') >= 30 then
    raise exception using errcode = '54000', message = 'too_many_replies'; end if;
  select * into t from public.support_tickets where id = p_ticket_id and requester_user_id = auth.uid() for update;
  if not found then raise exception using errcode = '42501', message = 'not_ticket_owner'; end if;
  if t.status = 'closed' then raise exception using errcode = '22023', message = 'ticket_closed'; end if;
  if p_resolve then
    insert into public.support_ticket_messages (ticket_id, author_kind, body) values (t.id, 'system', 'The requester marked this ticket as resolved.');
    update public.support_tickets set status = 'resolved', resolved_at = now(), needs_human = false, last_message_at = now() where id = t.id;
    return;
  end if;
  if char_length(btrim(coalesce(p_body, ''))) not between 1 and 8000 then raise exception using errcode = '22023', message = 'reply_invalid'; end if;
  if jsonb_typeof(v_attach) <> 'array' or jsonb_array_length(v_attach) > 5 or exists (
    select 1 from jsonb_array_elements(v_attach) a where jsonb_typeof(a) <> 'string' or a #>> '{}' !~ '^media/support/[a-z0-9][a-z0-9/._-]{2,}$') then
    raise exception using errcode = '22023', message = 'invalid_attachments'; end if;
  insert into public.support_ticket_messages (ticket_id, author_kind, author_user_id, body, attachments) values (t.id, 'customer', auth.uid(), btrim(p_body), v_attach);
  update public.support_tickets set status = case when t.needs_human or t.assigned_to is not null then 'in_progress' else 'open' end, last_message_at = now() where id = t.id;
  begin
    perform public.staff_notify('ticket.reply', 'Reply on ' || t.reference, left(btrim(p_body), 140), '/admin/support/' || t.id, t.reference, 'support_ticket', t.id);
  exception when others then null;
  end;
end $$;
revoke all on function public.member_support_reply(uuid, text, jsonb, boolean) from public, anon;
grant execute on function public.member_support_reply(uuid, text, jsonb, boolean) to authenticated;

commit;
