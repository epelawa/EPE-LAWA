-- EPE LAWA — mobile push devices (docs/mobile/STAGE-2-IMPLEMENTATION-PLAN.md §6).
--
-- Storage only: one row per installed app instance that opted into push, holding
-- its Expo push token. Nothing here sends anything; delivery is wired separately
-- and stays dormant until the owner provisions FCM credentials (see .env.example).
-- Tokens are capability URLs: whoever holds one can push to that device, so the
-- table is owner-only under RLS and never readable by anon.

create table if not exists public.mobile_devices (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references public.profiles(user_id) on delete cascade,
  expo_push_token text not null unique,
  platform        text not null default 'android',
  app_version     text,
  enabled         boolean not null default true,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint mobile_devices_platform check (platform in ('android', 'ios')),
  constraint mobile_devices_token_shape check (expo_push_token ~ '^ExponentPushToken\[[A-Za-z0-9_-]{8,}\]$'),
  constraint mobile_devices_app_version_length check (app_version is null or char_length(app_version) <= 40)
);

create index if not exists mobile_devices_user_idx on public.mobile_devices (user_id);

drop trigger if exists mobile_devices_set_updated_at on public.mobile_devices;
create trigger mobile_devices_set_updated_at
  before update on public.mobile_devices
  for each row execute function public.set_updated_at();

------------------------------------------------------------------------------
-- RLS — a member sees and manages only their own devices
------------------------------------------------------------------------------

alter table public.mobile_devices enable row level security;

revoke all on table public.mobile_devices from public, anon, authenticated;

grant select, insert, update, delete on table public.mobile_devices to authenticated;

drop policy if exists mobile_devices_own_select on public.mobile_devices;
create policy mobile_devices_own_select on public.mobile_devices
  for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists mobile_devices_own_insert on public.mobile_devices;
create policy mobile_devices_own_insert on public.mobile_devices
  for insert to authenticated
  with check (user_id = (select auth.uid()) and public.is_member_active());

drop policy if exists mobile_devices_own_update on public.mobile_devices;
create policy mobile_devices_own_update on public.mobile_devices
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop policy if exists mobile_devices_own_delete on public.mobile_devices;
create policy mobile_devices_own_delete on public.mobile_devices
  for delete to authenticated
  using (user_id = (select auth.uid()));

------------------------------------------------------------------------------
-- Rate-limit scope for the mobile registration route.
-- Keep the function allowlist and the table CHECK identical when adding a
-- scope (20261128010000_form_rate_scope_repair.sql).
------------------------------------------------------------------------------

create or replace function public.form_rate_limit(p_scope text, p_fingerprint text, p_limit integer default 5, p_global_limit integer default 100)
 returns boolean language plpgsql security definer set search_path to '' as $function$
declare current_bucket timestamptz := pg_catalog.date_trunc('hour', now()); global_count integer; client_count integer;
begin
  if p_scope is null or p_scope not in (
      'newsletter', 'enquiry', 'auth_signup', 'auth_signin', 'auth_reset', 'auth_otp', 'auth_resend', 'auth_password_change',
      'business_submit', 'business_claim', 'tourism_submit', 'gallery_submit', 'history_submit', 'history_correction', 'event_submit',
      'article_correction', 'forum_post', 'song_request', 'moderation_appeal', 'push_subscribe', 'image_upload', 'guest_comment',
      'engagement_like', 'map_assistant', 'map_correction', 'mobile_push_register')
    or p_fingerprint is null or p_fingerprint !~ '^[a-f0-9]{64}$'
    or p_limit is null or p_limit < 1 or p_limit > 100 or p_global_limit is null or p_global_limit < 1 or p_global_limit > 10000
  then return false; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('form-limit:' || p_scope, 0));
  select requests into global_count from public.form_rate_buckets where scope=p_scope and bucket=current_bucket and fingerprint='global';
  select requests into client_count from public.form_rate_buckets where scope=p_scope and bucket=current_bucket and fingerprint=p_fingerprint;
  if coalesce(global_count,0)>=p_global_limit or coalesce(client_count,0)>=p_limit then return false; end if;
  insert into public.form_rate_buckets(scope,bucket,fingerprint,requests) values(p_scope,current_bucket,'global',1),(p_scope,current_bucket,p_fingerprint,1)
    on conflict(scope,bucket,fingerprint) do update set requests=public.form_rate_buckets.requests+1;
  return true;
end; $function$;
-- Locked ACL (20261203150000_form_rate_limit_acl_restore.sql): only service_role
-- may call this security definer throttle.
revoke all on function public.form_rate_limit(text,text,integer,integer) from public, anon, authenticated;
grant execute on function public.form_rate_limit(text,text,integer,integer) to service_role;
alter table public.form_rate_buckets drop constraint if exists form_rate_buckets_scope_check;
alter table public.form_rate_buckets add constraint form_rate_buckets_scope_check check (scope = any (array[
  'newsletter','enquiry','auth_signup','auth_signin','auth_reset','auth_otp','auth_resend','auth_password_change',
  'business_submit','business_claim','tourism_submit','gallery_submit','history_submit','history_correction','event_submit',
  'article_correction','forum_post','song_request','moderation_appeal','push_subscribe','image_upload','guest_comment',
  'engagement_like','map_assistant','map_correction','mobile_push_register']));
