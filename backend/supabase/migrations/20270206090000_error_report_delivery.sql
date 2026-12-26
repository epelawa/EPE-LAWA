-- Durable diagnostic delivery/clearing. Deploy BEFORE the new /api/errors route.
-- Client occurrence time prevents a delayed pre-clear report resurrecting a row;
-- random per-event delivery IDs prevent retry double-counting. No account linkage.
-- Legacy six-argument callers remain supported, but without occurrence metadata
-- their late/new deliveries cannot be distinguished (see rollout notes).
begin;

create table public.app_error_clear_boundaries (
  scope text primary key check (scope = '*' or scope ~ '^[a-f0-9]{32}$'),
  cleared_at timestamptz not null
);
alter table public.app_error_clear_boundaries enable row level security;
revoke all on public.app_error_clear_boundaries from public, anon, authenticated, service_role;

create table public.app_error_deliveries (
  event_id uuid primary key,
  received_at timestamptz not null default clock_timestamp()
);
create index app_error_deliveries_received_idx on public.app_error_deliveries(received_at);
alter table public.app_error_deliveries enable row level security;
revoke all on public.app_error_deliveries from public, anon, authenticated, service_role;

create function public.app_error_record_v2(
  p_platform text, p_version text, p_place text, p_message text, p_stack text, p_screen text,
  p_occurred_at timestamptz, p_event_id uuid
)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_fp text;
  v_now timestamptz;
  v_at timestamptz;
  v_new integer;
begin
  if p_platform is null or p_platform not in ('android','ios','web') or coalesce(p_message,'') = '' then return; end if;
  -- Same bounded critical section as clearing. A clear cannot interleave between
  -- the boundary read and insertion, and an in-flight delivery cannot undo it.
  perform pg_advisory_xact_lock(2060206, 1);
  v_now := clock_timestamp();
  v_at := coalesce(p_occurred_at, v_now);
  -- Bound future-clock skew and refuse expired/invalid occurrences. Never let a
  -- future timestamp keep a row alive indefinitely or bypass clearing forever.
  if not isfinite(v_at) or v_at < v_now - interval '60 days' then return; end if;
  v_at := least(v_at, v_now);
  v_fp := md5(p_platform || '|' || left(coalesce(p_version,'?'),40) || '|' || left(coalesce(p_place,'?'),80) || '|' || left(p_message,400));
  if exists (select 1 from public.app_error_clear_boundaries b where b.scope in ('*',v_fp) and v_at <= b.cleared_at) then return; end if;
  if p_event_id is not null then
    insert into public.app_error_deliveries(event_id, received_at) values(p_event_id,v_now)
    on conflict (event_id) do nothing;
    get diagnostics v_new = row_count;
    if v_new = 0 then return; end if;
  end if;
  insert into public.app_error_reports(fingerprint,day,platform,app_version,place,message,stack,screen,first_seen,last_seen)
  values(v_fp,(v_at at time zone 'utc')::date,p_platform,
    left(coalesce(nullif(p_version,''),'?'),40),left(coalesce(nullif(p_place,''),'?'),80),
    left(p_message,400),left(nullif(p_stack,''),2000),left(nullif(p_screen,''),120),v_at,v_at)
  on conflict(fingerprint,day) do update set
    occurrences = public.app_error_reports.occurrences + 1,
    first_seen = least(public.app_error_reports.first_seen,excluded.first_seen),
    last_seen = greatest(public.app_error_reports.last_seen,excluded.last_seen),
    stack = coalesce(public.app_error_reports.stack,excluded.stack),
    screen = coalesce(excluded.screen,public.app_error_reports.screen);
end $$;
revoke all on function public.app_error_record_v2(text,text,text,text,text,text,timestamptz,uuid) from public,anon,authenticated;
grant execute on function public.app_error_record_v2(text,text,text,text,text,text,timestamptz,uuid) to service_role;

-- Existing binaries/callers still work. New endpoints must use v2 and must not
-- silently fall back to this path if the migration is missing.
create or replace function public.app_error_record(
  p_platform text,p_version text,p_place text,p_message text,p_stack text,p_screen text
) returns void language sql security definer set search_path = '' as $$
  select public.app_error_record_v2(p_platform,p_version,p_place,p_message,p_stack,p_screen,null,null);
$$;
revoke all on function public.app_error_record(text,text,text,text,text,text) from public,anon,authenticated;
grant execute on function public.app_error_record(text,text,text,text,text,text) to service_role;

create or replace function public.app_error_clear(p_id bigint default null)
returns integer language plpgsql security definer set search_path = ''
as $$
declare v_count integer; v_fp text; v_now timestamptz;
begin
  -- Explicit coalesce is intentional: NULL from an authorization helper denies.
  if not (coalesce(public.has_capability('audit.read'),false) or coalesce(public.has_capability('admin.access'),false)) then
    raise exception using errcode='42501', message='forbidden';
  end if;
  perform pg_advisory_xact_lock(2060206, 1);
  v_now := clock_timestamp();
  if p_id is null then
    insert into public.app_error_clear_boundaries(scope,cleared_at) values('*',v_now)
    on conflict(scope) do update set cleared_at = greatest(public.app_error_clear_boundaries.cleared_at,excluded.cleared_at);
  else
    select fingerprint into v_fp from public.app_error_reports where id=p_id;
    if v_fp is null then return 0; end if;
    insert into public.app_error_clear_boundaries(scope,cleared_at) values(v_fp,v_now)
    on conflict(scope) do update set cleared_at = greatest(public.app_error_clear_boundaries.cleared_at,excluded.cleared_at);
  end if;
  delete from public.app_error_reports where p_id is null or id=p_id;
  get diagnostics v_count = row_count;
  return v_count;
end $$;
revoke all on function public.app_error_clear(bigint) from public,anon;
grant execute on function public.app_error_clear(bigint) to authenticated;

-- Existing scheduled purge now also expires non-identifying deduplication state.
-- Boundaries last longer than the maximum accepted occurrence age, so an expired
-- boundary can never allow a previously cleared accepted delivery to return.
create or replace function public.app_error_purge()
returns integer language plpgsql security definer set search_path = ''
as $$
declare v_count integer;
begin
  perform pg_advisory_xact_lock(2060206, 1);
  delete from public.app_error_reports where last_seen < clock_timestamp() - interval '60 days';
  get diagnostics v_count = row_count;
  delete from public.app_error_deliveries where received_at < clock_timestamp() - interval '61 days';
  delete from public.app_error_clear_boundaries where cleared_at < clock_timestamp() - interval '61 days';
  return v_count;
end $$;
revoke all on function public.app_error_purge() from public,anon,authenticated;
-- Cron invokes this as its owner; existing function grants to privileged roles
-- are preserved by CREATE OR REPLACE. Never grant it to ordinary members.
commit;
