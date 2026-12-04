-- Admin Emails page: count every email type (newsletter, digest, support,
-- business, events, history, AI replies, account …), not only account emails,
-- and break the sent/failed numbers down by type.
create or replace function public.admin_email_overview(p_since timestamptz)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  v_since timestamptz := greatest(coalesce(p_since, now() - interval '7 days'), now() - interval '90 days');
  v_counts jsonb; v_queue jsonb; v_events jsonb; v_open jsonb; v_by_purpose jsonb;
begin
  if auth.uid() is null or not (public.staff_roles_authorized() or public.has_capability('audit.read')) then
    raise exception using errcode = '42501', message = 'email_overview_forbidden';
  end if;
  select jsonb_build_object(
      'sent', count(*) filter (where event = 'mail_sent'),
      'delivered', count(*) filter (where event = 'mail_delivered'),
      'bounced', count(*) filter (where event in ('mail_bounced', 'mail_complained')),
      'delayed', count(*) filter (where event = 'mail_delayed'),
      'failed', count(*) filter (where event like 'mail\_failed%'),
      'queued_events', count(*) filter (where event = 'mail_queued'),
      'issued', count(*) filter (where event = 'issued'),
      'confirmed', count(*) filter (where event = 'link_ok'))
    into v_counts
    from public.auth_email_events where created_at >= v_since;
  select coalesce(jsonb_agg(jsonb_build_object('purpose', purpose, 'sent', sent, 'delivered', delivered, 'failed', failed) order by sent desc, purpose), '[]'::jsonb)
    into v_by_purpose
    from (
      select coalesce(purpose, 'other') as purpose,
             count(*) filter (where event = 'mail_sent') as sent,
             count(*) filter (where event = 'mail_delivered') as delivered,
             count(*) filter (where event like 'mail\_failed%') as failed
        from public.auth_email_events
       where created_at >= v_since and event like 'mail\_%'
       group by 1
    ) t
   where sent + delivered + failed > 0;
  select jsonb_build_object(
      'queued', count(*) filter (where status in ('queued', 'sending')),
      'failed', count(*) filter (where status = 'failed'),
      'sent', count(*) filter (where status = 'sent'))
    into v_open from public.auth_email_queue;
  select coalesce(jsonb_agg(row_to_json(r) order by r.queued_at desc), '[]'::jsonb) into v_queue from (
    select q.id, q.kind, q.status, q.attempts, q.last_error, q.queued_at, q.sent_at,
           left(split_part(q.email, '@', 1), 2) || '•••@' || split_part(q.email, '@', 2) as recipient
      from public.auth_email_queue q
     order by (q.status in ('queued', 'sending', 'failed')) desc, q.queued_at desc
     limit 100) r;
  select coalesce(jsonb_agg(row_to_json(e) order by e.id desc), '[]'::jsonb) into v_events from (
    select id, event, purpose, created_at, (provider_id is not null) as tracked, left(coalesce(email_hash, ''), 8) as who
      from public.auth_email_events
     where created_at >= v_since and (event like 'mail\_%' or event in ('issued', 'link_ok', 'sessions_revoked'))
     order by id desc limit 200) e;
  return jsonb_build_object('since', v_since, 'counts', v_counts, 'by_purpose', v_by_purpose, 'queue', v_open, 'queue_rows', v_queue, 'events', v_events,
    'can_send', public.staff_roles_authorized());
end;
$function$;
