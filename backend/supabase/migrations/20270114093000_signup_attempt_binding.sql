-- Signup credentials are set only after the email is proven (release audit, critical).
--
-- Before: a repeated sign-up for an address that was not yet confirmed changed the
-- account's password straight away and then asked for a new code. If the new code
-- was not issued (60-second cooldown, hourly cap, mail failure) the older code was
-- still live, and entering it confirmed the account with the *retry's* password.
--
-- Now every sign-up attempt is one immutable challenge row: the bcrypt hash of that
-- attempt's password and its profile details are stored on the very row that holds
-- its code and link. Nothing on the account changes until that row's code or link
-- is used; consuming it returns that row's credentials and the server applies them
-- while confirming the email. An older challenge is revoked when a newer one is
-- issued, and can only ever apply its own (older) credentials. A resend keeps the
-- latest attempt's credentials (it carries them to the new row); it never takes
-- new ones. Service-role only, like the rest of the token tables.

alter table public.auth_email_tokens
  add column if not exists attempt_password_hash text,
  add column if not exists attempt_meta jsonb;

alter table public.auth_email_tokens drop constraint if exists auth_email_tokens_attempt_hash_shape;
alter table public.auth_email_tokens add constraint auth_email_tokens_attempt_hash_shape
  check (attempt_password_hash is null or (purpose = 'signup' and attempt_password_hash ~ '^\$2[aby]\$[0-9]{2}\$[./A-Za-z0-9]{53}$'));
alter table public.auth_email_tokens drop constraint if exists auth_email_tokens_attempt_meta_shape;
alter table public.auth_email_tokens add constraint auth_email_tokens_attempt_meta_shape
  check (attempt_meta is null or (jsonb_typeof(attempt_meta) = 'object' and pg_column_size(attempt_meta) <= 2048));

-- Bind one attempt's credentials to the challenge just issued for it. Write-once:
-- a row that already carries credentials (or was used, revoked or not a signup
-- challenge) is refused, so a challenge can never be re-pointed at new details.
create or replace function public.auth_signup_attempt_stage(p_token_id uuid, p_user_id uuid, p_password text, p_meta jsonb)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_meta jsonb := coalesce(p_meta, '{}'::jsonb);
begin
  if p_token_id is null or p_user_id is null or p_password is null
     or char_length(p_password) not between 8 and 200 or jsonb_typeof(v_meta) <> 'object' then
    return false;
  end if;
  update public.auth_email_tokens
     set attempt_password_hash = extensions.crypt(p_password, extensions.gen_salt('bf', 10)),
         attempt_meta = jsonb_strip_nulls(jsonb_build_object('handle', v_meta->>'handle', 'display_name', v_meta->>'display_name'))
   where id = p_token_id and user_id = p_user_id and purpose = 'signup'
     and consumed_at is null and revoked_at is null and attempt_password_hash is null;
  return found;
end;
$$;

revoke all on function public.auth_signup_attempt_stage(uuid, uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.auth_signup_attempt_stage(uuid, uuid, text, jsonb) to service_role;

-- A resend continues the same attempt: copy the credentials of the newest earlier
-- signup challenge for this account (the one this resend just revoked) onto the
-- new row. Never takes credentials from outside the database.
create or replace function public.auth_signup_attempt_carry(p_token_id uuid, p_user_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_new public.auth_email_tokens%rowtype;
  v_prev public.auth_email_tokens%rowtype;
begin
  select * into v_new from public.auth_email_tokens
   where id = p_token_id and user_id = p_user_id and purpose = 'signup'
     and consumed_at is null and revoked_at is null and attempt_password_hash is null
   for update;
  if not found then return false; end if;
  select * into v_prev from public.auth_email_tokens
   where user_id = p_user_id and purpose = 'signup' and id <> v_new.id
     and created_at <= v_new.created_at and consumed_at is null
     and attempt_password_hash is not null and created_at > now() - interval '2 days'
   order by created_at desc
   limit 1;
  if not found then return false; end if;
  update public.auth_email_tokens
     set attempt_password_hash = v_prev.attempt_password_hash, attempt_meta = v_prev.attempt_meta
   where id = v_new.id;
  return true;
end;
$$;

revoke all on function public.auth_signup_attempt_carry(uuid, uuid) from public, anon, authenticated;
grant execute on function public.auth_signup_attempt_carry(uuid, uuid) to service_role;

-- Code check, unchanged rules (newest live code only, row-locked, single use,
-- 5 tries); a signup code now also returns the credentials of its own attempt.
create or replace function public.auth_email_code_consume(p_email text, p_purpose text, p_code_hash text, p_ip_hash text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text := lower(trim(p_email));
  v_row public.auth_email_tokens%rowtype;
begin
  if v_email is null or p_code_hash is null or p_code_hash !~ '^[a-f0-9]{64}$' then
    return jsonb_build_object('status', 'invalid');
  end if;
  select * into v_row
  from public.auth_email_tokens
  where email = v_email and purpose = p_purpose and code_hash is not null
    and consumed_at is null and revoked_at is null
  order by created_at desc
  limit 1
  for update;

  if not found then
    perform public.auth_email_log('code_unknown', p_purpose, null, v_email, p_ip_hash);
    return jsonb_build_object('status', 'invalid');
  end if;
  if v_row.expires_at <= now() then
    return jsonb_build_object('status', 'expired');
  end if;
  if v_row.attempts >= v_row.max_attempts then
    return jsonb_build_object('status', 'locked');
  end if;

  if v_row.code_hash = p_code_hash then
    update public.auth_email_tokens set consumed_at = now() where id = v_row.id;
    perform public.auth_email_log('code_ok', p_purpose, v_row.user_id, v_email, p_ip_hash);
    return jsonb_strip_nulls(jsonb_build_object(
      'status', 'ok', 'user_id', v_row.user_id, 'email', v_row.email,
      'password_hash', v_row.attempt_password_hash, 'meta', v_row.attempt_meta));
  end if;

  update public.auth_email_tokens set attempts = attempts + 1 where id = v_row.id;
  perform public.auth_email_log('code_wrong', p_purpose, v_row.user_id, v_email, p_ip_hash);
  if v_row.attempts + 1 >= v_row.max_attempts then
    return jsonb_build_object('status', 'locked');
  end if;
  return jsonb_build_object('status', 'invalid', 'remaining', v_row.max_attempts - v_row.attempts - 1);
end;
$$;

revoke all on function public.auth_email_code_consume(text, text, text, text) from public, anon, authenticated;
grant execute on function public.auth_email_code_consume(text, text, text, text) to service_role;

-- Link use, unchanged rules (one conditional UPDATE); returns its attempt's credentials too.
create or replace function public.auth_email_link_consume(p_purpose text, p_link_hash text, p_ip_hash text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid;
  v_email text;
  v_hash text;
  v_meta jsonb;
begin
  if p_link_hash is null or p_link_hash !~ '^[a-f0-9]{64}$' then
    return jsonb_build_object('status', 'invalid');
  end if;
  update public.auth_email_tokens
     set consumed_at = now()
   where link_hash = p_link_hash and purpose = p_purpose
     and consumed_at is null and revoked_at is null
     and link_expires_at is not null and link_expires_at > now()
  returning user_id, email, attempt_password_hash, attempt_meta into v_user, v_email, v_hash, v_meta;
  if v_email is null then
    perform public.auth_email_log('link_rejected', p_purpose, null, null, p_ip_hash);
    return jsonb_build_object('status', 'invalid');
  end if;
  perform public.auth_email_log('link_ok', p_purpose, v_user, v_email, p_ip_hash);
  return jsonb_strip_nulls(jsonb_build_object('status', 'ok', 'user_id', v_user, 'email', v_email, 'password_hash', v_hash, 'meta', v_meta));
end;
$$;

revoke all on function public.auth_email_link_consume(text, text, text) from public, anon, authenticated;
grant execute on function public.auth_email_link_consume(text, text, text) to service_role;
