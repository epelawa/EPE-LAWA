-- Crash and error reports from the Android app and the website.
--
-- Reports are short (where it happened, the error line, a trimmed stack, app version).
-- No names, emails or account ids are stored. The same error on the same version is
-- counted on one row per day, so a loop of errors cannot fill the table. Rows older
-- than 60 days are removed automatically. Only the website server (service role)
-- writes; staff who can read audit logs (and full admins) can read and clear.

create table if not exists public.app_error_reports (
  id bigint generated always as identity primary key,
  fingerprint text not null check (fingerprint ~ '^[a-f0-9]{32}$'),
  day date not null default (now() at time zone 'utc')::date,
  platform text not null check (platform in ('android', 'ios', 'web')),
  app_version text not null check (char_length(app_version) between 1 and 40),
  place text not null check (char_length(place) between 1 and 80),
  message text not null check (char_length(message) between 1 and 400),
  stack text check (stack is null or char_length(stack) <= 2000),
  screen text check (screen is null or char_length(screen) <= 120),
  occurrences integer not null default 1 check (occurrences >= 1),
  first_seen timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  unique (fingerprint, day)
);
create index if not exists app_error_reports_last_seen_idx on public.app_error_reports (last_seen desc);
alter table public.app_error_reports enable row level security;
revoke all on public.app_error_reports from public, anon, authenticated;

-- Website server only.
create or replace function public.app_error_record(
  p_platform text, p_version text, p_place text, p_message text, p_stack text, p_screen text
)
returns void
language plpgsql
security definer
set search_path to ''
as $$
declare v_fp text;
begin
  -- Callable by service_role only (see the grants below).
  if p_platform not in ('android', 'ios', 'web') or coalesce(p_message, '') = '' then return; end if;
  v_fp := md5(p_platform || '|' || left(coalesce(p_version, '?'), 40) || '|' || left(coalesce(p_place, '?'), 80) || '|' || left(p_message, 400));
  insert into public.app_error_reports (fingerprint, platform, app_version, place, message, stack, screen)
  values (v_fp, p_platform, left(coalesce(nullif(p_version, ''), '?'), 40), left(coalesce(nullif(p_place, ''), '?'), 80),
          left(p_message, 400), left(nullif(p_stack, ''), 2000), left(nullif(p_screen, ''), 120))
  on conflict (fingerprint, day) do update
     set occurrences = public.app_error_reports.occurrences + 1,
         last_seen = now(),
         stack = coalesce(public.app_error_reports.stack, excluded.stack),
         screen = coalesce(excluded.screen, public.app_error_reports.screen);
  -- Keep two months.
  if random() < 0.02 then
    delete from public.app_error_reports where last_seen < now() - interval '60 days';
  end if;
end $$;
revoke all on function public.app_error_record(text, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.app_error_record(text, text, text, text, text, text) to service_role;

-- Staff with audit.read (and full admins) read the reports, newest first.
create or replace function public.app_error_list(p_days integer default 14, p_limit integer default 200)
returns table (
  id bigint, platform text, app_version text, place text, message text, stack text, screen text,
  occurrences integer, first_seen timestamptz, last_seen timestamptz
)
language plpgsql
stable
security definer
set search_path to ''
as $$
begin
  if not (public.has_capability('audit.read') or public.has_capability('admin.access')) then
    raise exception using errcode = '42501', message = 'forbidden';
  end if;
  return query
    select r.id, r.platform, r.app_version, r.place, r.message, r.stack, r.screen, r.occurrences, r.first_seen, r.last_seen
      from public.app_error_reports r
     where r.last_seen > now() - make_interval(days => least(greatest(coalesce(p_days, 14), 1), 60))
     order by r.last_seen desc
     limit least(greatest(coalesce(p_limit, 200), 1), 500);
end $$;
revoke all on function public.app_error_list(integer, integer) from public, anon;
grant execute on function public.app_error_list(integer, integer) to authenticated;

-- Clear one report (p_id) or all of them (null).
create or replace function public.app_error_clear(p_id bigint default null)
returns integer
language plpgsql
security definer
set search_path to ''
as $$
declare v_count integer;
begin
  if not (public.has_capability('audit.read') or public.has_capability('admin.access')) then
    raise exception using errcode = '42501', message = 'forbidden';
  end if;
  delete from public.app_error_reports where p_id is null or id = p_id;
  get diagnostics v_count = row_count;
  return v_count;
end $$;
revoke all on function public.app_error_clear(bigint) from public, anon;
grant execute on function public.app_error_clear(bigint) to authenticated;
