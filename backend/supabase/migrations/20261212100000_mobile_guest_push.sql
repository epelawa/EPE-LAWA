-- EPE LAWA — guest push for the Android app.
--
-- The app is guest-first, so news alerts must not require an account. A guest
-- install registers its Expo push token through a narrow SECURITY DEFINER RPC
-- (the table itself stays owner-only and unreadable by anon). Guest rows have
-- user_id = null and carry their own topic switches; member rows keep using
-- notification_preferences. A guest RPC can never modify a member-owned row.

alter table public.mobile_devices alter column user_id drop not null;
alter table public.mobile_devices add column if not exists push_news boolean not null default true;
alter table public.mobile_devices add column if not exists push_radio boolean not null default false;

create index if not exists mobile_devices_guest_news_idx on public.mobile_devices (push_news) where user_id is null and enabled;
create index if not exists mobile_devices_guest_radio_idx on public.mobile_devices (push_radio) where user_id is null and enabled;

create or replace function public.mobile_device_register_guest(
  p_token text,
  p_platform text default 'android',
  p_app_version text default null,
  p_news boolean default true,
  p_radio boolean default false
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_platform text := case when p_platform in ('android', 'ios') then p_platform else 'android' end;
  v_version text := case when p_app_version is null or char_length(p_app_version) > 40 then null else p_app_version end;
begin
  if p_token is null or p_token !~ '^ExponentPushToken\[[A-Za-z0-9_-]{8,}\]$' then
    return false;
  end if;
  insert into public.mobile_devices (user_id, expo_push_token, platform, app_version, enabled, push_news, push_radio)
  values (null, p_token, v_platform, v_version, true, coalesce(p_news, true), coalesce(p_radio, false))
  on conflict (expo_push_token) do update
    set push_news = excluded.push_news,
        push_radio = excluded.push_radio,
        app_version = excluded.app_version,
        platform = excluded.platform,
        enabled = true
    where public.mobile_devices.user_id is null;
  return true;
end;
$$;

create or replace function public.mobile_device_unregister_guest(p_token text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_token is null or p_token !~ '^ExponentPushToken\[[A-Za-z0-9_-]{8,}\]$' then
    return false;
  end if;
  delete from public.mobile_devices where expo_push_token = p_token and user_id is null;
  return true;
end;
$$;

revoke all on function public.mobile_device_register_guest(text, text, text, boolean, boolean) from public;
revoke all on function public.mobile_device_unregister_guest(text) from public;
grant execute on function public.mobile_device_register_guest(text, text, text, boolean, boolean) to anon, authenticated;
grant execute on function public.mobile_device_unregister_guest(text) to anon, authenticated;
