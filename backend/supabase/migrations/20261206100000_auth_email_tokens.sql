-- EPE LAWA's own email verification, confirmation links and password reset.
--
-- Supabase Auth stays the identity provider, but it no longer sends any auth
-- email: the app issues its own codes and links, emails them through Resend,
-- and confirms the account / sets the password with server-side admin calls.
--
-- Only keyed hashes are stored (HMAC with a server-side pepper), never a code
-- or a link token. Codes live 5 minutes, allow 5 wrong tries, and are consumed
-- once, atomically, under a row lock. Every new code revokes the older ones.
-- Per-address cooldown (60 s) and hourly caps (address and network) are
-- enforced here so parallel requests cannot slip past them.
-- Everything is service-role only; no client role can read or call any of it.

create table if not exists public.auth_email_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users (id) on delete cascade,
  email text not null check (char_length(email) between 3 and 254 and email = lower(email)),
  purpose text not null check (purpose in ('signup', 'reset', 'invite', 'notice')),
  code_hash text check (code_hash is null or code_hash ~ '^[a-f0-9]{64}$'),
  link_hash text unique check (link_hash is null or link_hash ~ '^[a-f0-9]{64}$'),
  attempts smallint not null default 0 check (attempts >= 0),
  max_attempts smallint not null default 5 check (max_attempts between 1 and 10),
  expires_at timestamptz not null,
  link_expires_at timestamptz,
  consumed_at timestamptz,
  revoked_at timestamptz,
  ip_hash text check (ip_hash is null or char_length(ip_hash) <= 128),
  created_at timestamptz not null default now()
);

create index if not exists auth_email_tokens_user_idx on public.auth_email_tokens (user_id);
create index if not exists auth_email_tokens_lookup_idx on public.auth_email_tokens (email, purpose, created_at desc);
create index if not exists auth_email_tokens_ip_idx on public.auth_email_tokens (ip_hash, created_at desc);

alter table public.auth_email_tokens enable row level security;
revoke all on public.auth_email_tokens from public, anon, authenticated;
grant select, insert, update, delete on public.auth_email_tokens to service_role;

-- Audit trail without secrets: no codes, no link tokens, no raw addresses.
create table if not exists public.auth_email_events (
  id bigint generated always as identity primary key,
  event text not null check (char_length(event) between 2 and 40),
  purpose text check (purpose is null or char_length(purpose) <= 20),
  user_id uuid,
  email_hash text check (email_hash is null or char_length(email_hash) <= 64),
  ip_hash text check (ip_hash is null or char_length(ip_hash) <= 128),
  created_at timestamptz not null default now()
);

create index if not exists auth_email_events_created_idx on public.auth_email_events (created_at desc);

alter table public.auth_email_events enable row level security;
revoke all on public.auth_email_events from public, anon, authenticated;
grant select, insert, delete on public.auth_email_events to service_role;

create or replace function public.auth_email_log(p_event text, p_purpose text, p_user_id uuid, p_email text, p_ip_hash text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.auth_email_events (event, purpose, user_id, email_hash, ip_hash)
  values (
    left(p_event, 40), left(p_purpose, 20), p_user_id,
    case when p_email is null then null else encode(extensions.digest(lower(p_email), 'sha256'), 'hex') end,
    left(p_ip_hash, 128)
  );
exception when others then
  -- Logging must never break a sign-in; fall back to a row without the address hash.
  insert into public.auth_email_events (event, purpose, user_id, ip_hash)
  values (left(p_event, 40), left(p_purpose, 20), p_user_id, left(p_ip_hash, 128));
end;
$$;

revoke all on function public.auth_email_log(text, text, uuid, text, text) from public, anon, authenticated;
grant execute on function public.auth_email_log(text, text, uuid, text, text) to service_role;

-- Who owns this address? Server-side only, so the answer never reaches a visitor.
create or replace function public.auth_user_lookup(p_email text)
returns table (user_id uuid, confirmed boolean, display_name text, has_password boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return query
    select u.id,
           u.email_confirmed_at is not null,
           nullif(left(coalesce(u.raw_user_meta_data ->> 'display_name', u.raw_user_meta_data ->> 'full_name', u.raw_user_meta_data ->> 'name', ''), 60), ''),
           coalesce(u.encrypted_password, '') <> ''
    from auth.users u
    where lower(u.email) = lower(trim(p_email))
    order by u.created_at
    limit 1;
end;
$$;

revoke all on function public.auth_user_lookup(text) from public, anon, authenticated;
grant execute on function public.auth_user_lookup(text) to service_role;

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
     or p_purpose not in ('signup', 'reset', 'invite', 'notice')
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

-- Check a 6-digit code: newest live code only, row-locked, single use, 5 tries.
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
    return jsonb_build_object('status', 'ok', 'user_id', v_row.user_id, 'email', v_row.email);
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

-- Is this link still usable? Read-only, so mail scanners that open links consume nothing.
create or replace function public.auth_email_link_peek(p_purpose text, p_link_hash text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_row public.auth_email_tokens%rowtype;
begin
  if p_link_hash is null or p_link_hash !~ '^[a-f0-9]{64}$' then
    return jsonb_build_object('status', 'invalid');
  end if;
  select * into v_row from public.auth_email_tokens where link_hash = p_link_hash and purpose = p_purpose;
  if not found then return jsonb_build_object('status', 'invalid'); end if;
  if v_row.consumed_at is not null then return jsonb_build_object('status', 'used'); end if;
  if v_row.revoked_at is not null or v_row.link_expires_at is null or v_row.link_expires_at <= now() then
    return jsonb_build_object('status', 'expired');
  end if;
  return jsonb_build_object('status', 'ok', 'email', v_row.email);
end;
$$;

revoke all on function public.auth_email_link_peek(text, text) from public, anon, authenticated;
grant execute on function public.auth_email_link_peek(text, text) to service_role;

-- Use a link once: a single conditional UPDATE, so two clicks cannot both win.
create or replace function public.auth_email_link_consume(p_purpose text, p_link_hash text, p_ip_hash text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid;
  v_email text;
begin
  if p_link_hash is null or p_link_hash !~ '^[a-f0-9]{64}$' then
    return jsonb_build_object('status', 'invalid');
  end if;
  update public.auth_email_tokens
     set consumed_at = now()
   where link_hash = p_link_hash and purpose = p_purpose
     and consumed_at is null and revoked_at is null
     and link_expires_at is not null and link_expires_at > now()
  returning user_id, email into v_user, v_email;
  if v_email is null then
    perform public.auth_email_log('link_rejected', p_purpose, null, null, p_ip_hash);
    return jsonb_build_object('status', 'invalid');
  end if;
  perform public.auth_email_log('link_ok', p_purpose, v_user, v_email, p_ip_hash);
  return jsonb_build_object('status', 'ok', 'user_id', v_user, 'email', v_email);
end;
$$;

revoke all on function public.auth_email_link_consume(text, text, text) from public, anon, authenticated;
grant execute on function public.auth_email_link_consume(text, text, text) to service_role;

-- After a password reset: end every existing session (refresh tokens go with
-- them) and void any other outstanding reset links for the account.
create or replace function public.auth_revoke_user_sessions(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_user_id is null then return; end if;
  delete from auth.sessions where user_id = p_user_id;
  update public.auth_email_tokens
     set revoked_at = now()
   where user_id = p_user_id and purpose in ('reset', 'invite') and consumed_at is null and revoked_at is null;
  perform public.auth_email_log('sessions_revoked', null, p_user_id, null, null);
end;
$$;

revoke all on function public.auth_revoke_user_sessions(uuid) from public, anon, authenticated;
grant execute on function public.auth_revoke_user_sessions(uuid) to service_role;
