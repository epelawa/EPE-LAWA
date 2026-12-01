-- Admin email tracking and the overnight send queue.
--
-- 1. auth_email_events gains provider_id (Resend's message id) so delivery
--    webhooks (delivered / bounced / complained / delayed) can be tied back to
--    the send that produced them. Still no raw addresses in the event log.
-- 2. auth_email_queue holds sends that failed for a reason that can clear on
--    its own (provider quota, outage, network, configuration). It stores the
--    recipient and the kind of email only: never a code or a link. When it is
--    sent, a fresh code/link is issued, so a queued email is never stale.
-- 3. A pg_cron job posts a single-use nonce to /api/auth/email-queue at
--    23:00 UTC (00:00 in Lagos) so the queue goes out after midnight. Primary
--    administrators can also press "Send all" on the admin Emails page.
-- 4. Housekeeping for web_push_devices: dead subscriptions are removed daily.

-- 1. Provider ids on the event log ---------------------------------------------
alter table public.auth_email_events add column if not exists provider_id text
  check (provider_id is null or provider_id ~ '^[A-Za-z0-9_-]{6,64}$');
create index if not exists auth_email_events_provider_idx on public.auth_email_events (provider_id) where provider_id is not null;
create index if not exists auth_email_events_event_idx on public.auth_email_events (event, created_at desc);

drop function if exists public.auth_email_log(text, text, uuid, text, text);
create or replace function public.auth_email_log(p_event text, p_purpose text, p_user_id uuid, p_email text, p_ip_hash text, p_provider_id text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_provider text := case when p_provider_id ~ '^[A-Za-z0-9_-]{6,64}$' then p_provider_id end;
begin
  insert into public.auth_email_events (event, purpose, user_id, email_hash, ip_hash, provider_id)
  values (
    left(p_event, 40), left(p_purpose, 20), p_user_id,
    case when p_email is null then null else encode(extensions.digest(lower(p_email), 'sha256'), 'hex') end,
    left(p_ip_hash, 128), v_provider
  );
exception when others then
  -- Logging must never break a sign-in; fall back to a row without the address hash.
  insert into public.auth_email_events (event, purpose, user_id, ip_hash, provider_id)
  values (left(p_event, 40), left(p_purpose, 20), p_user_id, left(p_ip_hash, 128), v_provider);
end;
$$;
revoke all on function public.auth_email_log(text, text, uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.auth_email_log(text, text, uuid, text, text, text) to service_role;

-- A delivery webhook: copy purpose/address hash from the original send. Each
-- (message, event) pair is recorded once, so webhook retries are harmless.
create or replace function public.auth_email_provider_event(p_provider_id text, p_event text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sent public.auth_email_events%rowtype;
begin
  if p_provider_id is null or p_provider_id !~ '^[A-Za-z0-9_-]{6,64}$' then return 'invalid'; end if;
  if p_event not in ('mail_delivered', 'mail_bounced', 'mail_complained', 'mail_delayed') then return 'invalid'; end if;
  select * into v_sent from public.auth_email_events
   where provider_id = p_provider_id and event = 'mail_sent' order by id limit 1;
  if not found then return 'unknown'; end if;
  if exists (select 1 from public.auth_email_events where provider_id = p_provider_id and event = p_event) then return 'duplicate'; end if;
  insert into public.auth_email_events (event, purpose, user_id, email_hash, provider_id)
  values (p_event, v_sent.purpose, v_sent.user_id, v_sent.email_hash, p_provider_id);
  return 'ok';
end;
$$;
revoke all on function public.auth_email_provider_event(text, text) from public, anon, authenticated;
grant execute on function public.auth_email_provider_event(text, text) to service_role;

-- 2. The queue -----------------------------------------------------------------
create table if not exists public.auth_email_queue (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('verify', 'existing', 'reset', 'invite', 'welcome', 'changed')),
  email text not null check (char_length(email) between 3 and 254 and email = lower(email)),
  status text not null default 'queued' check (status in ('queued', 'sending', 'sent', 'failed', 'superseded', 'cancelled')),
  attempts smallint not null default 0 check (attempts between 0 and 50),
  last_error text check (last_error is null or char_length(last_error) <= 60),
  queued_at timestamptz not null default now(),
  claimed_at timestamptz,
  sent_at timestamptz,
  updated_at timestamptz not null default now()
);
create unique index if not exists auth_email_queue_open_idx on public.auth_email_queue (kind, email) where status in ('queued', 'sending');
create index if not exists auth_email_queue_status_idx on public.auth_email_queue (status, queued_at);

drop trigger if exists auth_email_queue_updated_at on public.auth_email_queue;
create trigger auth_email_queue_updated_at before update on public.auth_email_queue
  for each row execute function public.set_updated_at();

alter table public.auth_email_queue enable row level security;
revoke all on public.auth_email_queue from public, anon, authenticated;
grant select, insert, update, delete on public.auth_email_queue to service_role;

comment on table public.auth_email_queue is
  'Auth emails that could not be sent yet (quota, outage, configuration). Recipient + kind only; a fresh code/link is issued at send time. Service role only.';

-- Who may run the queue: the service role (cron, server) or a primary administrator.
create or replace function public.auth_email_queue_operator()
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return coalesce(auth.role(), '') = 'service_role' or public.staff_roles_authorized();
end;
$$;
revoke all on function public.auth_email_queue_operator() from public, anon, authenticated;
grant execute on function public.auth_email_queue_operator() to service_role;

create or replace function public.auth_email_enqueue(p_kind text, p_email text, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text := lower(trim(p_email));
begin
  if p_kind not in ('verify', 'existing', 'reset', 'invite', 'welcome', 'changed') or v_email is null or char_length(v_email) not between 3 and 254 then
    return;
  end if;
  insert into public.auth_email_queue (kind, email, last_error)
  values (p_kind, v_email, left(p_reason, 60))
  on conflict (kind, email) where status in ('queued', 'sending')
  do update set last_error = left(excluded.last_error, 60);
  perform public.auth_email_log('mail_queued', case when p_kind in ('reset', 'invite') then p_kind when p_kind = 'verify' then 'signup' else 'notice' end, null, v_email, null);
  -- Settled rows are kept 30 days for the admin page, then removed.
  delete from public.auth_email_queue where status not in ('queued', 'sending') and updated_at < now() - interval '30 days';
end;
$$;
revoke all on function public.auth_email_enqueue(text, text, text) from public, anon, authenticated;
grant execute on function public.auth_email_enqueue(text, text, text) to service_role;

-- A direct send succeeded: any waiting copy of the same email is no longer needed.
create or replace function public.auth_email_queue_settle(p_kind text, p_email text)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.auth_email_queue set status = 'superseded'
   where kind = p_kind and email = lower(trim(p_email)) and status = 'queued';
$$;
revoke all on function public.auth_email_queue_settle(text, text) from public, anon, authenticated;
grant execute on function public.auth_email_queue_settle(text, text) to service_role;

-- Claim up to p_limit waiting rows (oldest first). Rows stuck in "sending" for
-- 15 minutes (a crashed run) are claimable again.
create or replace function public.auth_email_queue_claim(p_limit integer)
returns table (id bigint, kind text, email text, attempts smallint)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.auth_email_queue_operator() then
    raise exception using errcode = '42501', message = 'email_queue_forbidden';
  end if;
  return query
    with picked as (
      select q.id from public.auth_email_queue q
       where q.status = 'queued' or (q.status = 'sending' and q.claimed_at < now() - interval '15 minutes')
       order by q.queued_at
       limit greatest(1, least(coalesce(p_limit, 50), 200))
       for update skip locked
    )
    update public.auth_email_queue q
       set status = 'sending', claimed_at = now(), attempts = least(q.attempts + 1, 50)
      from picked where q.id = picked.id
    returning q.id, q.kind, q.email, q.attempts;
end;
$$;
revoke all on function public.auth_email_queue_claim(integer) from public, anon;
grant execute on function public.auth_email_queue_claim(integer) to authenticated, service_role;

-- p_result: sent | retry | cancelled | superseded. Five failed attempts end as failed.
create or replace function public.auth_email_queue_finish(p_id bigint, p_result text, p_error text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.auth_email_queue_operator() then
    raise exception using errcode = '42501', message = 'email_queue_forbidden';
  end if;
  update public.auth_email_queue q set
    status = case
      when p_result = 'sent' then 'sent'
      when p_result in ('cancelled', 'superseded') then p_result
      when q.attempts >= 5 then 'failed'
      else 'queued' end,
    sent_at = case when p_result = 'sent' then now() else q.sent_at end,
    last_error = case when p_result = 'sent' then null else coalesce(left(p_error, 60), q.last_error) end
  where q.id = p_id and q.status = 'sending';
end;
$$;
revoke all on function public.auth_email_queue_finish(bigint, text, text) from public, anon;
grant execute on function public.auth_email_queue_finish(bigint, text, text) to authenticated, service_role;

-- Put failed rows back in the queue (admin "Retry failed").
create or replace function public.auth_email_queue_requeue_failed()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare v_count integer;
begin
  if not public.auth_email_queue_operator() then
    raise exception using errcode = '42501', message = 'email_queue_forbidden';
  end if;
  update public.auth_email_queue q set status = 'queued', attempts = 0
   where q.status = 'failed' and q.updated_at > now() - interval '7 days'
     and not exists (select 1 from public.auth_email_queue o where o.kind = q.kind and o.email = q.email and o.status in ('queued', 'sending'));
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
revoke all on function public.auth_email_queue_requeue_failed() from public, anon;
grant execute on function public.auth_email_queue_requeue_failed() to authenticated, service_role;

-- Admin overview: counts for the window plus the latest queue rows (masked
-- addresses) and latest events. Primary administrators or audit.read.
create or replace function public.admin_email_overview(p_since timestamptz)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_since timestamptz := greatest(coalesce(p_since, now() - interval '7 days'), now() - interval '90 days');
  v_counts jsonb; v_queue jsonb; v_events jsonb; v_open jsonb;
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
  return jsonb_build_object('since', v_since, 'counts', v_counts, 'queue', v_open, 'queue_rows', v_queue, 'events', v_events,
    'can_send', public.staff_roles_authorized());
end;
$$;
revoke all on function public.admin_email_overview(timestamptz) from public, anon;
grant execute on function public.admin_email_overview(timestamptz) to authenticated;

-- 3. Midnight (Lagos) dispatch --------------------------------------------------
create table if not exists public.auth_email_flush_nonces (
  nonce text primary key check (nonce ~ '^[a-f0-9]{64}$'),
  created_at timestamptz not null default now(),
  consumed_at timestamptz
);
alter table public.auth_email_flush_nonces enable row level security;
revoke all on public.auth_email_flush_nonces from public, anon, authenticated;
grant select, insert, update, delete on public.auth_email_flush_nonces to service_role;

create or replace function public.auth_email_queue_dispatch()
returns void
language plpgsql
security definer
set search_path to 'public', 'extensions', 'pg_temp'
as $$
declare v_origin text; v_nonce text;
begin
  delete from public.auth_email_flush_nonces where created_at < now() - interval '2 days';
  if not exists (select 1 from public.auth_email_queue where status = 'queued') then return; end if;
  select site_origin into v_origin from public.push_schedule_settings where id = 1;
  v_origin := coalesce(nullif(v_origin, ''), 'https://epelawa.com');
  if v_origin !~ '^https://[a-z0-9.-]+$' then return; end if;
  v_nonce := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  insert into public.auth_email_flush_nonces (nonce) values (v_nonce);
  perform net.http_post(
    url := v_origin || '/api/auth/email-queue',
    body := jsonb_build_object('nonce', v_nonce),
    headers := '{"content-type":"application/json"}'::jsonb,
    timeout_milliseconds := 10000
  );
end $$;
revoke all on function public.auth_email_queue_dispatch() from public, anon, authenticated;

create or replace function public.auth_email_flush_consume(p_nonce text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare v_found text;
begin
  if coalesce(auth.role(), '') <> 'service_role' then return false; end if;
  if p_nonce is null or p_nonce !~ '^[a-f0-9]{64}$' then return false; end if;
  update public.auth_email_flush_nonces set consumed_at = now()
   where nonce = p_nonce and consumed_at is null and created_at > now() - interval '10 minutes'
   returning nonce into v_found;
  return v_found is not null;
end $$;
revoke all on function public.auth_email_flush_consume(text) from public, anon, authenticated;
grant execute on function public.auth_email_flush_consume(text) to service_role;

-- 4. Dead push subscriptions ----------------------------------------------------
create or replace function public.web_push_devices_reap()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare v_count integer;
begin
  delete from public.web_push_devices
   where (failed_count >= 5 and updated_at < now() - interval '7 days')
      or (not push_news and not push_radio and updated_at < now() - interval '30 days');
  get diagnostics v_count = row_count;
  return v_count;
end $$;
revoke all on function public.web_push_devices_reap() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    if exists (select 1 from cron.job where jobname = 'epe-auth-email-queue') then
      perform cron.unschedule('epe-auth-email-queue');
    end if;
    -- 23:00 UTC = 00:00 in Lagos (WAT, no daylight saving).
    perform cron.schedule('epe-auth-email-queue', '0 23 * * *', 'select public.auth_email_queue_dispatch()');
    if exists (select 1 from cron.job where jobname = 'epe-push-device-reaper') then
      perform cron.unschedule('epe-push-device-reaper');
    end if;
    perform cron.schedule('epe-push-device-reaper', '30 2 * * *', 'select public.web_push_devices_reap()');
  end if;
end $$;
