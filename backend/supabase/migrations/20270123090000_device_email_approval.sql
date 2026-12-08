-- New-phone approval by emailed code (turn 120, section 8).
--
-- An encrypted-chat device that is waiting for approval can now be approved
-- with a 6-digit code sent to the account's email, as well as from another
-- approved phone. The code reuses the auth email token table and its rules:
-- one code at a time, 60 s between sends, 6 sends per hour, 10 minutes to use
-- it, 5 wrong tries and it is locked. The code is bound to the device id (it
-- is part of the hashed value), so a code sent for one phone cannot approve
-- another. The website API (service role) checks the member's own JWT first,
-- then calls e2ee_device_approve_verified; the member's other phones get an
-- alert and the account gets a security email.

alter table public.auth_email_tokens drop constraint if exists auth_email_tokens_purpose_check;
alter table public.auth_email_tokens add constraint auth_email_tokens_purpose_check
  check (purpose in ('signup', 'reset', 'invite', 'notice', 'device'));

create or replace function public.auth_email_token_issue(
  p_user_id uuid,
  p_email text,
  p_purpose text,
  p_code_hash text,
  p_link_hash text,
  p_code_ttl_seconds integer,
  p_link_ttl_seconds integer,
  p_ip_hash text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text := lower(trim(p_email));
  v_last timestamptz;
  v_count integer;
  v_id uuid;
begin
  if v_email is null or char_length(v_email) not between 3 and 254
     or p_purpose not in ('signup', 'reset', 'invite', 'notice', 'device')
     or coalesce(p_code_ttl_seconds, 0) not between 60 and 3600
     or (p_link_hash is not null and coalesce(p_link_ttl_seconds, 0) not between 60 and 172800) then
    return jsonb_build_object('status', 'invalid');
  end if;
  -- One issuer at a time per address and purpose.
  perform pg_advisory_xact_lock(hashtextextended('auth_email:' || v_email || ':' || p_purpose, 0));

  select max(created_at) into v_last
  from public.auth_email_tokens where email = v_email and purpose = p_purpose;
  if v_last is not null and v_last > now() - interval '60 seconds' then
    return jsonb_build_object('status', 'cooldown', 'retry_after', greatest(1, ceil(extract(epoch from (v_last + interval '60 seconds' - now())))::int));
  end if;

  select count(*) into v_count
  from public.auth_email_tokens where email = v_email and created_at > now() - interval '1 hour';
  if v_count >= 6 then
    perform public.auth_email_log('limited_email', p_purpose, p_user_id, v_email, p_ip_hash);
    return jsonb_build_object('status', 'limited', 'retry_after', 3600);
  end if;

  if p_ip_hash is not null then
    select count(*) into v_count
    from public.auth_email_tokens where ip_hash = p_ip_hash and created_at > now() - interval '1 hour';
    if v_count >= 30 then
      perform public.auth_email_log('limited_network', p_purpose, p_user_id, v_email, p_ip_hash);
      return jsonb_build_object('status', 'limited', 'retry_after', 3600);
    end if;
  end if;

  update public.auth_email_tokens
     set revoked_at = now()
   where email = v_email and purpose = p_purpose and consumed_at is null and revoked_at is null;

  insert into public.auth_email_tokens (user_id, email, purpose, code_hash, link_hash, expires_at, link_expires_at, ip_hash)
  values (
    p_user_id, v_email, p_purpose, p_code_hash, p_link_hash,
    now() + make_interval(secs => p_code_ttl_seconds),
    case when p_link_hash is null then null else now() + make_interval(secs => p_link_ttl_seconds) end,
    p_ip_hash
  )
  returning id into v_id;

  perform public.auth_email_log('issued', p_purpose, p_user_id, v_email, p_ip_hash);

  -- Housekeeping: spent tokens after a day, audit rows after 90 days.
  delete from public.auth_email_tokens where created_at < now() - interval '2 days';
  delete from public.auth_email_events where created_at < now() - interval '90 days';

  return jsonb_build_object('status', 'ok', 'id', v_id);
end;
$$;

revoke all on function public.auth_email_token_issue(uuid, text, text, text, text, integer, integer, text) from public, anon, authenticated;
grant execute on function public.auth_email_token_issue(uuid, text, text, text, text, integer, integer, text) to service_role;

-- Called by the website API only, after the emailed code for this exact device was accepted.
create or replace function public.e2ee_device_approve_verified(p_user_id uuid, p_device_id integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  d public.e2ee_devices%rowtype;
begin
  if p_user_id is null or p_device_id is null then
    return jsonb_build_object('status', 'invalid');
  end if;
  select * into d from public.e2ee_devices x where x.user_id = p_user_id and x.device_id = p_device_id for update;
  if d.device_id is null or d.revoked_at is not null then
    return jsonb_build_object('status', 'not_found');
  end if;
  if d.approved_at is not null then
    return jsonb_build_object('status', 'ok', 'already', true, 'name', d.name);
  end if;
  update public.e2ee_devices set approved_at = now(), approved_by_device = null
   where user_id = p_user_id and device_id = p_device_id;
  return jsonb_build_object('status', 'ok', 'already', false, 'name', d.name);
end;
$$;

revoke all on function public.e2ee_device_approve_verified(uuid, integer) from public, anon, authenticated;
grant execute on function public.e2ee_device_approve_verified(uuid, integer) to service_role;

-- The device the code is being sent for must belong to the member and still be waiting.
create or replace function public.e2ee_device_pending(p_user_id uuid, p_device_id integer)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select jsonb_build_object('pending', x.approved_at is null, 'name', x.name)
       from public.e2ee_devices x
      where x.user_id = p_user_id and x.device_id = p_device_id and x.revoked_at is null),
    jsonb_build_object('pending', false, 'missing', true));
$$;

revoke all on function public.e2ee_device_pending(uuid, integer) from public, anon, authenticated;
grant execute on function public.e2ee_device_pending(uuid, integer) to service_role;
