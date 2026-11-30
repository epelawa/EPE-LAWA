-- Enquiries are scrapped: every open private enquiry becomes a support ticket
-- with an EPE-XXXXXX reference, keeping its original timestamps and message.
-- The private_enquiries rows stay as history, marked resolved.

do $$
declare
  row record;
  v_id uuid;
  v_ref text;
  v_hash text;
  v_subject text;
  v_category text;
  i int;
  alphabet text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
begin
  for row in
    select id, kind, sender_name, sender_email, message, created_at
    from public.private_enquiries
    where status = 'open'
    order by created_at asc
    limit 500
  loop
    v_category := case row.kind
      when 'advertising' then 'advertising'
      when 'correction' then 'news'
      else 'general'
    end;
    v_subject := case row.kind
      when 'advertising' then 'Advertising enquiry'
      when 'correction' then 'Correction request'
      else 'Contact message'
    end;
    -- support_tickets.access_hash requires exactly 64 lowercase hex characters.
    v_hash := md5(random()::text || clock_timestamp()::text) || md5(clock_timestamp()::text || random()::text);
    v_id := gen_random_uuid();
    for i in 1..40 loop
      v_ref := 'EPE-' || (
        select string_agg(substr(alphabet, (floor(random() * 32) + 1)::int, 1), '')
        from generate_series(1, 6)
      );
      begin
        insert into public.support_tickets
          (id, reference, access_hash, requester_name, requester_email, category, priority, status, subject, created_at, last_message_at, last_customer_message_at)
        values
          (v_id, v_ref, v_hash, row.sender_name, row.sender_email, v_category, 'normal', 'open', v_subject, row.created_at, row.created_at, row.created_at);
        exit;
      exception when unique_violation then null;
      end;
    end loop;
    if exists (select 1 from public.support_tickets where id = v_id) then
      insert into public.support_ticket_messages (ticket_id, author_kind, body, created_at)
        values (v_id, 'customer', row.message, row.created_at);
      update public.private_enquiries
        set status = 'resolved', revision = revision + 1
        where id = row.id;
      perform public.audit_event('system', 'enquiry.migrated', 'private_enquiry', row.id, 'success',
        jsonb_build_object('ticket', v_ref));
    end if;
  end loop;
end $$;
