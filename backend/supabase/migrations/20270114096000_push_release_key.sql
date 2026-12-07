-- Reliable push detach at sign-out (release audit: Android kept personal alerts).
--
-- Before: signing out removed this phone's member push row only if the app could
-- fetch its Expo token again and reach the website within 4 seconds, with the
-- member's session. On Android the token fetch goes through Google/Expo and is
-- often slower than that (or offline), so the row stayed and the next person on
-- the phone kept receiving the previous member's replies and messages.
--
-- Now registration returns a random release key (only its SHA-256 is stored).
-- The phone keeps the key with the token it registered, and can detach later with
-- no session at all: mobile_device_release deletes the member row only when both
-- the token and the key match. Pending releases are retried until they succeed.

alter table public.mobile_devices
  add column if not exists release_key_hash text
    check (release_key_hash is null or release_key_hash ~ '^[0-9a-f]{64}$');

create or replace function public.mobile_device_release(p_token text, p_key text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  if p_token is null or p_token !~ '^ExponentPushToken\[[A-Za-z0-9_-]{8,}\]$'
     or p_key is null or char_length(p_key) not between 20 and 100 then
    return false;
  end if;
  delete from public.mobile_devices
   where expo_push_token = p_token
     and user_id is not null
     and release_key_hash = encode(sha256(convert_to(p_key, 'UTF8')), 'hex');
  get diagnostics v_count = row_count;
  return v_count > 0;
end;
$$;

revoke all on function public.mobile_device_release(text, text) from public;
grant execute on function public.mobile_device_release(text, text) to anon, authenticated;
