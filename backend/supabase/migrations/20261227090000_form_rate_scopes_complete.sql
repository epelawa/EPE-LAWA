-- Every rate-limit scope the website and app use is accepted by the database.
--
-- form_rate_limit() returns false (refuse) for any scope it does not know and for any
-- per-network limit above 100 or shared limit above 10 000. Several scopes were added in
-- the app without widening that list, so in production they were always refused:
--   job_application       careers applications ("could not be saved")
--   app_error             crash reports from the website and app
--   mobile_avatar_upload  profile photos from the app
--   site_search           header search (240 per network per hour, 20 000 shared)
--   article_view          story view counts (300 per network, 50 000 shared)
--   article_viewer        the signed-in part of a story page (600 per network, 60 000 shared)
--   member_comment        member comments
--   notification_update   notification settings
-- The body is otherwise unchanged; the caps rise to 1 000 per network and 100 000 shared so
-- the read-only scopes fit. Email-sending scopes keep their own low limits in the app.
-- The buckets table's own scope check gets the same list, or the insert would fail.
alter table public.form_rate_buckets drop constraint if exists form_rate_buckets_scope_check;
alter table public.form_rate_buckets add constraint form_rate_buckets_scope_check check (scope = any (array[
  'newsletter','enquiry','auth_signup','auth_signin','auth_reset','auth_otp','auth_resend','auth_password_change',
  'business_submit','business_claim','tourism_submit','gallery_submit','history_submit','history_correction','event_submit',
  'article_correction','forum_post','song_request','moderation_appeal','push_subscribe','image_upload','guest_comment',
  'engagement_like','map_assistant','map_correction','mobile_push_register',
  'job_application','app_error','mobile_avatar_upload','site_search','article_view','article_viewer',
  'member_comment','notification_update']));

create or replace function public.form_rate_limit(p_scope text, p_fingerprint text, p_limit integer default 5, p_global_limit integer default 100)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare current_bucket timestamptz := pg_catalog.date_trunc('hour', now()); global_count integer; client_count integer;
begin
  if p_scope is null or p_scope not in (
      'newsletter', 'enquiry', 'auth_signup', 'auth_signin', 'auth_reset', 'auth_otp', 'auth_resend', 'auth_password_change',
      'business_submit', 'business_claim', 'tourism_submit', 'gallery_submit', 'history_submit', 'history_correction', 'event_submit',
      'article_correction', 'forum_post', 'song_request', 'moderation_appeal', 'push_subscribe', 'image_upload', 'guest_comment',
      'engagement_like', 'map_assistant', 'map_correction', 'mobile_push_register',
      'job_application', 'app_error', 'mobile_avatar_upload', 'site_search', 'article_view', 'article_viewer',
      'member_comment', 'notification_update')
    or p_fingerprint is null or p_fingerprint !~ '^[a-f0-9]{64}$'
    or p_limit is null or p_limit < 1 or p_limit > 1000 or p_global_limit is null or p_global_limit < 1 or p_global_limit > 100000
  then return false; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('form-limit:' || p_scope, 0));
  select requests into global_count from public.form_rate_buckets where scope=p_scope and bucket=current_bucket and fingerprint='global';
  select requests into client_count from public.form_rate_buckets where scope=p_scope and bucket=current_bucket and fingerprint=p_fingerprint;
  if coalesce(global_count,0)>=p_global_limit or coalesce(client_count,0)>=p_limit then return false; end if;
  insert into public.form_rate_buckets(scope,bucket,fingerprint,requests) values(p_scope,current_bucket,'global',1),(p_scope,current_bucket,p_fingerprint,1)
    on conflict(scope,bucket,fingerprint) do update set requests=public.form_rate_buckets.requests+1;
  return true;
end; $function$;

revoke all on function public.form_rate_limit(text,text,integer,integer) from public, anon, authenticated;
grant execute on function public.form_rate_limit(text,text,integer,integer) to service_role;
