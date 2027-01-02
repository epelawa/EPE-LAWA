alter table public.member_privacy add column if not exists birth_month smallint;
alter table public.member_privacy add column if not exists birth_day smallint;
alter table public.member_privacy add column if not exists birthday_emails boolean not null default false;
alter table public.member_privacy add column if not exists checkin_emails boolean not null default false;
alter table public.member_privacy add column if not exists checkin_unsubscribed_at timestamptz;

alter table public.member_privacy drop constraint if exists member_privacy_birth_date_check;
alter table public.member_privacy add constraint member_privacy_birth_date_check check (
  (birth_month is null and birth_day is null)
  or (
    birth_month is not null and birth_day is not null
    and birth_month between 1 and 12
    and birth_day between 1 and case birth_month
      when 2 then 29 when 4 then 30 when 6 then 30 when 9 then 30 when 11 then 30
      else 31
    end
  )
);
alter table public.member_privacy drop constraint if exists member_privacy_birthday_consent_check;
alter table public.member_privacy add constraint member_privacy_birthday_consent_check
  check (not birthday_emails or (birth_month is not null and birth_day is not null));

create or replace function public.member_privacy_get()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := public.chat_actor(false);
  v jsonb;
begin
  select to_jsonb(x) - 'user_id' - 'updated_at' into v from public.member_privacy x where x.user_id = v_uid;
  return coalesce(v, jsonb_build_object('last_seen', 'everyone', 'photo', 'everyone', 'about', 'everyone', 'online', 'everyone',
    'read_receipts', true, 'typing', true, 'who_can_add', 'contacts', 'disappearing_default', null,
    'birth_month', null, 'birth_day', null, 'birthday_emails', false, 'checkin_emails', false, 'checkin_unsubscribed_at', null))
    || jsonb_build_object('message_policy', (select p.message_policy from public.profiles p where p.user_id = v_uid),
       'phone_discoverable', exists (select 1 from public.member_phone_discovery d where d.user_id = v_uid));
end $$;

create or replace function public.member_communication_preferences_set(
  p_birth_month integer,
  p_birth_day integer,
  p_birthday_emails boolean,
  p_checkin_emails boolean
)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := public.chat_actor(false);
begin
  if p_birthday_emails is null or p_checkin_emails is null then
    raise exception using errcode = '22023', message = 'invalid_communication_consent';
  end if;
  if (p_birth_month is null) <> (p_birth_day is null)
    or (p_birth_month is not null and (p_birth_month not between 1 and 12 or p_birth_day not between 1 and 31)) then
    raise exception using errcode = '22023', message = 'invalid_birthday';
  end if;
  if p_birth_month = 2 and p_birth_day > 29 then
    raise exception using errcode = '22023', message = 'invalid_birthday';
  end if;
  if p_birth_month in (4, 6, 9, 11) and p_birth_day > 30 then
    raise exception using errcode = '22023', message = 'invalid_birthday';
  end if;
  if p_birthday_emails and (p_birth_month is null or p_birth_day is null) then
    raise exception using errcode = '22023', message = 'birthday_date_required';
  end if;
  if p_checkin_emails and not exists (
    select 1 from auth.users u where u.id = v_uid and u.email_confirmed_at is not null and u.deleted_at is null
  ) then
    raise exception using errcode = '42501', message = 'email_confirmation_required';
  end if;

  insert into public.member_privacy (user_id) values (v_uid) on conflict (user_id) do nothing;
  update public.member_privacy set
    birth_month = p_birth_month,
    birth_day = p_birth_day,
    birthday_emails = p_birthday_emails,
    checkin_emails = p_checkin_emails,
    checkin_unsubscribed_at = case when p_checkin_emails then null else coalesce(checkin_unsubscribed_at, now()) end
  where user_id = v_uid;
end $$;
revoke all on function public.member_communication_preferences_set(integer, integer, boolean, boolean) from public, anon;
grant execute on function public.member_communication_preferences_set(integer, integer, boolean, boolean) to authenticated;

create table if not exists public.member_communication_tokens (
  token_hash text primary key check (token_hash ~ '^[a-f0-9]{64}$'),
  user_id uuid not null references public.profiles(user_id) on delete cascade,
  kind text not null check (kind in ('birthday', 'checkin')),
  created_at timestamptz not null default now()
);
create index if not exists member_communication_tokens_user_idx on public.member_communication_tokens(user_id, kind, created_at);
alter table public.member_communication_tokens enable row level security;
revoke all on public.member_communication_tokens from public, anon, authenticated;
grant select, insert, update, delete on public.member_communication_tokens to service_role;

create or replace function public.member_communication_unsubscribe(p_token_hash text, p_kind text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid;
begin
  if p_token_hash is null or p_token_hash !~ '^[a-f0-9]{64}$' or p_kind not in ('birthday', 'checkin') then
    return false;
  end if;
  delete from public.member_communication_tokens t
    where t.token_hash = p_token_hash and t.kind = p_kind
    returning t.user_id into v_uid;
  if v_uid is null then return false; end if;
  insert into public.member_privacy (user_id) values (v_uid) on conflict (user_id) do nothing;
  update public.member_privacy set
    birthday_emails = case when p_kind = 'birthday' then false else birthday_emails end,
    checkin_emails = case when p_kind = 'checkin' then false else checkin_emails end,
    checkin_unsubscribed_at = case when p_kind = 'checkin' then now() else checkin_unsubscribed_at end
  where user_id = v_uid;
  return true;
end $$;
revoke all on function public.member_communication_unsubscribe(text, text) from public;
grant execute on function public.member_communication_unsubscribe(text, text) to anon, authenticated, service_role;

create table if not exists public.member_communication_settings (
  id smallint primary key default 1 check (id = 1),
  birthday_enabled boolean not null default false,
  checkin_enabled boolean not null default false,
  daily_limit smallint not null default 50 check (daily_limit between 1 and 50),
  timezone text not null default 'Africa/Lagos' check (timezone = 'Africa/Lagos'),
  birthday_messages jsonb not null default '["Happy birthday from EPE LAWA. We hope your day is peaceful and meaningful.","Wishing you a joyful birthday from your EPE LAWA community.","Happy birthday! Thank you for being part of Epe Division."]'::jsonb,
  checkin_messages jsonb not null default '["A gentle check-in from EPE LAWA. We are here if you need community news or support.","Checking in from Epe Division. You can update your preferences at any time.","A little hello from EPE LAWA. We are glad you are part of this community."]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint member_communication_settings_birthday_messages check (
    jsonb_typeof(birthday_messages) = 'array' and jsonb_array_length(birthday_messages) between 1 and 10
  ),
  constraint member_communication_settings_checkin_messages check (
    jsonb_typeof(checkin_messages) = 'array' and jsonb_array_length(checkin_messages) between 1 and 10
  )
);
insert into public.member_communication_settings (id) values (1) on conflict (id) do nothing;
drop trigger if exists member_communication_settings_updated_at on public.member_communication_settings;
create trigger member_communication_settings_updated_at before update on public.member_communication_settings
  for each row execute function public.set_updated_at();
alter table public.member_communication_settings enable row level security;
revoke all on public.member_communication_settings from public, anon, authenticated;
grant select, insert, update, delete on public.member_communication_settings to service_role;

create or replace function public.member_communication_messages_valid(p_messages jsonb)
returns boolean language sql immutable set search_path = '' as $$
  select jsonb_typeof(p_messages) = 'array'
    and jsonb_array_length(p_messages) between 1 and 10
    and not exists (select 1 from jsonb_array_elements(p_messages) e where jsonb_typeof(e) <> 'string')
    and not exists (select 1 from jsonb_array_elements_text(p_messages) t where char_length(btrim(t)) not between 1 and 500);
$$;
revoke all on function public.member_communication_messages_valid(jsonb) from public, anon, authenticated;

create or replace function public.member_communication_admin_get()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.staff_full_admin() then
    raise exception using errcode = '42501', message = 'communication_admin_forbidden';
  end if;
  return (select to_jsonb(s) from public.member_communication_settings s where s.id = 1);
end $$;
revoke all on function public.member_communication_admin_get() from public, anon;
grant execute on function public.member_communication_admin_get() to authenticated;

create or replace function public.member_communication_settings_get()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception using errcode = '42501', message = 'communication_settings_forbidden';
  end if;
  return (select to_jsonb(s) from public.member_communication_settings s where s.id = 1);
end $$;
revoke all on function public.member_communication_settings_get() from public, anon, authenticated;
grant execute on function public.member_communication_settings_get() to service_role;

create or replace function public.member_communication_admin_update(
  p_birthday_enabled boolean,
  p_checkin_enabled boolean,
  p_daily_limit integer,
  p_timezone text,
  p_birthday_messages jsonb,
  p_checkin_messages jsonb
)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.staff_full_admin() then
    raise exception using errcode = '42501', message = 'communication_admin_forbidden';
  end if;
  if p_birthday_enabled is null or p_checkin_enabled is null or p_daily_limit not between 1 and 50
    or p_timezone <> 'Africa/Lagos'
    or not public.member_communication_messages_valid(p_birthday_messages)
    or not public.member_communication_messages_valid(p_checkin_messages) then
    raise exception using errcode = '22023', message = 'invalid_communication_settings';
  end if;
  update public.member_communication_settings set
    birthday_enabled = p_birthday_enabled,
    checkin_enabled = p_checkin_enabled,
    daily_limit = p_daily_limit,
    timezone = p_timezone,
    birthday_messages = p_birthday_messages,
    checkin_messages = p_checkin_messages
  where id = 1;
end $$;
revoke all on function public.member_communication_admin_update(boolean, boolean, integer, text, jsonb, jsonb) from public, anon;
grant execute on function public.member_communication_admin_update(boolean, boolean, integer, text, jsonb, jsonb) to authenticated;

create table if not exists public.member_communication_deliveries (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles(user_id) on delete cascade,
  kind text not null check (kind in ('birthday', 'checkin')),
  delivery_date date not null,
  status text not null default 'queued' check (status in ('queued', 'sending', 'sent', 'failed', 'cancelled')),
  attempts smallint not null default 0 check (attempts between 0 and 50),
  claimed_at timestamptz,
  provider_id text,
  last_error text check (last_error is null or char_length(last_error) <= 120),
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  updated_at timestamptz not null default now(),
  unique (user_id, kind, delivery_date)
);
create index if not exists member_communication_deliveries_date_idx on public.member_communication_deliveries(delivery_date, kind, status);
create index if not exists member_communication_deliveries_provider_idx on public.member_communication_deliveries(provider_id) where provider_id is not null;
drop trigger if exists member_communication_deliveries_updated_at on public.member_communication_deliveries;
create trigger member_communication_deliveries_updated_at before update on public.member_communication_deliveries
  for each row execute function public.set_updated_at();
alter table public.member_communication_deliveries enable row level security;
revoke all on public.member_communication_deliveries from public, anon, authenticated;
grant select, insert, update, delete on public.member_communication_deliveries to service_role;

alter table public.member_communication_tokens add column if not exists delivery_id bigint;
alter table public.member_communication_tokens drop constraint if exists member_communication_tokens_delivery_fk;
alter table public.member_communication_tokens add constraint member_communication_tokens_delivery_fk
  foreign key (delivery_id) references public.member_communication_deliveries(id) on delete cascade;
create unique index if not exists member_communication_tokens_delivery_idx
  on public.member_communication_tokens(delivery_id, kind) where delivery_id is not null;

create table if not exists public.member_communication_suppressions (
  user_id uuid not null references public.profiles(user_id) on delete cascade,
  kind text not null check (kind in ('birthday', 'checkin', 'all')),
  reason text not null check (char_length(reason) between 1 and 120),
  created_at timestamptz not null default now(),
  primary key (user_id, kind)
);
alter table public.member_communication_suppressions enable row level security;
revoke all on public.member_communication_suppressions from public, anon, authenticated;
grant select, insert, update, delete on public.member_communication_suppressions to service_role;

create or replace function public.member_birthday_matches(p_month integer, p_day integer, p_date date)
returns boolean language sql immutable set search_path = '' as $$
  select case
    when p_month = 2 and p_day = 29 then
      extract(month from p_date) = 2 and extract(day from p_date) = case
        when extract(year from p_date)::integer % 4 = 0
          and (extract(year from p_date)::integer % 100 <> 0 or extract(year from p_date)::integer % 400 = 0)
        then 29 else 28 end
    else extract(month from p_date) = p_month and extract(day from p_date) = p_day
  end;
$$;
revoke all on function public.member_birthday_matches(integer, integer, date) from public, anon, authenticated;

create or replace function public.member_communication_eligible(p_user uuid, p_kind text, p_date date)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from auth.users u
    join public.profiles p on p.user_id = u.id and p.deleted_at is null
    join public.member_privacy pr on pr.user_id = u.id
    where u.id = p_user
      and u.email is not null and u.email_confirmed_at is not null and u.deleted_at is null
      and not exists (
        select 1 from public.member_communication_suppressions s
        where s.user_id = u.id and (s.kind = 'all' or s.kind = p_kind)
      )
      and case p_kind
        when 'birthday' then pr.birthday_emails and public.member_birthday_matches(pr.birth_month, pr.birth_day, p_date)
        when 'checkin' then pr.checkin_emails and pr.checkin_unsubscribed_at is null
        else false
      end
  );
$$;
revoke all on function public.member_communication_eligible(uuid, text, date) from public, anon, authenticated;
grant execute on function public.member_communication_eligible(uuid, text, date) to service_role;

create or replace function public.member_communication_claim(p_kind text, p_date date, p_limit integer default 50)
returns table (delivery_id bigint, member_id uuid, recipient_email text, recipient_name text, communication_kind text, for_date date)
language plpgsql security definer set search_path = '' as $$
declare
  v_birthday boolean;
  v_checkin boolean;
  v_daily integer;
  v_used integer;
  v_remaining integer;
  v_count integer;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception using errcode = '42501', message = 'communication_claim_forbidden';
  end if;
  if p_kind not in ('birthday', 'checkin') or p_date is null then
    raise exception using errcode = '22023', message = 'invalid_communication_claim';
  end if;
  select s.birthday_enabled, s.checkin_enabled, s.daily_limit
    into v_birthday, v_checkin, v_daily
    from public.member_communication_settings s where s.id = 1;
  if not found or (p_kind = 'birthday' and not v_birthday) or (p_kind = 'checkin' and not v_checkin) then
    return;
  end if;

  perform pg_advisory_xact_lock(hashtext('member_communication:' || p_date::text));
  select count(*) into v_used from public.member_communication_deliveries d
    where d.delivery_date = p_date and d.status <> 'cancelled';
  v_remaining := least(greatest(1, coalesce(p_limit, 50)), v_daily) - v_used;
  if v_remaining <= 0 then return; end if;

  return query
    with picked as (
      select d.id from public.member_communication_deliveries d
      where d.kind = p_kind and d.delivery_date = p_date
        and d.attempts < 5
        and (
          (d.status in ('queued', 'failed'))
          or (d.status = 'sending' and d.claimed_at < now() - interval '15 minutes')
        )
        and public.member_communication_eligible(d.user_id, p_kind, p_date)
      order by d.updated_at
      limit v_remaining
      for update skip locked
    ), updated as (
      update public.member_communication_deliveries d
      set status = 'sending', attempts = d.attempts + 1, claimed_at = now(), last_error = null
      from picked where d.id = picked.id
      returning d.id, d.user_id, d.kind, d.delivery_date
    ), invalid as (
      update public.member_communication_deliveries d
      set status = 'cancelled', last_error = 'consent_changed'
      from updated x where d.id = x.id and not public.member_communication_eligible(x.user_id, p_kind, p_date)
      returning d.id
    ), valid as (
      select x.* from updated x
      where public.member_communication_eligible(x.user_id, p_kind, p_date)
    )
    select x.id as delivery_id, x.user_id as member_id, u.email as recipient_email,
      coalesce(p.display_name, 'member') as recipient_name, x.kind as communication_kind, x.delivery_date as for_date
    from valid x
    join auth.users u on u.id = x.user_id
    join public.profiles p on p.user_id = x.user_id;
  get diagnostics v_count = row_count;
  v_remaining := v_remaining - v_count;
  if v_remaining <= 0 then return; end if;

  return query
    with eligible as (
      select u.id as user_id from auth.users u
      join public.profiles p on p.user_id = u.id and p.deleted_at is null
      where public.member_communication_eligible(u.id, p_kind, p_date)
        and not exists (
          select 1 from public.member_communication_deliveries d
          where d.user_id = u.id and d.kind = p_kind and d.delivery_date = p_date
        )
      order by u.id
      limit v_remaining
    ), inserted as (
      insert into public.member_communication_deliveries (user_id, kind, delivery_date, status, attempts, claimed_at)
      select eligible.user_id, p_kind, p_date, 'sending', 1, now() from eligible
      returning id, user_id, kind, delivery_date
    )
    select x.id as delivery_id, x.user_id as member_id, u.email as recipient_email,
      coalesce(p.display_name, 'member') as recipient_name, x.kind as communication_kind, x.delivery_date as for_date
    from inserted x
    join auth.users u on u.id = x.user_id
    join public.profiles p on p.user_id = x.user_id;
end $$;
revoke all on function public.member_communication_claim(text, date, integer) from public, anon, authenticated;
grant execute on function public.member_communication_claim(text, date, integer) to service_role;

create or replace function public.member_communication_token_ensure(
  p_delivery_id bigint,
  p_kind text,
  p_token_hash text
)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception using errcode = '42501', message = 'communication_token_forbidden';
  end if;
  if p_kind not in ('birthday', 'checkin') or p_token_hash is null or p_token_hash !~ '^[a-f0-9]{64}$' then
    raise exception using errcode = '22023', message = 'invalid_communication_token';
  end if;
  if not exists (
    select 1 from public.member_communication_deliveries d
    where d.id = p_delivery_id and d.kind = p_kind and d.status = 'sending'
  ) then
    raise exception using errcode = '22023', message = 'communication_delivery_not_claimed';
  end if;
  insert into public.member_communication_tokens (delivery_id, user_id, kind, token_hash)
  select d.id, d.user_id, d.kind, p_token_hash
  from public.member_communication_deliveries d where d.id = p_delivery_id
  on conflict (delivery_id, kind) where delivery_id is not null
  do update set token_hash = excluded.token_hash;
end $$;
revoke all on function public.member_communication_token_ensure(bigint, text, text) from public, anon, authenticated;
grant execute on function public.member_communication_token_ensure(bigint, text, text) to service_role;

create or replace function public.member_communication_finish(
  p_id bigint,
  p_result text,
  p_provider_id text default null,
  p_error text default null
)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception using errcode = '42501', message = 'communication_finish_forbidden';
  end if;
  if p_result not in ('sent', 'retry', 'cancelled') then
    raise exception using errcode = '22023', message = 'invalid_communication_result';
  end if;
  update public.member_communication_deliveries d set
    status = case
      when p_result = 'sent' then 'sent'
      when p_result = 'cancelled' then 'cancelled'
      when d.attempts >= 5 then 'failed'
      else 'queued' end,
    provider_id = coalesce(p_provider_id, d.provider_id),
    last_error = case when p_result = 'sent' then null else left(coalesce(p_error, 'send_failed'), 120) end,
    sent_at = case when p_result = 'sent' then now() else d.sent_at end
  where d.id = p_id and d.status = 'sending';
end $$;
revoke all on function public.member_communication_finish(bigint, text, text, text) from public, anon, authenticated;
grant execute on function public.member_communication_finish(bigint, text, text, text) to service_role;

create or replace function public.member_communication_suppress(p_provider_id text, p_event text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid;
  v_kind text;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception using errcode = '42501', message = 'communication_suppress_forbidden';
  end if;
  if p_provider_id is null or p_event not in ('mail_bounced', 'mail_complained') then return false; end if;
  select d.user_id, d.kind into v_uid, v_kind
    from public.member_communication_deliveries d
    where d.provider_id = p_provider_id
    order by d.sent_at desc nulls last, d.id desc limit 1;
  if v_uid is null then return false; end if;
  update public.member_privacy pr set
    birthday_emails = case when v_kind = 'birthday' then false else pr.birthday_emails end,
    checkin_emails = case when v_kind = 'checkin' then false else pr.checkin_emails end,
    checkin_unsubscribed_at = case when v_kind = 'checkin' then now() else pr.checkin_unsubscribed_at end
  where pr.user_id = v_uid;
  insert into public.member_communication_suppressions (user_id, kind, reason)
  values (v_uid, v_kind, p_event)
  on conflict (user_id, kind) do update set reason = excluded.reason, created_at = now();
  return true;
end $$;
revoke all on function public.member_communication_suppress(text, text) from public, anon, authenticated;
grant execute on function public.member_communication_suppress(text, text) to service_role;

create or replace function public.member_communication_clear_deleted_profile()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.deleted_at is not null and old.deleted_at is null then
    update public.member_privacy pr set
      birth_month = null, birth_day = null, birthday_emails = false,
      checkin_emails = false, checkin_unsubscribed_at = now()
    where pr.user_id = new.user_id;
    delete from public.member_communication_deliveries d where d.user_id = new.user_id;
    delete from public.member_communication_tokens t where t.user_id = new.user_id;
    delete from public.member_communication_suppressions s where s.user_id = new.user_id;
  end if;
  return new;
end $$;
revoke all on function public.member_communication_clear_deleted_profile() from public, anon, authenticated;
drop trigger if exists member_communication_clear_deleted_profile on public.profiles;
create trigger member_communication_clear_deleted_profile
  after update of deleted_at on public.profiles
  for each row execute function public.member_communication_clear_deleted_profile();
