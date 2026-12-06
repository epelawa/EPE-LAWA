-- notifications had two kind checks: the original `notifications_kind`
-- (20261228090000) and `notifications_kind_check` (20270102090000). The old
-- one does not list business_status / event_status, so every business- or
-- event-decision notification was rejected. Keep only the complete check.
alter table public.notifications drop constraint if exists notifications_kind;

alter table public.notifications drop constraint if exists notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind = any (array[
  'comment_reply', 'forum_reply', 'forum_mention', 'member_follow', 'direct_message', 'news_published',
  'radio_live', 'order_status', 'moderation', 'admin_message', 'business_status', 'event_status'
]));

-- app_errors_day sums per-UTC-day error counts for reports seen in the last
-- 24 hours, so it can include earlier errors of the same day. Say so.
update public.ops_usage_limits
   set label = 'App errors, last 1–2 days (UTC day totals)'
 where metric = 'app_errors_day' and label = 'App errors in the last day';

-- Member pushes live 30 minutes. Hand stalled rows back first, then expire,
-- and never claim an expired row (a row reset from 'sending' used to skip the
-- expiry and be delivered late).
create or replace function public.member_push_claim(p_limit integer default 10)
returns setof public.member_push_queue
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
begin
  -- A worker that stopped mid-batch: give its rows back after the lease (the
  -- route never runs longer than 60 seconds).
  update public.member_push_queue set status = 'pending', claimed_at = null
    where status = 'sending' and claimed_at < now() - interval '2 minutes';
  update public.member_push_queue set status = 'skipped', finished_at = now()
    where status = 'pending' and created_at < now() - interval '30 minutes';
  return query
  update public.member_push_queue q set status = 'sending', claimed_at = now()
  where q.id in (
    select id from public.member_push_queue
    where status = 'pending' and created_at >= now() - interval '30 minutes'
    order by created_at
    limit greatest(1, least(coalesce(p_limit, 10), 25))
    for update skip locked
  )
  returning q.*;
end;
$function$;
