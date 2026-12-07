-- Turn 97: pay-per-duration listings, listing photos, admin review gate,
-- Itan Ilu Mi town stories, member support tickets from the app, admin
-- notification rules / devices, and admin settings.
--
-- Times are timestamptz and the database clock (now()) is the only clock:
-- the app shows them in West Africa Time (Africa/Lagos, UTC+1). Amounts are
-- integer kobo. Price changes never touch existing orders: an order keeps a
-- snapshot of the plan it was made with.

------------------------------------------------------------------------------
-- 0. Helpers
------------------------------------------------------------------------------
create or replace function public.staff_is_super_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(public.staff_roles_authorized(), false) or exists (
    select 1 from public.staff_role_assignments a
    join public.staff_roles r on r.id = a.role_id
    join public.staff_profiles p on p.user_id = a.user_id and p.is_active
    where a.user_id = auth.uid() and r.name in ('Owner', 'Super admin')
  );
$$;
revoke all on function public.staff_is_super_admin() from public, anon;
grant execute on function public.staff_is_super_admin() to authenticated;

create or replace function public.server_time()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('now', now(), 'timezone', 'Africa/Lagos',
    'local', to_char(now() at time zone 'Africa/Lagos', 'YYYY-MM-DD"T"HH24:MI:SS'));
$$;
grant execute on function public.server_time() to anon, authenticated;

------------------------------------------------------------------------------
-- 1. Admin settings (WhatsApp number, bank details, ...)
------------------------------------------------------------------------------
create table if not exists public.app_settings (
  key text primary key check (key ~ '^[a-z0-9_.]{2,60}$'),
  value jsonb not null default 'null'::jsonb,
  is_public boolean not null default false,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null
);
alter table public.app_settings enable row level security;
drop policy if exists app_settings_read on public.app_settings;
create policy app_settings_read on public.app_settings for select to anon, authenticated
  using (is_public or public.has_capability('admin.access'));
grant select on public.app_settings to anon, authenticated;
insert into public.app_settings (key, value, is_public) values
  ('listing.admin_whatsapp', '""'::jsonb, true),
  ('listing.bank', '{}'::jsonb, true),
  ('listing.payment_note', '""'::jsonb, true)
on conflict (key) do nothing;

create or replace function public.staff_setting_set(p_key text, p_value jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.staff_full_admin() then raise exception using errcode = '42501', message = 'not_allowed'; end if;
  if p_key not in ('listing.admin_whatsapp', 'listing.bank', 'listing.payment_note') then
    raise exception using errcode = '22023', message = 'unknown_setting'; end if;
  if p_key = 'listing.admin_whatsapp' and not (jsonb_typeof(p_value) = 'string'
     and (p_value #>> '{}' = '' or p_value #>> '{}' ~ '^\+?[0-9]{8,15}$')) then
    raise exception using errcode = '22023', message = 'invalid_whatsapp'; end if;
  if p_key = 'listing.bank' and jsonb_typeof(p_value) <> 'object' then
    raise exception using errcode = '22023', message = 'invalid_bank'; end if;
  if length(p_value::text) > 2000 then raise exception using errcode = '22023', message = 'setting_too_long'; end if;
  insert into public.app_settings (key, value, is_public, updated_at, updated_by)
    values (p_key, p_value, true, now(), auth.uid())
    on conflict (key) do update set value = excluded.value, updated_at = now(), updated_by = auth.uid();
  perform public.audit_event('staff', 'settings.update', 'setting', null, 'success', jsonb_build_object('key', p_key));
end $$;
revoke all on function public.staff_setting_set(text, jsonb) from public, anon;
grant execute on function public.staff_setting_set(text, jsonb) to authenticated;

------------------------------------------------------------------------------
-- 2. Listing photos, map pin, review kind
------------------------------------------------------------------------------
alter table public.businesses add column if not exists latitude double precision;
alter table public.businesses add column if not exists longitude double precision;
alter table public.businesses add column if not exists review_kind text;
alter table public.businesses drop constraint if exists businesses_point_range;
alter table public.businesses add constraint businesses_point_range check (
  (latitude is null and longitude is null) or (latitude between -90 and 90 and longitude between -180 and 180));
alter table public.businesses drop constraint if exists businesses_review_kind;
alter table public.businesses add constraint businesses_review_kind check (review_kind is null or review_kind in ('changes', 'rejected'));

alter table public.business_photos alter column media_asset_id drop not null;
alter table public.business_photos add column if not exists image_key text;
alter table public.business_photos add column if not exists status text not null default 'approved';
alter table public.business_photos add column if not exists is_cover boolean not null default false;
alter table public.business_photos add column if not exists reviewed_by uuid references auth.users(id) on delete set null;
alter table public.business_photos add column if not exists reviewed_at timestamptz;
alter table public.business_photos drop constraint if exists business_photos_status;
alter table public.business_photos add constraint business_photos_status check (status in ('pending', 'approved', 'rejected'));
alter table public.business_photos drop constraint if exists business_photos_source;
alter table public.business_photos add constraint business_photos_source check (media_asset_id is not null or image_key is not null);
alter table public.business_photos drop constraint if exists business_photos_image_key_fmt;
alter table public.business_photos add constraint business_photos_image_key_fmt check (
  image_key is null or (image_key ~ '^media/[a-z0-9][a-z0-9/._-]{2,}$' and char_length(image_key) <= 300));
create unique index if not exists business_photos_one_cover on public.business_photos (business_id) where is_cover;
create index if not exists business_photos_business on public.business_photos (business_id, sort_order);

drop policy if exists business_photos_read on public.business_photos;
create policy business_photos_read on public.business_photos for select to anon, authenticated using (
  (status = 'approved' and exists (select 1 from public.businesses b where b.id = business_photos.business_id and b.status = 'published' and b.deleted_at is null))
  or public.owns_business(business_id) or public.has_capability('business.review'));
grant select on public.business_photos to anon, authenticated;

create table if not exists public.business_photo_reports (
  id uuid primary key default gen_random_uuid(),
  photo_id uuid not null references public.business_photos(id) on delete cascade,
  reporter_id uuid not null references auth.users(id) on delete cascade,
  reason text not null check (reason in ('wrong_business', 'offensive', 'copyright', 'misleading', 'other')),
  details text check (details is null or char_length(details) <= 500),
  status text not null default 'open' check (status in ('open', 'dismissed', 'actioned')),
  created_at timestamptz not null default now(),
  unique (photo_id, reporter_id)
);
alter table public.business_photo_reports enable row level security;
drop policy if exists business_photo_reports_staff on public.business_photo_reports;
create policy business_photo_reports_staff on public.business_photo_reports for select to authenticated
  using (public.has_capability('business.review') or public.has_capability('moderation.review'));
grant select on public.business_photo_reports to authenticated;

------------------------------------------------------------------------------
-- 3. Plans, add-ons, promo codes, orders, payments, events
------------------------------------------------------------------------------
create table if not exists public.listing_plans (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 2 and 80),
  description text check (description is null or char_length(description) <= 300),
  duration_hours integer not null check (duration_hours between 24 and 8784),
  price_kobo bigint not null check (price_kobo >= 0 and price_kobo <= 100000000000),
  badge text check (badge is null or badge in ('featured', 'popular')),
  category_id uuid references public.business_categories(id) on delete cascade,
  town text check (town is null or char_length(btrim(town)) between 1 and 120),
  is_active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.listing_addons (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 2 and 80),
  description text check (description is null or char_length(description) <= 300),
  price_kobo bigint not null check (price_kobo >= 0 and price_kobo <= 100000000000),
  is_active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);
create table if not exists public.listing_promo_codes (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[A-Z0-9_-]{3,24}$'),
  percent_off integer check (percent_off is null or percent_off between 1 and 100),
  amount_off_kobo bigint check (amount_off_kobo is null or amount_off_kobo > 0),
  max_uses integer check (max_uses is null or max_uses > 0),
  used_count integer not null default 0,
  starts_at timestamptz,
  ends_at timestamptz,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  check (percent_off is not null or amount_off_kobo is not null)
);
create table if not exists public.listing_orders (
  id uuid primary key default gen_random_uuid(),
  reference text not null unique check (reference ~ '^EL-[A-Z0-9]{6}$'),
  business_id uuid not null references public.businesses(id) on delete cascade,
  owner_user_id uuid references auth.users(id) on delete set null,
  kind text not null default 'new' check (kind in ('new', 'renewal')),
  plan_id uuid references public.listing_plans(id) on delete set null,
  plan_snapshot jsonb not null default '{}'::jsonb,
  addons jsonb not null default '[]'::jsonb,
  duration_hours integer check (duration_hours is null or duration_hours between 1 and 17568),
  custom_request text check (custom_request is null or char_length(custom_request) <= 1000),
  list_price_kobo bigint not null default 0 check (list_price_kobo >= 0),
  discount_kobo bigint not null default 0 check (discount_kobo >= 0),
  promo_code text,
  agreed_price_kobo bigint check (agreed_price_kobo is null or agreed_price_kobo >= 0),
  amount_paid_kobo bigint not null default 0 check (amount_paid_kobo >= 0),
  status text not null default 'submitted' check (status in (
    'submitted', 'in_discussion', 'awaiting_payment', 'paid', 'scheduled', 'live', 'expiring_soon',
    'expired', 'paused', 'changes_requested', 'rejected', 'cancelled')),
  start_mode text not null default 'on_approval' check (start_mode in ('on_approval', 'scheduled')),
  requested_start_at timestamptz,
  starts_at timestamptz,
  ends_at timestamptz,
  paused_at timestamptz,
  paused_remaining_seconds bigint,
  owner_viewed_at timestamptz,
  owner_viewed_by uuid references auth.users(id) on delete set null,
  admin_notes text check (admin_notes is null or char_length(admin_notes) <= 4000),
  reminders_sent text[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists listing_orders_business on public.listing_orders (business_id, created_at desc);
create index if not exists listing_orders_status on public.listing_orders (status, ends_at);
create index if not exists listing_orders_owner on public.listing_orders (owner_user_id, created_at desc);

create table if not exists public.listing_order_payments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.listing_orders(id) on delete cascade,
  amount_kobo bigint not null check (amount_kobo > 0),
  method text not null check (method in ('bank_transfer', 'cash', 'pos', 'paystack', 'flutterwave', 'other')),
  reference text check (reference is null or char_length(reference) <= 120),
  proof_key text check (proof_key is null or (proof_key ~ '^(https://[^[:space:]]{3,}|media/[a-z0-9][a-z0-9/._-]{2,})$' and char_length(proof_key) <= 600)),
  note text check (note is null or char_length(note) <= 500),
  receipt_no text not null unique,
  recorded_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create table if not exists public.listing_order_events (
  id bigserial primary key,
  order_id uuid not null references public.listing_orders(id) on delete cascade,
  actor_id uuid references auth.users(id) on delete set null,
  kind text not null check (char_length(kind) between 2 and 40),
  from_status text,
  to_status text,
  note text check (note is null or char_length(note) <= 2000),
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists listing_order_events_order on public.listing_order_events (order_id, created_at desc);

alter table public.listing_plans enable row level security;
alter table public.listing_addons enable row level security;
alter table public.listing_promo_codes enable row level security;
alter table public.listing_orders enable row level security;
alter table public.listing_order_payments enable row level security;
alter table public.listing_order_events enable row level security;

drop policy if exists listing_plans_read on public.listing_plans;
create policy listing_plans_read on public.listing_plans for select to anon, authenticated
  using (is_active or public.has_capability('order.manage') or public.has_capability('business.review'));
drop policy if exists listing_addons_read on public.listing_addons;
create policy listing_addons_read on public.listing_addons for select to anon, authenticated
  using (is_active or public.has_capability('order.manage') or public.has_capability('business.review'));
drop policy if exists listing_promo_staff on public.listing_promo_codes;
create policy listing_promo_staff on public.listing_promo_codes for select to authenticated
  using (public.has_capability('order.manage'));
drop policy if exists listing_orders_read on public.listing_orders;
create policy listing_orders_read on public.listing_orders for select to authenticated
  using (owner_user_id = auth.uid() or public.has_capability('business.review') or public.has_capability('order.manage'));
drop policy if exists listing_payments_read on public.listing_order_payments;
create policy listing_payments_read on public.listing_order_payments for select to authenticated using (
  public.has_capability('business.review') or public.has_capability('order.manage')
  or exists (select 1 from public.listing_orders o where o.id = order_id and o.owner_user_id = auth.uid()));
drop policy if exists listing_events_read on public.listing_order_events;
create policy listing_events_read on public.listing_order_events for select to authenticated
  using (public.has_capability('business.review') or public.has_capability('order.manage'));
grant select on public.listing_plans, public.listing_addons to anon, authenticated;
grant select on public.listing_promo_codes, public.listing_orders, public.listing_order_payments, public.listing_order_events to authenticated;

-- Starter plans so the picker is never empty; staff edit or replace them in the Plan Manager.
insert into public.listing_plans (name, description, duration_hours, price_kobo, badge, sort_order)
select * from (values
  ('1 day', 'Try it out for 24 hours', 24, 0::bigint, null::text, 10),
  ('1 week', 'Seven days in the directory', 168, 0, null, 20),
  ('1 month', 'Most businesses choose this', 720, 0, 'popular', 30),
  ('3 months', 'A full season', 2160, 0, null, 40),
  ('6 months', 'Half a year', 4380, 0, null, 50),
  ('12 months', 'A whole year, featured', 8760, 0, 'featured', 60)
) as v(name, description, duration_hours, price_kobo, badge, sort_order)
where not exists (select 1 from public.listing_plans);

create or replace function public.listing_due_kobo(o public.listing_orders)
returns bigint language sql immutable set search_path = '' as $$
  select coalesce(o.agreed_price_kobo, greatest(o.list_price_kobo - o.discount_kobo, 0));
$$;

create or replace function public.listing_new_code(p_prefix text)
returns text language plpgsql volatile set search_path = '' as $$
declare v text := ''; a text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
begin
  for i in 1..6 loop v := v || substr(a, 1 + floor(random() * 32)::int, 1); end loop;
  return p_prefix || v;
end $$;

-- Price for a plan + add-ons + promo, as the server sees it right now.
create or replace function public.listing_quote(p_plan_id uuid, p_promo text default null, p_addons uuid[] default '{}')
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_plan public.listing_plans;
  v_addons bigint := 0;
  v_list bigint;
  v_discount bigint := 0;
  v_promo public.listing_promo_codes;
  v_code text := upper(btrim(coalesce(p_promo, '')));
  v_msg text := null;
begin
  select * into v_plan from public.listing_plans where id = p_plan_id and is_active;
  if not found then return jsonb_build_object('ok', false, 'message', 'plan_unavailable'); end if;
  select coalesce(sum(price_kobo), 0) into v_addons from public.listing_addons where id = any(coalesce(p_addons, '{}')) and is_active;
  v_list := v_plan.price_kobo + v_addons;
  if v_code <> '' then
    select * into v_promo from public.listing_promo_codes where code = v_code and is_active
      and (starts_at is null or starts_at <= now()) and (ends_at is null or ends_at > now())
      and (max_uses is null or used_count < max_uses);
    if found then
      v_discount := least(v_list, coalesce(v_promo.amount_off_kobo, 0) + (v_list * coalesce(v_promo.percent_off, 0)) / 100);
      v_msg := 'promo_applied';
    else
      v_msg := 'promo_invalid';
    end if;
  end if;
  return jsonb_build_object('ok', true, 'plan', jsonb_build_object('id', v_plan.id, 'name', v_plan.name, 'duration_hours', v_plan.duration_hours, 'price_kobo', v_plan.price_kobo),
    'addons_kobo', v_addons, 'list_kobo', v_list, 'discount_kobo', v_discount, 'total_kobo', v_list - v_discount,
    'promo', case when v_msg = 'promo_applied' then v_code end, 'message', v_msg);
end $$;
grant execute on function public.listing_quote(uuid, text, uuid[]) to anon, authenticated;

create or replace function public.listing_log(p_order uuid, p_kind text, p_from text, p_to text, p_note text, p_meta jsonb default '{}'::jsonb)
returns void language sql security definer set search_path = '' as $$
  insert into public.listing_order_events (order_id, actor_id, kind, from_status, to_status, note, metadata)
  values (p_order, auth.uid(), p_kind, p_from, p_to, left(p_note, 2000), coalesce(p_meta, '{}'::jsonb));
$$;
revoke all on function public.listing_log(uuid, text, text, text, text, jsonb) from public, anon, authenticated;

-- Called by the server right after a listing is saved (service role only).
create or replace function public.listing_order_create(
  p_business_id uuid, p_plan_id uuid, p_addons uuid[], p_promo text, p_custom text,
  p_start_mode text, p_start_at timestamptz, p_kind text default 'new')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_owner uuid;
  v_quote jsonb := null;
  v_ref text;
  v_id uuid;
  v_addons jsonb := '[]'::jsonb;
  v_custom text := nullif(btrim(coalesce(p_custom, '')), '');
begin
  select owner_user_id into v_owner from public.businesses where id = p_business_id and deleted_at is null;
  if not found then raise exception using errcode = 'P0002', message = 'business_not_found'; end if;
  if p_plan_id is null and v_custom is null then v_custom := 'Custom plan: please discuss with me.'; end if;
  if p_plan_id is not null then
    v_quote := public.listing_quote(p_plan_id, p_promo, p_addons);
    if not (v_quote->>'ok')::boolean then raise exception using errcode = '22023', message = 'plan_unavailable'; end if;
    select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'price_kobo', price_kobo)), '[]'::jsonb) into v_addons
      from public.listing_addons where id = any(coalesce(p_addons, '{}')) and is_active;
  end if;
  if p_start_mode = 'scheduled' and (p_start_at is null or p_start_at < now() - interval '5 minutes' or p_start_at > now() + interval '400 days') then
    raise exception using errcode = '22023', message = 'invalid_start';
  end if;
  for attempt in 1..6 loop
    v_ref := public.listing_new_code('EL-');
    exit when not exists (select 1 from public.listing_orders where reference = v_ref);
  end loop;
  insert into public.listing_orders (reference, business_id, owner_user_id, kind, plan_id, plan_snapshot, addons, duration_hours, custom_request,
    list_price_kobo, discount_kobo, promo_code, start_mode, requested_start_at, status)
  values (v_ref, p_business_id, v_owner, case when p_kind = 'renewal' then 'renewal' else 'new' end, p_plan_id,
    coalesce(v_quote->'plan', '{}'::jsonb), v_addons, (v_quote->'plan'->>'duration_hours')::int, left(v_custom, 1000),
    coalesce((v_quote->>'list_kobo')::bigint, 0), coalesce((v_quote->>'discount_kobo')::bigint, 0), v_quote->>'promo',
    case when p_start_mode = 'scheduled' then 'scheduled' else 'on_approval' end,
    case when p_start_mode = 'scheduled' then p_start_at end,
    case when v_custom is not null and p_plan_id is null then 'in_discussion' else 'submitted' end)
  returning id into v_id;
  if v_quote->>'promo' is not null then
    update public.listing_promo_codes set used_count = used_count + 1 where code = v_quote->>'promo';
  end if;
  perform public.listing_log(v_id, 'created', null, 'submitted', v_custom, jsonb_build_object('plan', v_quote->'plan', 'promo', v_quote->>'promo'));
  begin
    perform public.staff_notify('listing.submitted', 'New listing to review',
      (select name from public.businesses where id = p_business_id) || ' · ' || v_ref,
      '/admin/business?id=' || p_business_id, v_ref, 'business', p_business_id);
  exception when others then null;
  end;
  return jsonb_build_object('id', v_id, 'reference', v_ref, 'total_kobo', coalesce((v_quote->>'total_kobo')::bigint, 0),
    'status', case when v_custom is not null and p_plan_id is null then 'in_discussion' else 'submitted' end);
end $$;
revoke all on function public.listing_order_create(uuid, uuid, uuid[], text, text, text, timestamptz, text) from public, anon, authenticated;
grant execute on function public.listing_order_create(uuid, uuid, uuid[], text, text, text, timestamptz, text) to service_role;

-- Owner asks to renew (adds time on top of the current period once paid and activated).
create or replace function public.member_listing_renew(p_business_id uuid, p_plan_id uuid, p_promo text, p_custom text)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception using errcode = '42501', message = 'not_authenticated'; end if;
  if not public.owns_business(p_business_id) then raise exception using errcode = '42501', message = 'not_business_owner'; end if;
  if exists (select 1 from public.listing_orders where business_id = p_business_id and kind = 'renewal'
             and status in ('submitted', 'in_discussion', 'awaiting_payment', 'paid')) then
    raise exception using errcode = '23505', message = 'renewal_pending';
  end if;
  return public.listing_order_create(p_business_id, p_plan_id, '{}', p_promo, p_custom, 'on_approval', null, 'renewal');
end $$;
revoke all on function public.member_listing_renew(uuid, uuid, text, text) from public, anon;
grant execute on function public.member_listing_renew(uuid, uuid, text, text) to authenticated;

------------------------------------------------------------------------------
-- 4. Staff: order changes, payments, pause/extend, review gate
------------------------------------------------------------------------------
create or replace function public.staff_can_listings()
returns boolean language sql stable security definer set search_path = '' as $$
  select public.has_capability('business.review') or public.has_capability('order.manage');
$$;
revoke all on function public.staff_can_listings() from public, anon;
grant execute on function public.staff_can_listings() to authenticated;

-- Edit an order (status, pricing panel, notes, duration, start). Every change is audited.
create or replace function public.staff_listing_order_update(p_order_id uuid, p_patch jsonb, p_reason text default null)
returns public.listing_orders language plpgsql security definer set search_path = '' as $$
declare
  o public.listing_orders;
  v_new text;
begin
  if not public.staff_can_listings() then raise exception using errcode = '42501', message = 'not_allowed'; end if;
  select * into o from public.listing_orders where id = p_order_id for update;
  if not found then raise exception using errcode = 'P0002', message = 'order_not_found'; end if;
  v_new := coalesce(p_patch->>'status', o.status);
  if v_new not in ('submitted', 'in_discussion', 'awaiting_payment', 'paid', 'cancelled') and v_new <> o.status then
    raise exception using errcode = '22023', message = 'use_review_or_adjust';
  end if;
  update public.listing_orders set
    status = v_new,
    agreed_price_kobo = case when p_patch ? 'agreed_price_kobo' then nullif(p_patch->>'agreed_price_kobo', '')::bigint else agreed_price_kobo end,
    discount_kobo = case when p_patch ? 'discount_kobo' then greatest(0, coalesce(nullif(p_patch->>'discount_kobo', '')::bigint, 0)) else discount_kobo end,
    admin_notes = case when p_patch ? 'admin_notes' then left(nullif(btrim(p_patch->>'admin_notes'), ''), 4000) else admin_notes end,
    duration_hours = case when p_patch ? 'duration_hours' then (p_patch->>'duration_hours')::int else duration_hours end,
    start_mode = case when p_patch ? 'requested_start_at' then case when nullif(p_patch->>'requested_start_at', '') is null then 'on_approval' else 'scheduled' end else start_mode end,
    requested_start_at = case when p_patch ? 'requested_start_at' then nullif(p_patch->>'requested_start_at', '')::timestamptz else requested_start_at end,
    updated_at = now()
  where id = p_order_id returning * into o;
  if (o.agreed_price_kobo is not null or o.discount_kobo > 0) and o.amount_paid_kobo >= public.listing_due_kobo(o) and o.status in ('awaiting_payment') then
    update public.listing_orders set status = 'paid' where id = p_order_id returning * into o;
  end if;
  perform public.listing_log(p_order_id, 'update', null, o.status, p_reason, p_patch);
  perform public.audit_event('staff', 'listing.order_update', 'listing_order', p_order_id, 'success', jsonb_build_object('patch', p_patch, 'reason', p_reason));
  return o;
end $$;
revoke all on function public.staff_listing_order_update(uuid, jsonb, text) from public, anon;
grant execute on function public.staff_listing_order_update(uuid, jsonb, text) to authenticated;

-- Record a manual payment (bank transfer, cash, POS…) or a verified gateway payment. Part payments add up.
create or replace function public.staff_listing_payment_record(p_order_id uuid, p_amount_kobo bigint, p_method text, p_reference text, p_proof_key text, p_note text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  o public.listing_orders;
  v_receipt text;
  v_id uuid;
begin
  if not public.has_capability('order.manage') and not public.has_capability('business.review') then
    raise exception using errcode = '42501', message = 'not_allowed'; end if;
  if p_amount_kobo is null or p_amount_kobo <= 0 then raise exception using errcode = '22023', message = 'invalid_amount'; end if;
  select * into o from public.listing_orders where id = p_order_id for update;
  if not found then raise exception using errcode = 'P0002', message = 'order_not_found'; end if;
  for attempt in 1..6 loop
    v_receipt := public.listing_new_code('RC-');
    exit when not exists (select 1 from public.listing_order_payments where receipt_no = v_receipt);
  end loop;
  insert into public.listing_order_payments (order_id, amount_kobo, method, reference, proof_key, note, receipt_no, recorded_by)
    values (p_order_id, p_amount_kobo, p_method, nullif(btrim(coalesce(p_reference, '')), ''), nullif(btrim(coalesce(p_proof_key, '')), ''),
            nullif(btrim(coalesce(p_note, '')), ''), v_receipt, auth.uid())
    returning id into v_id;
  update public.listing_orders set amount_paid_kobo = amount_paid_kobo + p_amount_kobo, updated_at = now(),
    status = case when amount_paid_kobo + p_amount_kobo >= public.listing_due_kobo(o) and status in ('submitted', 'in_discussion', 'awaiting_payment') then 'paid'
                  when status in ('submitted', 'in_discussion') then 'awaiting_payment' else status end
    where id = p_order_id returning * into o;
  perform public.listing_log(p_order_id, 'payment', null, o.status, p_note, jsonb_build_object('amount_kobo', p_amount_kobo, 'method', p_method, 'receipt', v_receipt));
  perform public.audit_event('staff', 'listing.payment_record', 'listing_order', p_order_id, 'success', jsonb_build_object('amount_kobo', p_amount_kobo, 'method', p_method, 'receipt', v_receipt));
  return jsonb_build_object('payment_id', v_id, 'receipt_no', v_receipt, 'paid_kobo', o.amount_paid_kobo, 'due_kobo', public.listing_due_kobo(o), 'status', o.status);
end $$;
revoke all on function public.staff_listing_payment_record(uuid, bigint, text, text, text, text) from public, anon;
grant execute on function public.staff_listing_payment_record(uuid, bigint, text, text, text, text) to authenticated;

-- Puts an order on the clock (now, or at its chosen start) and publishes the listing when it starts.
create or replace function public.listing_start_clock(p_order_id uuid)
returns public.listing_orders language plpgsql security definer set search_path = '' as $$
declare
  o public.listing_orders;
  v_live public.listing_orders;
  v_start timestamptz;
  v_hours int;
begin
  select * into o from public.listing_orders where id = p_order_id for update;
  v_hours := coalesce(o.duration_hours, 720);
  if o.kind = 'renewal' then
    -- Renewals add time on top of the current period.
    select * into v_live from public.listing_orders where business_id = o.business_id and id <> o.id
      and status in ('live', 'expiring_soon', 'paused') order by ends_at desc nulls last limit 1 for update;
    if found then
      v_start := greatest(now(), coalesce(v_live.ends_at, now()));
      update public.listing_orders set ends_at = v_start + make_interval(hours => v_hours), status = 'live', reminders_sent = '{}', updated_at = now()
        where id = v_live.id;
      update public.listing_orders set starts_at = v_start, ends_at = v_start + make_interval(hours => v_hours), status = 'live', updated_at = now()
        where id = o.id returning * into o;
      return o;
    end if;
  end if;
  v_start := case when o.start_mode = 'scheduled' and o.requested_start_at > now() then o.requested_start_at else now() end;
  update public.listing_orders set starts_at = v_start, ends_at = v_start + make_interval(hours => v_hours),
    status = case when v_start > now() then 'scheduled' else 'live' end, reminders_sent = '{}', updated_at = now()
    where id = o.id returning * into o;
  if o.status = 'live' then
    update public.businesses set status = 'published', published_at = coalesce(published_at, now()), review_kind = null, updated_at = now()
      where id = o.business_id and deleted_at is null;
  end if;
  return o;
end $$;
revoke all on function public.listing_start_clock(uuid) from public, anon, authenticated;

-- Pause / resume / extend / shorten a running listing.
create or replace function public.staff_listing_order_adjust(p_order_id uuid, p_action text, p_hours integer, p_reason text)
returns public.listing_orders language plpgsql security definer set search_path = '' as $$
declare
  o public.listing_orders;
  v_from text;
begin
  if not public.staff_can_listings() then raise exception using errcode = '42501', message = 'not_allowed'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then raise exception using errcode = '22023', message = 'reason_required'; end if;
  select * into o from public.listing_orders where id = p_order_id for update;
  if not found then raise exception using errcode = 'P0002', message = 'order_not_found'; end if;
  v_from := o.status;
  if p_action = 'pause' and o.status in ('live', 'expiring_soon') then
    update public.listing_orders set status = 'paused', paused_at = now(),
      paused_remaining_seconds = greatest(0, extract(epoch from (ends_at - now()))::bigint), updated_at = now()
      where id = o.id returning * into o;
    update public.businesses set status = 'delisted', updated_at = now() where id = o.business_id and status = 'published';
  elsif p_action = 'resume' and o.status = 'paused' then
    update public.listing_orders set status = 'live', ends_at = now() + make_interval(secs => coalesce(paused_remaining_seconds, 0)),
      paused_at = null, paused_remaining_seconds = null, reminders_sent = '{}', updated_at = now()
      where id = o.id returning * into o;
    update public.businesses set status = 'published', published_at = coalesce(published_at, now()), updated_at = now() where id = o.business_id and deleted_at is null;
  elsif p_action in ('extend', 'shorten') and p_hours between 1 and 8784 and o.ends_at is not null then
    update public.listing_orders set
      ends_at = case when p_action = 'extend' then ends_at + make_interval(hours => p_hours) else greatest(now(), ends_at - make_interval(hours => p_hours)) end,
      paused_remaining_seconds = case when status = 'paused' then greatest(0, coalesce(paused_remaining_seconds, 0) + (case when p_action = 'extend' then 1 else -1 end) * p_hours * 3600) end,
      status = case when status in ('expiring_soon', 'expired') and p_action = 'extend' then 'live' else status end,
      reminders_sent = case when p_action = 'extend' then '{}' else reminders_sent end, updated_at = now()
      where id = o.id returning * into o;
    if o.status = 'live' and v_from = 'expired' then
      update public.businesses set status = 'published', updated_at = now() where id = o.business_id and deleted_at is null;
    end if;
  else
    raise exception using errcode = '22023', message = 'invalid_adjustment';
  end if;
  perform public.listing_log(o.id, p_action, v_from, o.status, p_reason, jsonb_build_object('hours', p_hours));
  perform public.audit_event('staff', 'listing.' || p_action, 'listing_order', o.id, 'success', jsonb_build_object('hours', p_hours, 'reason', p_reason));
  return o;
end $$;
revoke all on function public.staff_listing_order_adjust(uuid, text, integer, text) from public, anon;
grant execute on function public.staff_listing_order_adjust(uuid, text, integer, text) to authenticated;

-- The reviewer opened the owner's details (one of the two approval gates).
create or replace function public.staff_listing_owner_viewed(p_business_id uuid)
returns timestamptz language plpgsql security definer set search_path = '' as $$
declare v_at timestamptz := now(); v_order uuid;
begin
  if not public.has_capability('business.review') then raise exception using errcode = '42501', message = 'not_allowed'; end if;
  select id into v_order from public.listing_orders where business_id = p_business_id and status not in ('cancelled', 'expired')
    order by created_at desc limit 1;
  if v_order is null then
    v_order := (public.listing_order_create(p_business_id, null, '{}', null, 'Listing submitted before plans; agree a plan with the owner.', 'on_approval', null) ->> 'id')::uuid;
  end if;
  update public.listing_orders set owner_viewed_at = coalesce(owner_viewed_at, v_at), owner_viewed_by = coalesce(owner_viewed_by, auth.uid())
    where id = v_order returning owner_viewed_at into v_at;
  perform public.audit_event('staff', 'listing.owner_viewed', 'business', p_business_id, 'success', jsonb_build_object('order', v_order));
  return v_at;
end $$;
revoke all on function public.staff_listing_owner_viewed(uuid) from public, anon;
grant execute on function public.staff_listing_owner_viewed(uuid) to authenticated;

-- Approve / request changes / reject. Approval needs owner details viewed AND payment Paid,
-- unless a super admin overrides with a reason (saved in the audit log).
create or replace function public.staff_listing_review(p_business_id uuid, p_decision text, p_note text, p_override_reason text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  o public.listing_orders;
  v_note text := btrim(coalesce(p_note, ''));
  v_override text := nullif(btrim(coalesce(p_override_reason, '')), '');
  v_paid boolean;
begin
  if not public.has_capability('business.review') then raise exception using errcode = '42501', message = 'not_allowed'; end if;
  select * into o from public.listing_orders where business_id = p_business_id and status not in ('cancelled', 'expired', 'rejected')
    order by created_at desc limit 1 for update;
  if p_decision = 'approve' then
    v_paid := o.id is not null and (o.status in ('paid', 'scheduled', 'live') or (o.agreed_price_kobo is not null and o.amount_paid_kobo >= public.listing_due_kobo(o)));
    if o.id is null or o.owner_viewed_at is null or not v_paid then
      if v_override is null or char_length(v_override) < 5 then
        raise exception using errcode = '42501', message = case when o.id is null or o.owner_viewed_at is null then 'owner_not_viewed' else 'payment_not_paid' end;
      end if;
      if not public.staff_is_super_admin() then raise exception using errcode = '42501', message = 'override_needs_super_admin'; end if;
      perform public.audit_event('staff', 'listing.approve_override', 'business', p_business_id, 'success',
        jsonb_build_object('reason', v_override, 'owner_viewed', o.owner_viewed_at is not null, 'paid', coalesce(v_paid, false)));
    end if;
    perform public.business_review_decide(p_business_id, 'published', coalesce(nullif(v_note, ''), 'Approved after review'), null, true);
    update public.business_photos set status = 'approved', reviewed_by = auth.uid(), reviewed_at = now() where business_id = p_business_id and status = 'pending';
    if o.id is not null then
      o := public.listing_start_clock(o.id);
      if o.status = 'scheduled' then
        update public.businesses set status = 'reviewing', updated_at = now() where id = p_business_id;
      end if;
      perform public.listing_log(o.id, 'approved', null, o.status, coalesce(v_override, v_note), jsonb_build_object('override', v_override is not null));
    end if;
  elsif p_decision in ('changes', 'reject') then
    if char_length(v_note) < 5 then raise exception using errcode = '22023', message = 'reason_required'; end if;
    perform public.business_review_decide(p_business_id, 'rejected', v_note, null, false);
    update public.businesses set review_kind = case when p_decision = 'changes' then 'changes' else 'rejected' end where id = p_business_id;
    if o.id is not null then
      update public.listing_orders set status = case when p_decision = 'changes' then 'changes_requested' else 'rejected' end, updated_at = now()
        where id = o.id returning * into o;
      perform public.listing_log(o.id, p_decision, null, o.status, v_note);
    end if;
  else
    raise exception using errcode = '22023', message = 'invalid_decision';
  end if;
  return jsonb_build_object('order_status', o.status, 'starts_at', o.starts_at, 'ends_at', o.ends_at);
end $$;
revoke all on function public.staff_listing_review(uuid, text, text, text) from public, anon;
grant execute on function public.staff_listing_review(uuid, text, text, text) to authenticated;

-- Activate a paid renewal (or a paid order on an already-published listing).
create or replace function public.staff_listing_activate(p_order_id uuid, p_override_reason text default null)
returns public.listing_orders language plpgsql security definer set search_path = '' as $$
declare o public.listing_orders;
begin
  if not public.staff_can_listings() then raise exception using errcode = '42501', message = 'not_allowed'; end if;
  select * into o from public.listing_orders where id = p_order_id for update;
  if not found or o.status not in ('submitted', 'in_discussion', 'awaiting_payment', 'paid') then
    raise exception using errcode = '22023', message = 'order_not_activatable'; end if;
  if o.status <> 'paid' and o.amount_paid_kobo < public.listing_due_kobo(o) then
    if char_length(btrim(coalesce(p_override_reason, ''))) < 5 or not public.staff_is_super_admin() then
      raise exception using errcode = '42501', message = 'payment_not_paid'; end if;
    perform public.audit_event('staff', 'listing.activate_override', 'listing_order', o.id, 'success', jsonb_build_object('reason', p_override_reason));
  end if;
  o := public.listing_start_clock(o.id);
  perform public.listing_log(o.id, 'activated', null, o.status, p_override_reason);
  return o;
end $$;
revoke all on function public.staff_listing_activate(uuid, text) from public, anon;
grant execute on function public.staff_listing_activate(uuid, text) to authenticated;

-- Approve / reject / delete a single photo, or make it the cover.
create or replace function public.staff_business_photo_set(p_photo_id uuid, p_action text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_business uuid;
begin
  if not public.has_capability('business.review') then raise exception using errcode = '42501', message = 'not_allowed'; end if;
  select business_id into v_business from public.business_photos where id = p_photo_id for update;
  if not found then raise exception using errcode = 'P0002', message = 'photo_not_found'; end if;
  if p_action = 'approve' then
    update public.business_photos set status = 'approved', reviewed_by = auth.uid(), reviewed_at = now() where id = p_photo_id;
  elsif p_action = 'reject' then
    update public.business_photos set status = 'rejected', is_cover = false, reviewed_by = auth.uid(), reviewed_at = now() where id = p_photo_id;
  elsif p_action = 'delete' then
    delete from public.business_photos where id = p_photo_id;
  elsif p_action = 'cover' then
    update public.business_photos set is_cover = false where business_id = v_business and is_cover;
    update public.business_photos set is_cover = true, status = 'approved' where id = p_photo_id;
  else
    raise exception using errcode = '22023', message = 'invalid_action';
  end if;
  perform public.audit_event('staff', 'business.photo_' || p_action, 'business', v_business, 'success', jsonb_build_object('photo', p_photo_id));
end $$;
revoke all on function public.staff_business_photo_set(uuid, text) from public, anon;
grant execute on function public.staff_business_photo_set(uuid, text) to authenticated;

-- Members report a photo.
create or replace function public.member_photo_report(p_photo_id uuid, p_reason text, p_details text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_business uuid;
begin
  if auth.uid() is null then raise exception using errcode = '42501', message = 'not_authenticated'; end if;
  select business_id into v_business from public.business_photos where id = p_photo_id and status = 'approved';
  if not found then raise exception using errcode = 'P0002', message = 'photo_not_found'; end if;
  insert into public.business_photo_reports (photo_id, reporter_id, reason, details)
    values (p_photo_id, auth.uid(), p_reason, nullif(left(btrim(coalesce(p_details, '')), 500), ''))
    on conflict (photo_id, reporter_id) do nothing;
  begin
    perform public.staff_notify('report.photo', 'A listing photo was reported', p_reason, '/admin/business?id=' || v_business, null, 'business', v_business);
  exception when others then null;
  end;
end $$;
revoke all on function public.member_photo_report(uuid, text, text) from public, anon;
grant execute on function public.member_photo_report(uuid, text, text) to authenticated;

------------------------------------------------------------------------------
-- 5. Review bundle: owner first, then the listing, photos, order, duplicates, history
------------------------------------------------------------------------------
create or replace function public.staff_business_review_bundle(p_business_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  b public.businesses;
  v_owner jsonb := null;
  v_digits text;
  v_norm text;
begin
  if not public.has_capability('business.review') then raise exception using errcode = '42501', message = 'not_allowed'; end if;
  select * into b from public.businesses where id = p_business_id;
  if not found then raise exception using errcode = 'P0002', message = 'business_not_found'; end if;
  if b.owner_user_id is not null then
    select jsonb_build_object(
      'user_id', u.id, 'name', coalesce(p.display_name, b.submitter_name), 'handle', p.handle::text, 'avatar_key', p.avatar_key,
      'email', u.email, 'phone', coalesce(nullif(u.phone, ''), b.phone), 'created_at', u.created_at,
      'email_verified', u.email_confirmed_at is not null, 'profile_verified', coalesce(p.is_verified, false),
      'previous_listings', (select count(*) from public.businesses x where x.owner_user_id = u.id and x.id <> b.id and x.deleted_at is null),
      'banned', exists (select 1 from public.member_bans mb where mb.user_id = u.id and (mb.expires_at is null or mb.expires_at > now()) and mb.revoked_at is null))
    into v_owner
    from auth.users u left join public.profiles p on p.user_id = u.id where u.id = b.owner_user_id;
  end if;
  if v_owner is null then
    v_owner := jsonb_build_object('user_id', null, 'name', b.submitter_name, 'email', b.submitter_email, 'phone', b.phone, 'guest', true,
      'previous_listings', (select count(*) from public.businesses x where x.id <> b.id and x.deleted_at is null and b.submitter_email is not null and lower(x.submitter_email) = lower(b.submitter_email)));
  end if;
  v_digits := right(regexp_replace(coalesce(b.phone, b.whatsapp, ''), '[^0-9]', '', 'g'), 10);
  v_norm := regexp_replace(lower(b.name), '[^a-z0-9]', '', 'g');
  return jsonb_build_object(
    'server_now', now(),
    'business', to_jsonb(b) || jsonb_build_object('category', (select label from public.business_categories c where c.id = b.category_id),
      'verified', exists (select 1 from public.business_verifications v where v.business_id = b.id and v.superseded_at is null)),
    'owner', v_owner,
    'photos', coalesce((select jsonb_agg(jsonb_build_object('id', ph.id, 'image_key', coalesce(ph.image_key, m.object_key), 'status', ph.status,
        'is_cover', ph.is_cover, 'sort_order', ph.sort_order, 'alt', ph.alt_text,
        'reports', (select count(*) from public.business_photo_reports r where r.photo_id = ph.id and r.status = 'open'))
        order by ph.is_cover desc, ph.sort_order)
      from public.business_photos ph left join public.media_assets m on m.id = ph.media_asset_id where ph.business_id = b.id), '[]'::jsonb),
    'order', (select to_jsonb(o) || jsonb_build_object('due_kobo', public.listing_due_kobo(o)) from public.listing_orders o
              where o.business_id = b.id order by (o.status in ('cancelled', 'expired', 'rejected')), o.created_at desc limit 1),
    'orders', coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'reference', o.reference, 'status', o.status, 'kind', o.kind, 'created_at', o.created_at,
        'ends_at', o.ends_at, 'due_kobo', public.listing_due_kobo(o), 'paid_kobo', o.amount_paid_kobo) order by o.created_at desc)
      from public.listing_orders o where o.business_id = b.id), '[]'::jsonb),
    'payments', coalesce((select jsonb_agg(to_jsonb(pm) order by pm.created_at desc) from public.listing_order_payments pm
      join public.listing_orders o on o.id = pm.order_id where o.business_id = b.id), '[]'::jsonb),
    'events', coalesce((select jsonb_agg(jsonb_build_object('kind', e.kind, 'from', e.from_status, 'to', e.to_status, 'note', e.note,
        'metadata', e.metadata, 'at', e.created_at, 'actor', (select email from auth.users where id = e.actor_id)) order by e.created_at desc)
      from (select e.* from public.listing_order_events e join public.listing_orders o on o.id = e.order_id where o.business_id = b.id
            order by e.created_at desc limit 60) e), '[]'::jsonb),
    'duplicates', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name, 'status', x.status, 'phone', x.phone,
        'match', case when length(v_digits) >= 7 and right(regexp_replace(coalesce(x.phone, x.whatsapp, ''), '[^0-9]', '', 'g'), 10) = v_digits then 'phone' else 'name' end))
      from public.businesses x where x.id <> b.id and x.deleted_at is null and (
        (length(v_digits) >= 7 and right(regexp_replace(coalesce(x.phone, x.whatsapp, ''), '[^0-9]', '', 'g'), 10) = v_digits)
        or (length(v_norm) >= 4 and regexp_replace(lower(x.name), '[^a-z0-9]', '', 'g') = v_norm)) limit 10), '[]'::jsonb));
end $$;
revoke all on function public.staff_business_review_bundle(uuid) from public, anon;
grant execute on function public.staff_business_review_bundle(uuid) to authenticated;

-- Admin list with filters and search.
create or replace function public.staff_listing_orders(p_status text default null, p_search text default null, p_limit integer default 100)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_q text := '%' || lower(btrim(coalesce(p_search, ''))) || '%';
begin
  if not public.staff_can_listings() then raise exception using errcode = '42501', message = 'not_allowed'; end if;
  return coalesce((select jsonb_agg(row_to_json(t)) from (
    select o.id, o.reference, o.status, o.kind, o.created_at, o.starts_at, o.ends_at, o.amount_paid_kobo as paid_kobo,
      public.listing_due_kobo(o) as due_kobo, o.plan_snapshot->>'name' as plan_name, o.custom_request,
      b.id as business_id, b.name as business_name, b.status as business_status, b.area
    from public.listing_orders o join public.businesses b on b.id = o.business_id
    where (p_status is null or p_status = '' or o.status = p_status
           or (p_status = 'active' and o.status in ('live', 'expiring_soon', 'paused', 'scheduled'))
           or (p_status = 'pending' and o.status in ('submitted', 'in_discussion', 'awaiting_payment', 'paid')))
      and (btrim(coalesce(p_search, '')) = '' or lower(b.name) like v_q or lower(o.reference) like v_q or lower(coalesce(b.phone, '')) like v_q)
    order by o.created_at desc limit least(greatest(coalesce(p_limit, 100), 1), 500)) t), '[]'::jsonb);
end $$;
revoke all on function public.staff_listing_orders(text, text, integer) from public, anon;
grant execute on function public.staff_listing_orders(text, text, integer) to authenticated;

-- Revenue dashboard (payments received, by day / method / plan).
create or replace function public.staff_listing_revenue(p_from timestamptz, p_to timestamptz)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.has_capability('order.manage') and not public.staff_full_admin() then raise exception using errcode = '42501', message = 'not_allowed'; end if;
  return jsonb_build_object(
    'total_kobo', (select coalesce(sum(amount_kobo), 0) from public.listing_order_payments where created_at >= p_from and created_at < p_to),
    'payments', (select count(*) from public.listing_order_payments where created_at >= p_from and created_at < p_to),
    'outstanding_kobo', (select coalesce(sum(greatest(public.listing_due_kobo(o) - o.amount_paid_kobo, 0)), 0) from public.listing_orders o
                         where o.status in ('submitted', 'in_discussion', 'awaiting_payment')),
    'live', (select count(*) from public.listing_orders where status in ('live', 'expiring_soon')),
    'by_day', coalesce((select jsonb_agg(jsonb_build_object('day', d, 'kobo', k) order by d) from (
        select (created_at at time zone 'Africa/Lagos')::date d, sum(amount_kobo) k from public.listing_order_payments
        where created_at >= p_from and created_at < p_to group by 1) x), '[]'::jsonb),
    'by_method', coalesce((select jsonb_object_agg(method, k) from (select method, sum(amount_kobo) k from public.listing_order_payments
        where created_at >= p_from and created_at < p_to group by 1) x), '{}'::jsonb),
    'by_plan', coalesce((select jsonb_object_agg(coalesce(plan, 'Custom'), k) from (select o.plan_snapshot->>'name' plan, sum(p.amount_kobo) k
        from public.listing_order_payments p join public.listing_orders o on o.id = p.order_id
        where p.created_at >= p_from and p.created_at < p_to group by 1) x), '{}'::jsonb),
    'rows', coalesce((select jsonb_agg(jsonb_build_object('receipt', p.receipt_no, 'at', p.created_at, 'amount_kobo', p.amount_kobo, 'method', p.method,
        'reference', p.reference, 'order', o.reference, 'business', b.name, 'plan', o.plan_snapshot->>'name') order by p.created_at desc)
      from public.listing_order_payments p join public.listing_orders o on o.id = p.order_id join public.businesses b on b.id = o.business_id
      where p.created_at >= p_from and p.created_at < p_to), '[]'::jsonb));
end $$;
revoke all on function public.staff_listing_revenue(timestamptz, timestamptz) from public, anon;
grant execute on function public.staff_listing_revenue(timestamptz, timestamptz) to authenticated;

-- Plan Manager: plans, add-ons and promo codes (price changes apply to new orders only).
create or replace function public.staff_listing_catalog_save(p_kind text, p_row jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid := nullif(p_row->>'id', '')::uuid;
begin
  if not public.has_capability('order.manage') and not public.staff_full_admin() then raise exception using errcode = '42501', message = 'not_allowed'; end if;
  if p_kind = 'plan' then
    if p_row->>'delete' = 'true' then update public.listing_plans set is_active = false, updated_at = now() where id = v_id;
    elsif v_id is null then
      insert into public.listing_plans (name, description, duration_hours, price_kobo, badge, category_id, town, is_active, sort_order)
      values (p_row->>'name', nullif(p_row->>'description', ''), (p_row->>'duration_hours')::int, (p_row->>'price_kobo')::bigint,
              nullif(p_row->>'badge', ''), nullif(p_row->>'category_id', '')::uuid, nullif(btrim(p_row->>'town'), ''),
              coalesce((p_row->>'is_active')::boolean, true), coalesce((p_row->>'sort_order')::int, 100)) returning id into v_id;
    else
      update public.listing_plans set name = p_row->>'name', description = nullif(p_row->>'description', ''), duration_hours = (p_row->>'duration_hours')::int,
        price_kobo = (p_row->>'price_kobo')::bigint, badge = nullif(p_row->>'badge', ''), category_id = nullif(p_row->>'category_id', '')::uuid,
        town = nullif(btrim(p_row->>'town'), ''), is_active = coalesce((p_row->>'is_active')::boolean, is_active),
        sort_order = coalesce((p_row->>'sort_order')::int, sort_order), updated_at = now() where id = v_id;
    end if;
  elsif p_kind = 'addon' then
    if v_id is null then
      insert into public.listing_addons (name, description, price_kobo, is_active, sort_order)
      values (p_row->>'name', nullif(p_row->>'description', ''), (p_row->>'price_kobo')::bigint, coalesce((p_row->>'is_active')::boolean, true), coalesce((p_row->>'sort_order')::int, 100))
      returning id into v_id;
    else
      update public.listing_addons set name = p_row->>'name', description = nullif(p_row->>'description', ''), price_kobo = (p_row->>'price_kobo')::bigint,
        is_active = coalesce((p_row->>'is_active')::boolean, is_active) where id = v_id;
    end if;
  elsif p_kind = 'promo' then
    if v_id is null then
      insert into public.listing_promo_codes (code, percent_off, amount_off_kobo, max_uses, starts_at, ends_at, is_active)
      values (upper(btrim(p_row->>'code')), nullif(p_row->>'percent_off', '')::int, nullif(p_row->>'amount_off_kobo', '')::bigint,
              nullif(p_row->>'max_uses', '')::int, nullif(p_row->>'starts_at', '')::timestamptz, nullif(p_row->>'ends_at', '')::timestamptz,
              coalesce((p_row->>'is_active')::boolean, true)) returning id into v_id;
    else
      update public.listing_promo_codes set is_active = coalesce((p_row->>'is_active')::boolean, is_active),
        max_uses = case when p_row ? 'max_uses' then nullif(p_row->>'max_uses', '')::int else max_uses end,
        ends_at = case when p_row ? 'ends_at' then nullif(p_row->>'ends_at', '')::timestamptz else ends_at end where id = v_id;
    end if;
  else
    raise exception using errcode = '22023', message = 'invalid_kind';
  end if;
  perform public.audit_event('staff', 'listing.catalog_' || p_kind, 'listing_catalog', v_id, 'success', p_row);
  return v_id;
end $$;
revoke all on function public.staff_listing_catalog_save(text, jsonb) from public, anon;
grant execute on function public.staff_listing_catalog_save(text, jsonb) to authenticated;

------------------------------------------------------------------------------
-- 6. Owner hears every status change; reminders and automatic expiry
------------------------------------------------------------------------------
create or replace function public.listing_status_label(p_status text)
returns text language sql immutable set search_path = '' as $$
  select case p_status when 'submitted' then 'Submitted' when 'in_discussion' then 'In discussion' when 'awaiting_payment' then 'Awaiting payment'
    when 'paid' then 'Paid' when 'scheduled' then 'Approved, starts soon' when 'live' then 'Approved (Live)' when 'expiring_soon' then 'Expiring soon'
    when 'expired' then 'Expired' when 'paused' then 'Paused' when 'changes_requested' then 'Changes requested' when 'rejected' then 'Rejected'
    when 'cancelled' then 'Cancelled' else p_status end;
$$;

create or replace function public.listing_orders_notify()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_name text;
begin
  if new.status is not distinct from old.status or new.owner_user_id is null then return new; end if;
  select name into v_name from public.businesses where id = new.business_id;
  perform public.member_notify(new.owner_user_id, 'listing_status', left(coalesce(v_name, 'Your listing') || ': ' || public.listing_status_label(new.status), 140),
    case new.status
      when 'awaiting_payment' then 'Your price is agreed. Pay and send proof to the admin on WhatsApp. Ref ' || new.reference
      when 'paid' then 'Payment received. Thank you! Ref ' || new.reference
      when 'live' then 'Your listing is live until ' || to_char(new.ends_at at time zone 'Africa/Lagos', 'DD Mon YYYY, HH24:MI') || ' WAT.'
      when 'scheduled' then 'Approved. It goes live on ' || to_char(new.starts_at at time zone 'Africa/Lagos', 'DD Mon YYYY, HH24:MI') || ' WAT.'
      when 'expiring_soon' then 'Ends ' || to_char(new.ends_at at time zone 'Africa/Lagos', 'DD Mon, HH24:MI') || ' WAT. Renew to add time on top.'
      when 'expired' then 'Your listing period has ended. Renew any time from My Listings.'
      else 'Ref ' || new.reference || '. Open My Listings for details.' end,
    '/my-businesses', 'listing_order', new.id, false);
  return new;
exception when others then return new;
end $$;
revoke all on function public.listing_orders_notify() from public, anon, authenticated;
drop trigger if exists listing_orders_notify on public.listing_orders;
create trigger listing_orders_notify after update of status on public.listing_orders
  for each row execute function public.listing_orders_notify();

-- Every 10 minutes: start scheduled listings, warn before the end (scaled to the plan length), expire.
create or replace function public.listing_orders_tick()
returns integer language plpgsql security definer set search_path = '' as $$
declare
  o public.listing_orders;
  v_total interval;
  v_marks text[];
  v_mark text;
  v_count integer := 0;
begin
  for o in select * from public.listing_orders where status = 'scheduled' and starts_at <= now() for update skip locked loop
    update public.listing_orders set status = 'live', updated_at = now() where id = o.id;
    update public.businesses set status = 'published', published_at = coalesce(published_at, now()), updated_at = now() where id = o.business_id and deleted_at is null;
    perform public.listing_log(o.id, 'started', 'scheduled', 'live', 'Start time reached');
    v_count := v_count + 1;
  end loop;
  for o in select * from public.listing_orders where status in ('live', 'expiring_soon') and ends_at <= now() for update skip locked loop
    update public.listing_orders set status = 'expired', updated_at = now() where id = o.id;
    if not exists (select 1 from public.listing_orders x where x.business_id = o.business_id and x.id <> o.id and x.status in ('live', 'expiring_soon')) then
      update public.businesses set status = 'delisted', updated_at = now() where id = o.business_id and status = 'published';
    end if;
    perform public.listing_log(o.id, 'expired', o.status, 'expired', 'Listing period ended');
    v_count := v_count + 1;
  end loop;
  for o in select * from public.listing_orders where status in ('live', 'expiring_soon') and ends_at > now() for update skip locked loop
    v_total := o.ends_at - coalesce(o.starts_at, o.created_at);
    v_marks := case when v_total <= interval '48 hours' then array['6h']
                    when v_total <= interval '8 days' then array['24h']
                    when v_total <= interval '32 days' then array['3d', '24h']
                    else array['7d', '3d', '24h'] end;
    foreach v_mark in array v_marks loop
      if not (v_mark = any(o.reminders_sent)) and o.ends_at - now() <= (case v_mark when '6h' then interval '6 hours' when '24h' then interval '24 hours'
                                                                             when '3d' then interval '3 days' else interval '7 days' end) then
        update public.listing_orders set reminders_sent = reminders_sent || v_mark, status = 'expiring_soon', updated_at = now() where id = o.id;
        if o.status = 'expiring_soon' and o.owner_user_id is not null then
          -- Already "expiring soon": a further reminder without a status change.
          perform public.member_notify(o.owner_user_id, 'listing_status', 'Listing reminder · ' || o.reference,
            'Ends ' || to_char(o.ends_at at time zone 'Africa/Lagos', 'DD Mon, HH24:MI') || ' WAT. Renew to add time on top.', '/my-businesses', 'listing_order', o.id, true);
        end if;
        o.status := 'expiring_soon';
        begin
          perform public.staff_notify('listing.expiring', 'Listing expiring', (select name from public.businesses where id = o.business_id) || ' · ' || o.reference,
            '/admin/business?id=' || o.business_id, o.reference, 'business', o.business_id);
        exception when others then null;
        end;
        v_count := v_count + 1;
        exit;
      end if;
    end loop;
  end loop;
  return v_count;
end $$;
revoke all on function public.listing_orders_tick() from public, anon, authenticated;

------------------------------------------------------------------------------
-- 7. Itan Ilu Mi: town stories (admin-only publishing)
------------------------------------------------------------------------------
create table if not exists public.itan_towns (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (char_length(btrim(name)) between 2 and 80),
  sort_order integer not null default 100,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);
create table if not exists public.itan_categories (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (char_length(btrim(name)) between 2 and 80),
  sort_order integer not null default 100,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);
create table if not exists public.itan_stories (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) <= 120),
  title text not null check (char_length(btrim(title)) between 3 and 180),
  summary text check (summary is null or char_length(summary) <= 400),
  body text not null default '' check (char_length(body) <= 60000),
  town_id uuid references public.itan_towns(id) on delete set null,
  category_id uuid references public.itan_categories(id) on delete set null,
  cover_key text check (cover_key is null or (char_length(cover_key) <= 600 and cover_key ~ '^(https://[^[:space:]]{3,}|media/[a-z0-9][a-z0-9/._-]{2,})$')),
  cover_alt text check (cover_alt is null or char_length(cover_alt) <= 300),
  images jsonb not null default '[]'::jsonb check (jsonb_typeof(images) = 'array' and jsonb_array_length(images) <= 30),
  audio_url text check (audio_url is null or (char_length(audio_url) <= 600 and audio_url ~ '^(https://[^[:space:]]{3,}|media/[a-z0-9][a-z0-9/._-]{2,})$')),
  audio_seconds integer check (audio_seconds is null or audio_seconds between 1 and 36000),
  credit text check (credit is null or char_length(credit) <= 200),
  status text not null default 'draft' check (status in ('draft', 'scheduled', 'published', 'archived')),
  publish_at timestamptz,
  published_at timestamptz,
  is_featured boolean not null default false,
  is_pinned boolean not null default false,
  read_count bigint not null default 0,
  listen_count bigint not null default 0,
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (status <> 'scheduled' or publish_at is not null)
);
create index if not exists itan_stories_feed on public.itan_stories (status, is_pinned desc, published_at desc);

alter table public.itan_towns enable row level security;
alter table public.itan_categories enable row level security;
alter table public.itan_stories enable row level security;
drop policy if exists itan_towns_read on public.itan_towns;
create policy itan_towns_read on public.itan_towns for select to anon, authenticated using (is_active or public.has_capability('history.review'));
drop policy if exists itan_categories_read on public.itan_categories;
create policy itan_categories_read on public.itan_categories for select to anon, authenticated using (is_active or public.has_capability('history.review'));
drop policy if exists itan_stories_read on public.itan_stories;
create policy itan_stories_read on public.itan_stories for select to anon, authenticated using (
  (status = 'published' and published_at <= now()) or (status = 'scheduled' and publish_at <= now()) or public.has_capability('history.review'));
grant select on public.itan_towns, public.itan_categories, public.itan_stories to anon, authenticated;

insert into public.itan_towns (name, sort_order) select * from (values
  ('Epe', 10), ('Ibeju-Lekki', 20), ('Ikosi-Ejirin', 30), ('Eredo', 40), ('Lekki', 50), ('Itoikin', 60)) v(name, sort_order)
where not exists (select 1 from public.itan_towns);
insert into public.itan_categories (name, sort_order) select * from (values
  ('Origins', 10), ('Kings and chiefs', 20), ('Festivals', 30), ('Places', 40), ('Families', 50), ('Oral history', 60)) v(name, sort_order)
where not exists (select 1 from public.itan_categories);

-- Staff (history.review) create and edit stories, towns and categories.
create or replace function public.staff_itan_save(p_kind text, p_row jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid := nullif(p_row->>'id', '')::uuid;
  v_status text := coalesce(nullif(p_row->>'status', ''), 'draft');
  v_slug text;
begin
  if not public.has_capability('history.review') then raise exception using errcode = '42501', message = 'not_allowed'; end if;
  if p_kind = 'town' or p_kind = 'category' then
    if p_kind = 'town' then
      if v_id is null then insert into public.itan_towns (name, sort_order) values (btrim(p_row->>'name'), coalesce((p_row->>'sort_order')::int, 100)) returning id into v_id;
      else update public.itan_towns set name = coalesce(btrim(p_row->>'name'), name), is_active = coalesce((p_row->>'is_active')::boolean, is_active) where id = v_id; end if;
    else
      if v_id is null then insert into public.itan_categories (name, sort_order) values (btrim(p_row->>'name'), coalesce((p_row->>'sort_order')::int, 100)) returning id into v_id;
      else update public.itan_categories set name = coalesce(btrim(p_row->>'name'), name), is_active = coalesce((p_row->>'is_active')::boolean, is_active) where id = v_id; end if;
    end if;
  elsif p_kind = 'story' then
    if p_row->>'delete' = 'true' then
      delete from public.itan_stories where id = v_id;
      perform public.audit_event('staff', 'itan.delete', 'itan_story', v_id, 'success', '{}'::jsonb);
      return v_id;
    end if;
    if v_status not in ('draft', 'scheduled', 'published', 'archived') then raise exception using errcode = '22023', message = 'invalid_status'; end if;
    if v_id is null then
      v_slug := trim(both '-' from regexp_replace(lower(coalesce(p_row->>'title', 'story')), '[^a-z0-9]+', '-', 'g'));
      v_slug := left(coalesce(nullif(v_slug, ''), 'story'), 100) || '-' || lower(substr(md5(random()::text), 1, 6));
      insert into public.itan_stories (slug, title, created_by) values (v_slug, btrim(p_row->>'title'), auth.uid()) returning id into v_id;
    end if;
    update public.itan_stories set
      title = btrim(coalesce(p_row->>'title', title)),
      summary = case when p_row ? 'summary' then nullif(btrim(p_row->>'summary'), '') else summary end,
      body = case when p_row ? 'body' then coalesce(p_row->>'body', '') else body end,
      town_id = case when p_row ? 'town_id' then nullif(p_row->>'town_id', '')::uuid else town_id end,
      category_id = case when p_row ? 'category_id' then nullif(p_row->>'category_id', '')::uuid else category_id end,
      cover_key = case when p_row ? 'cover_key' then nullif(btrim(p_row->>'cover_key'), '') else cover_key end,
      cover_alt = case when p_row ? 'cover_alt' then nullif(btrim(p_row->>'cover_alt'), '') else cover_alt end,
      images = case when p_row ? 'images' and jsonb_typeof(p_row->'images') = 'array' then p_row->'images' else images end,
      audio_url = case when p_row ? 'audio_url' then nullif(btrim(p_row->>'audio_url'), '') else audio_url end,
      audio_seconds = case when p_row ? 'audio_seconds' then nullif(p_row->>'audio_seconds', '')::int else audio_seconds end,
      credit = case when p_row ? 'credit' then nullif(btrim(p_row->>'credit'), '') else credit end,
      is_featured = coalesce((p_row->>'is_featured')::boolean, is_featured),
      is_pinned = coalesce((p_row->>'is_pinned')::boolean, is_pinned),
      status = v_status,
      publish_at = case when v_status = 'scheduled' then nullif(p_row->>'publish_at', '')::timestamptz else publish_at end,
      published_at = case when v_status = 'published' then coalesce(published_at, now())
                          when v_status = 'scheduled' then nullif(p_row->>'publish_at', '')::timestamptz else published_at end,
      updated_by = auth.uid(), updated_at = now()
    where id = v_id;
    perform public.audit_event('staff', 'itan.save', 'itan_story', v_id, 'success', jsonb_build_object('status', v_status));
  else
    raise exception using errcode = '22023', message = 'invalid_kind';
  end if;
  return v_id;
end $$;
revoke all on function public.staff_itan_save(text, jsonb) from public, anon;
grant execute on function public.staff_itan_save(text, jsonb) to authenticated;

-- Read / listen counters (anyone; one call per open).
create or replace function public.itan_story_opened(p_story_id uuid, p_kind text default 'read')
returns void language sql security definer set search_path = '' as $$
  update public.itan_stories set
    read_count = read_count + case when p_kind = 'listen' then 0 else 1 end,
    listen_count = listen_count + case when p_kind = 'listen' then 1 else 0 end
  where id = p_story_id and ((status = 'published' and published_at <= now()) or (status = 'scheduled' and publish_at <= now()));
$$;
grant execute on function public.itan_story_opened(uuid, text) to anon, authenticated;

------------------------------------------------------------------------------
-- 8. Support tickets from the app (Me → Help & Support)
------------------------------------------------------------------------------
alter table public.support_ticket_messages add column if not exists attachments jsonb not null default '[]'::jsonb;
alter table public.support_ticket_messages drop constraint if exists support_ticket_messages_attachments;
alter table public.support_ticket_messages add constraint support_ticket_messages_attachments check (jsonb_typeof(attachments) = 'array' and jsonb_array_length(attachments) <= 5);
create index if not exists support_tickets_requester on public.support_tickets (requester_user_id, last_message_at desc);

create or replace function public.member_support_open(p_category text, p_subject text, p_message text, p_attachments jsonb default '[]'::jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_email text;
  v_name text;
  v_ref text;
  v_id uuid;
  v_attach jsonb := coalesce(p_attachments, '[]'::jsonb);
begin
  if v_uid is null then raise exception using errcode = '42501', message = 'not_authenticated'; end if;
  if public.is_member_banned() then raise exception using errcode = '42501', message = 'member_not_active'; end if;
  if char_length(btrim(coalesce(p_subject, ''))) not between 3 and 160 or char_length(btrim(coalesce(p_message, ''))) not between 5 and 8000 then
    raise exception using errcode = '22023', message = 'ticket_fields_invalid'; end if;
  if jsonb_typeof(v_attach) <> 'array' or jsonb_array_length(v_attach) > 5 or exists (
    select 1 from jsonb_array_elements(v_attach) a where jsonb_typeof(a) <> 'string' or a #>> '{}' !~ '^media/support/[a-z0-9][a-z0-9/._-]{2,}$') then
    raise exception using errcode = '22023', message = 'invalid_attachments'; end if;
  if (select count(*) from public.support_tickets where requester_user_id = v_uid and created_at > now() - interval '1 hour') >= 5 then
    raise exception using errcode = '54000', message = 'too_many_tickets'; end if;
  select u.email, coalesce(p.display_name, split_part(u.email, '@', 1)) into v_email, v_name
    from auth.users u left join public.profiles p on p.user_id = u.id where u.id = v_uid;
  if v_email is null then raise exception using errcode = '22023', message = 'email_required'; end if;
  for attempt in 1..6 loop
    v_ref := public.listing_new_code('EPE-');
    exit when not exists (select 1 from public.support_tickets where reference = v_ref);
  end loop;
  insert into public.support_tickets (reference, access_hash, requester_name, requester_email, requester_user_id, category, subject, status, priority, last_message_at)
    values (v_ref, encode(sha256(convert_to(gen_random_uuid()::text || clock_timestamp()::text, 'UTF8')), 'hex'),
      left(case when char_length(btrim(v_name)) >= 2 then btrim(v_name) else 'EPE LAWA member' end, 120), v_email, v_uid,
      case when p_category in ('general', 'account', 'technical', 'business', 'advertising', 'news', 'privacy', 'other') then p_category else 'general' end,
      btrim(p_subject), 'open', 'normal', now())
    returning id into v_id;
  insert into public.support_ticket_messages (ticket_id, author_kind, author_user_id, body, attachments)
    values (v_id, 'customer', v_uid, btrim(p_message), v_attach);
  begin
    perform public.staff_notify('ticket.new', 'New support ticket', v_ref || ' · ' || left(btrim(p_subject), 100), '/admin/support/' || v_id, v_ref, 'support_ticket', v_id);
  exception when others then null;
  end;
  return jsonb_build_object('id', v_id, 'reference', v_ref);
end $$;
revoke all on function public.member_support_open(text, text, text, jsonb) from public, anon;
grant execute on function public.member_support_open(text, text, text, jsonb) to authenticated;

create or replace function public.member_support_reply(p_ticket_id uuid, p_body text, p_attachments jsonb default '[]'::jsonb, p_resolve boolean default false)
returns void language plpgsql security definer set search_path = '' as $$
declare t public.support_tickets; v_attach jsonb := coalesce(p_attachments, '[]'::jsonb);
begin
  select * into t from public.support_tickets where id = p_ticket_id and requester_user_id = auth.uid() for update;
  if not found then raise exception using errcode = '42501', message = 'not_ticket_owner'; end if;
  if t.status = 'closed' then raise exception using errcode = '22023', message = 'ticket_closed'; end if;
  if p_resolve then
    insert into public.support_ticket_messages (ticket_id, author_kind, body) values (t.id, 'system', 'The requester marked this ticket as resolved.');
    update public.support_tickets set status = 'resolved', resolved_at = now(), needs_human = false, last_message_at = now() where id = t.id;
    return;
  end if;
  if char_length(btrim(coalesce(p_body, ''))) not between 1 and 8000 then raise exception using errcode = '22023', message = 'reply_invalid'; end if;
  if jsonb_typeof(v_attach) <> 'array' or jsonb_array_length(v_attach) > 5 or exists (
    select 1 from jsonb_array_elements(v_attach) a where jsonb_typeof(a) <> 'string' or a #>> '{}' !~ '^media/support/[a-z0-9][a-z0-9/._-]{2,}$') then
    raise exception using errcode = '22023', message = 'invalid_attachments'; end if;
  insert into public.support_ticket_messages (ticket_id, author_kind, author_user_id, body, attachments) values (t.id, 'customer', auth.uid(), btrim(p_body), v_attach);
  update public.support_tickets set status = case when t.needs_human or t.assigned_to is not null then 'in_progress' else 'open' end, last_message_at = now() where id = t.id;
  begin
    perform public.staff_notify('ticket.reply', 'Reply on ' || t.reference, left(btrim(p_body), 140), '/admin/support/' || t.id, t.reference, 'support_ticket', t.id);
  exception when others then null;
  end;
end $$;
revoke all on function public.member_support_reply(uuid, text, jsonb, boolean) from public, anon;
grant execute on function public.member_support_reply(uuid, text, jsonb, boolean) to authenticated;

create or replace function public.member_support_tickets()
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'reference', t.reference, 'subject', t.subject, 'category', t.category, 'status', t.status,
    'created_at', t.created_at, 'last_message_at', t.last_message_at,
    'unread', exists (select 1 from public.support_ticket_messages m where m.ticket_id = t.id and m.author_kind = 'staff' and not m.internal
      and m.created_at > coalesce((select max(c.created_at) from public.support_ticket_messages c where c.ticket_id = t.id and c.author_kind = 'customer'), t.created_at)))
    order by t.last_message_at desc), '[]'::jsonb)
  from public.support_tickets t where t.requester_user_id = auth.uid();
$$;
revoke all on function public.member_support_tickets() from public, anon;
grant execute on function public.member_support_tickets() to authenticated;

create or replace function public.member_support_ticket(p_ticket_id uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', t.id, 'reference', t.reference, 'subject', t.subject, 'category', t.category, 'status', t.status, 'created_at', t.created_at,
    'messages', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'author', m.author_kind, 'body', m.body, 'attachments', m.attachments, 'at', m.created_at) order by m.created_at)
      from public.support_ticket_messages m where m.ticket_id = t.id and not m.internal), '[]'::jsonb))
  from public.support_tickets t where t.id = p_ticket_id and t.requester_user_id = auth.uid();
$$;
revoke all on function public.member_support_ticket(uuid) from public, anon;
grant execute on function public.member_support_ticket(uuid) to authenticated;

-- The requester hears every staff reply and status change.
create or replace function public.support_notify_requester()
returns trigger language plpgsql security definer set search_path = '' as $$
declare t public.support_tickets;
begin
  if tg_table_name = 'support_ticket_messages' then
    if new.author_kind not in ('staff', 'ai') or new.internal then return new; end if;
    select * into t from public.support_tickets where id = new.ticket_id;
    if t.requester_user_id is null then return new; end if;
    perform public.member_notify(t.requester_user_id, 'support_reply', 'Reply on ' || t.reference, left(new.body, 200), '/support-tickets/' || t.id, 'support_ticket', t.id, true);
  else
    if new.status is not distinct from old.status or new.requester_user_id is null then return new; end if;
    perform public.member_notify(new.requester_user_id, 'support_reply', new.reference || ': ' || case new.status when 'open' then 'Open' when 'in_progress' then 'In progress'
      when 'awaiting_customer' then 'Waiting for you' when 'resolved' then 'Resolved' when 'closed' then 'Closed' else new.status end,
      left(new.subject, 200), '/support-tickets/' || new.id, 'support_ticket', new.id, true);
  end if;
  return new;
exception when others then return new;
end $$;
revoke all on function public.support_notify_requester() from public, anon, authenticated;
drop trigger if exists support_message_notify_requester on public.support_ticket_messages;
create trigger support_message_notify_requester after insert on public.support_ticket_messages for each row execute function public.support_notify_requester();
drop trigger if exists support_status_notify_requester on public.support_tickets;
create trigger support_status_notify_requester after update of status on public.support_tickets for each row execute function public.support_notify_requester();

------------------------------------------------------------------------------
-- 9. Notification kinds, admin alert rules, devices
------------------------------------------------------------------------------
alter table public.notifications drop constraint if exists notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind = any (array[
  'comment_reply', 'forum_reply', 'forum_mention', 'member_follow', 'direct_message', 'news_published', 'radio_live', 'order_status',
  'moderation', 'admin_message', 'business_status', 'event_status', 'listing_status', 'support_reply', 'admin_alert', 'admin_urgent']));
alter table public.member_push_queue drop constraint if exists member_push_queue_kind_check;
alter table public.member_push_queue add constraint member_push_queue_kind_check check (kind = any (array[
  'comment_reply', 'forum_reply', 'forum_mention', 'member_follow', 'direct_message', 'business_status', 'event_status',
  'listing_status', 'support_reply', 'admin_alert', 'admin_urgent']));

-- Listing and support updates use the member's "submissions" / "messages" preferences.
do $$
declare v_def text;
begin
  v_def := pg_get_functiondef('public.member_notify(uuid, text, text, text, text, text, uuid, boolean)'::regprocedure);
  if position('listing_status' in v_def) = 0 then
    v_def := replace(v_def, $r$when p_kind in ('business_status', 'event_status') then 'submissions'$r$,
      $r$when p_kind in ('business_status', 'event_status', 'listing_status') then 'submissions'
    when p_kind = 'support_reply' then 'messages'$r$);
    execute v_def;
  end if;
end $$;

alter table public.mobile_devices add column if not exists device_name text check (device_name is null or char_length(device_name) <= 80);
alter table public.mobile_devices add column if not exists session_id uuid;
alter table public.mobile_devices add column if not exists last_seen_at timestamptz not null default now();
alter table public.mobile_devices add column if not exists admin_alerts boolean not null default true;

-- Rows registered with a member session remember which sign-in they belong to (for remote sign-out).
create or replace function public.mobile_devices_stamp_session()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.user_id is not null and new.session_id is null then
    begin new.session_id := nullif(auth.jwt() ->> 'session_id', '')::uuid; exception when others then new.session_id := null; end;
  end if;
  new.last_seen_at := now();
  return new;
end $$;
revoke all on function public.mobile_devices_stamp_session() from public, anon, authenticated;
drop trigger if exists mobile_devices_stamp_session on public.mobile_devices;
create trigger mobile_devices_stamp_session before insert or update on public.mobile_devices
  for each row execute function public.mobile_devices_stamp_session();

create or replace function public.member_devices()
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'platform', d.platform, 'app_version', d.app_version, 'device_name', d.device_name,
    'created_at', d.created_at, 'last_seen_at', d.last_seen_at, 'admin_alerts', d.admin_alerts, 'enabled', d.enabled,
    'current', d.session_id is not null and d.session_id::text = (auth.jwt() ->> 'session_id'),
    'token_tail', right(d.expo_push_token, 6)) order by d.last_seen_at desc), '[]'::jsonb)
  from public.mobile_devices d where d.user_id = auth.uid();
$$;
revoke all on function public.member_devices() from public, anon;
grant execute on function public.member_devices() to authenticated;

-- Sign a device out remotely: its push registration and its sign-in session both end.
create or replace function public.member_device_sign_out(p_device_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_session uuid;
begin
  if auth.uid() is null then raise exception using errcode = '42501', message = 'not_authenticated'; end if;
  delete from public.mobile_devices where id = p_device_id and user_id = auth.uid() returning session_id into v_session;
  if not found then raise exception using errcode = 'P0002', message = 'device_not_found'; end if;
  if v_session is not null then delete from auth.sessions where id = v_session and user_id = auth.uid(); end if;
  perform public.audit_event('member', 'device.sign_out', 'device', p_device_id, 'success', '{}'::jsonb);
end $$;
revoke all on function public.member_device_sign_out(uuid) from public, anon;
grant execute on function public.member_device_sign_out(uuid) to authenticated;

create table if not exists public.admin_notification_events (
  key text primary key check (key ~ '^[a-z]+\.[a-z_]+$'),
  label text not null,
  description text,
  urgent boolean not null default false,
  sort_order integer not null default 100
);
insert into public.admin_notification_events (key, label, description, urgent, sort_order) values
  ('listing.submitted', 'New listing submitted', 'A business listing is waiting for review', false, 10),
  ('listing.payment', 'Listing payment recorded', 'A payment was recorded on a listing order', false, 20),
  ('listing.expiring', 'Listing expiring', 'A paid listing is close to its end', false, 30),
  ('ticket.new', 'New support ticket', 'A member opened a ticket', false, 40),
  ('ticket.reply', 'Ticket reply from member', 'A member replied on a ticket', false, 50),
  ('ticket.urgent', 'Urgent ticket', 'A ticket was marked urgent', true, 60),
  ('report.photo', 'Photo reported', 'A listing photo was reported', false, 70),
  ('report.content', 'Content reported', 'A post or comment was reported', false, 80),
  ('system.test', 'Test notification', 'Sent from the rules screen', false, 999)
on conflict (key) do nothing;

create table if not exists public.admin_notification_rules (
  event_key text not null references public.admin_notification_events(key) on delete cascade,
  role_id uuid not null references public.staff_roles(id) on delete cascade,
  enabled boolean not null default true,
  urgent boolean not null default false,
  escalate_after_minutes integer check (escalate_after_minutes is null or escalate_after_minutes between 5 and 10080),
  escalate_role_id uuid references public.staff_roles(id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (event_key, role_id)
);
create table if not exists public.admin_notification_overrides (
  event_key text not null references public.admin_notification_events(key) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  enabled boolean not null,
  primary key (event_key, user_id)
);
create table if not exists public.admin_notification_prefs (
  user_id uuid primary key references auth.users(id) on delete cascade,
  muted_events text[] not null default '{}',
  quiet_start time,
  quiet_end time,
  updated_at timestamptz not null default now()
);
create table if not exists public.admin_notification_log (
  id bigserial primary key,
  event_key text not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  notification_id uuid,
  title text not null,
  ref text,
  url text,
  resource_type text,
  resource_id uuid,
  urgent boolean not null default false,
  pushed boolean not null default false,
  repeats integer not null default 0,
  escalated boolean not null default false,
  sent_at timestamptz not null default now(),
  opened_at timestamptz
);
create index if not exists admin_notification_log_user on public.admin_notification_log (user_id, sent_at desc);
create index if not exists admin_notification_log_open on public.admin_notification_log (opened_at, sent_at) where opened_at is null;

alter table public.admin_notification_events enable row level security;
alter table public.admin_notification_rules enable row level security;
alter table public.admin_notification_overrides enable row level security;
alter table public.admin_notification_prefs enable row level security;
alter table public.admin_notification_log enable row level security;
drop policy if exists admin_notification_events_read on public.admin_notification_events;
create policy admin_notification_events_read on public.admin_notification_events for select to authenticated using (public.current_staff_is_active());
drop policy if exists admin_notification_rules_read on public.admin_notification_rules;
create policy admin_notification_rules_read on public.admin_notification_rules for select to authenticated using (public.current_staff_is_active());
drop policy if exists admin_notification_overrides_read on public.admin_notification_overrides;
create policy admin_notification_overrides_read on public.admin_notification_overrides for select to authenticated using (user_id = auth.uid() or public.staff_is_super_admin());
drop policy if exists admin_notification_prefs_own on public.admin_notification_prefs;
create policy admin_notification_prefs_own on public.admin_notification_prefs for select to authenticated using (user_id = auth.uid());
drop policy if exists admin_notification_log_read on public.admin_notification_log;
create policy admin_notification_log_read on public.admin_notification_log for select to authenticated using (user_id = auth.uid() or public.has_capability('audit.read'));
grant select on public.admin_notification_events, public.admin_notification_rules, public.admin_notification_overrides,
  public.admin_notification_prefs, public.admin_notification_log to authenticated;

-- Sensible default mapping; the super admin edits it on the Rules screen.
insert into public.admin_notification_rules (event_key, role_id, enabled, urgent)
select e.key, r.id, true, e.urgent from public.admin_notification_events e join public.staff_roles r on (
  r.name in ('Owner', 'Super admin')
  or (r.name = 'Business admin' and e.key like 'listing.%')
  or (r.name = 'Support' and e.key like 'ticket.%')
  or (r.name = 'Community manager' and e.key like 'report.%'))
where e.key <> 'system.test'
on conflict do nothing;

-- Sends one admin alert to every staff member whose role (or personal override) wants it.
create or replace function public.staff_notify(p_event text, p_title text, p_body text, p_url text, p_ref text, p_resource_type text, p_resource_id uuid,
                                               p_only_user uuid default null, p_force_urgent boolean default false)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  r record;
  v_count integer := 0;
  v_title text := left(btrim(coalesce(p_title, 'EPE LAWA admin')), 140);
  v_body text := left(btrim(coalesce(nullif(p_body, ''), 'Open the admin to see it.')), 900);
  v_url text := case when p_url ~ '^/[A-Za-z0-9/_?=&%.-]*$' and p_url !~ '^//' and length(p_url) <= 300 then p_url end;
  v_kind text;
  v_quiet boolean;
  v_notification uuid;
  v_local time := (now() at time zone 'Africa/Lagos')::time;
begin
  for r in
    select s.user_id,
      coalesce(bool_or(rule.urgent), false) or coalesce(p_force_urgent, false) or coalesce((select e.urgent from public.admin_notification_events e where e.key = p_event), false) as urgent,
      p.muted_events, p.quiet_start, p.quiet_end
    from public.staff_profiles s
    join auth.users u on u.id = s.user_id and u.email_confirmed_at is not null
    left join public.staff_role_assignments a on a.user_id = s.user_id
    left join public.admin_notification_rules rule on rule.role_id = a.role_id and rule.event_key = p_event and rule.enabled
    left join public.admin_notification_overrides o on o.user_id = s.user_id and o.event_key = p_event
    left join public.admin_notification_prefs p on p.user_id = s.user_id
    where s.is_active
      and (p_only_user is null or s.user_id = p_only_user)
      and (p_only_user is not null or coalesce(o.enabled, rule.event_key is not null
           or (lower(u.email) in ('info.epelawa@gmail.com', 'admin.epelawa@gmail.com') and p_event <> 'system.test')))
    group by s.user_id, p.muted_events, p.quiet_start, p.quiet_end
  loop
    if p_only_user is null and p_event = any(coalesce(r.muted_events, '{}')) and not r.urgent then continue; end if;
    v_kind := case when r.urgent then 'admin_urgent' else 'admin_alert' end;
    v_quiet := r.quiet_start is not null and r.quiet_end is not null and not r.urgent and (
      case when r.quiet_start <= r.quiet_end then v_local >= r.quiet_start and v_local < r.quiet_end
           else v_local >= r.quiet_start or v_local < r.quiet_end end);
    v_notification := null;
    -- The inbox needs a member profile; staff without one still get the push.
    if exists (select 1 from public.profiles pr where pr.user_id = r.user_id and pr.deleted_at is null) then
      insert into public.notifications (user_id, kind, title, body, url, resource_type, resource_id)
        values (r.user_id, v_kind, v_title, v_body || coalesce(' · Ref ' || p_ref, ''), v_url, p_resource_type, p_resource_id)
        returning id into v_notification;
    end if;
    if not v_quiet then
      insert into public.member_push_queue (user_id, kind, title, body, url) values (r.user_id, v_kind, v_title, left(v_body || coalesce(' · Ref ' || p_ref, ''), 300), v_url);
    end if;
    insert into public.admin_notification_log (event_key, user_id, notification_id, title, ref, url, resource_type, resource_id, urgent, pushed)
      values (p_event, r.user_id, v_notification, v_title, p_ref, v_url, p_resource_type, p_resource_id, r.urgent, not v_quiet);
    v_count := v_count + 1;
  end loop;
  return v_count;
end $$;
revoke all on function public.staff_notify(text, text, text, text, text, text, uuid, uuid, boolean) from public, anon, authenticated;

create or replace function public.staff_notify_test()
returns integer language plpgsql security definer set search_path = '' as $$
begin
  if not public.current_staff_is_active() then raise exception using errcode = '42501', message = 'not_allowed'; end if;
  return public.staff_notify('system.test', 'Test notification', 'Admin alerts reach this account.', '/admin/alerts', null, null, null, auth.uid());
end $$;
revoke all on function public.staff_notify_test() from public, anon;
grant execute on function public.staff_notify_test() to authenticated;

create or replace function public.staff_notification_opened(p_notification_id uuid)
returns void language sql security definer set search_path = '' as $$
  update public.admin_notification_log set opened_at = coalesce(opened_at, now()) where notification_id = p_notification_id and user_id = auth.uid();
  update public.notifications set read_at = coalesce(read_at, now()) where id = p_notification_id and user_id = auth.uid();
$$;
revoke all on function public.staff_notification_opened(uuid) from public, anon;
grant execute on function public.staff_notification_opened(uuid) to authenticated;

-- Each admin's own choices and quiet hours.
create or replace function public.staff_notification_prefs_save(p_muted text[], p_quiet_start time, p_quiet_end time)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.current_staff_is_active() then raise exception using errcode = '42501', message = 'not_allowed'; end if;
  insert into public.admin_notification_prefs (user_id, muted_events, quiet_start, quiet_end, updated_at)
    values (auth.uid(), coalesce(p_muted, '{}'), p_quiet_start, p_quiet_end, now())
    on conflict (user_id) do update set muted_events = excluded.muted_events, quiet_start = excluded.quiet_start, quiet_end = excluded.quiet_end, updated_at = now();
end $$;
revoke all on function public.staff_notification_prefs_save(text[], time, time) from public, anon;
grant execute on function public.staff_notification_prefs_save(text[], time, time) to authenticated;

-- Super admin edits the role mapping and per-user overrides.
create or replace function public.staff_notification_rule_save(p_event text, p_role_id uuid, p_enabled boolean, p_urgent boolean, p_escalate_minutes integer, p_escalate_role uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.staff_is_super_admin() then raise exception using errcode = '42501', message = 'super_admin_only'; end if;
  insert into public.admin_notification_rules (event_key, role_id, enabled, urgent, escalate_after_minutes, escalate_role_id, updated_at)
    values (p_event, p_role_id, p_enabled, coalesce(p_urgent, false), p_escalate_minutes, p_escalate_role, now())
    on conflict (event_key, role_id) do update set enabled = excluded.enabled, urgent = excluded.urgent,
      escalate_after_minutes = excluded.escalate_after_minutes, escalate_role_id = excluded.escalate_role_id, updated_at = now();
  perform public.audit_event('staff', 'alerts.rule_save', 'staff_role', p_role_id, 'success',
    jsonb_build_object('event', p_event, 'enabled', p_enabled, 'urgent', p_urgent, 'escalate', p_escalate_minutes));
end $$;
revoke all on function public.staff_notification_rule_save(text, uuid, boolean, boolean, integer, uuid) from public, anon;
grant execute on function public.staff_notification_rule_save(text, uuid, boolean, boolean, integer, uuid) to authenticated;

create or replace function public.staff_notification_override_save(p_event text, p_user_id uuid, p_enabled boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.staff_is_super_admin() then raise exception using errcode = '42501', message = 'super_admin_only'; end if;
  if p_enabled is null then delete from public.admin_notification_overrides where event_key = p_event and user_id = p_user_id;
  else insert into public.admin_notification_overrides (event_key, user_id, enabled) values (p_event, p_user_id, p_enabled)
    on conflict (event_key, user_id) do update set enabled = excluded.enabled; end if;
  perform public.audit_event('staff', 'alerts.override_save', 'staff', p_user_id, 'success', jsonb_build_object('event', p_event, 'enabled', p_enabled));
end $$;
revoke all on function public.staff_notification_override_save(text, uuid, boolean) from public, anon;
grant execute on function public.staff_notification_override_save(text, uuid, boolean) to authenticated;

-- Every 5 minutes: repeat unopened urgent alerts (max 3 times) and escalate unopened ones per the rules.
create or replace function public.admin_alerts_tick()
returns integer language plpgsql security definer set search_path = '' as $$
declare l record; v_count integer := 0;
begin
  for l in select * from public.admin_notification_log where opened_at is null and urgent and repeats < 3
           and sent_at < now() - make_interval(mins => 15 * (repeats + 1)) and sent_at > now() - interval '1 day' limit 100 loop
    update public.admin_notification_log set repeats = repeats + 1 where id = l.id;
    insert into public.member_push_queue (user_id, kind, title, body, url)
      values (l.user_id, 'admin_urgent', left('Reminder: ' || l.title, 140), coalesce('Still waiting · Ref ' || l.ref, 'Still waiting for someone to open it.'), l.url);
    v_count := v_count + 1;
  end loop;
  for l in select distinct on (g.event_key, g.resource_id) g.*, rule.escalate_role_id
           from public.admin_notification_log g
           join public.staff_role_assignments a on a.user_id = g.user_id
           join public.admin_notification_rules rule on rule.role_id = a.role_id and rule.event_key = g.event_key
           where not g.escalated and g.resource_id is not null and rule.escalate_after_minutes is not null and rule.escalate_role_id is not null
             and g.sent_at < now() - make_interval(mins => rule.escalate_after_minutes) and g.sent_at > now() - interval '7 days'
             and not exists (select 1 from public.admin_notification_log x where x.event_key = g.event_key and x.resource_id = g.resource_id and x.opened_at is not null)
           limit 50 loop
    update public.admin_notification_log set escalated = true where event_key = l.event_key and resource_id = l.resource_id;
    insert into public.notifications (user_id, kind, title, body, url, resource_type, resource_id)
      select a.user_id, 'admin_urgent', left('Escalated: ' || l.title, 140), 'Nobody has opened this yet' || coalesce(' · Ref ' || l.ref, ''), l.url, l.resource_type, l.resource_id
      from public.staff_role_assignments a join public.staff_profiles s on s.user_id = a.user_id and s.is_active
      join public.profiles pr on pr.user_id = a.user_id and pr.deleted_at is null where a.role_id = l.escalate_role_id;
    insert into public.member_push_queue (user_id, kind, title, body, url)
      select a.user_id, 'admin_urgent', left('Escalated: ' || l.title, 140), 'Nobody has opened this yet' || coalesce(' · Ref ' || l.ref, ''), l.url
      from public.staff_role_assignments a join public.staff_profiles s on s.user_id = a.user_id and s.is_active where a.role_id = l.escalate_role_id;
    v_count := v_count + 1;
  end loop;
  return v_count;
end $$;
revoke all on function public.admin_alerts_tick() from public, anon, authenticated;

-- Ticket marked urgent → urgent alert.
create or replace function public.support_urgent_alert()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.priority = 'urgent' and old.priority is distinct from 'urgent' then
    perform public.staff_notify('ticket.urgent', 'Urgent ticket ' || new.reference, left(new.subject, 140), '/admin/support/' || new.id, new.reference, 'support_ticket', new.id, null, true);
  end if;
  return new;
exception when others then return new;
end $$;
revoke all on function public.support_urgent_alert() from public, anon, authenticated;
drop trigger if exists support_urgent_alert on public.support_tickets;
create trigger support_urgent_alert after update of priority on public.support_tickets for each row execute function public.support_urgent_alert();

------------------------------------------------------------------------------
-- 10. Roles: Admin, Moderator and Finance join the existing ones
------------------------------------------------------------------------------
insert into public.staff_roles (name, description)
select v.name, v.description from (values
  ('Admin', 'Runs the whole admin except roles and danger zone'),
  ('Moderator', 'Reviews reports, Village Square and comments'),
  ('Finance', 'Listing prices, payments, receipts and revenue')) v(name, description)
where not exists (select 1 from public.staff_roles r where r.name = v.name);
insert into public.staff_role_capabilities (role_id, capability)
select r.id, c.cap from public.staff_roles r join (values
  ('Admin', 'admin.access'), ('Moderator', 'moderation.review'), ('Moderator', 'business.review'),
  ('Finance', 'order.manage'), ('Finance', 'audit.read')) c(role, cap) on c.role = r.name
where exists (select 1 from public.capabilities k where k.key = c.cap)
on conflict do nothing;
insert into public.admin_notification_rules (event_key, role_id, enabled, urgent)
select e.key, r.id, true, false from public.admin_notification_events e join public.staff_roles r on (
  (r.name = 'Admin' and e.key <> 'system.test') or (r.name = 'Finance' and e.key in ('listing.payment', 'listing.expiring'))
  or (r.name = 'Moderator' and e.key like 'report.%'))
on conflict do nothing;

------------------------------------------------------------------------------
-- 11. Schedules
------------------------------------------------------------------------------
create or replace function public.itan_stories_tick()
returns integer language sql security definer set search_path = '' as $$
  with done as (update public.itan_stories set status = 'published', published_at = coalesce(publish_at, now()), updated_at = now()
    where status = 'scheduled' and publish_at <= now() returning 1) select count(*)::int from done;
$$;
revoke all on function public.itan_stories_tick() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname in ('epe-listing-orders-tick', 'epe-admin-alerts-tick');
    perform cron.schedule('epe-listing-orders-tick', '*/10 * * * *', 'select public.listing_orders_tick(); select public.itan_stories_tick();');
    perform cron.schedule('epe-admin-alerts-tick', '*/5 * * * *', 'select public.admin_alerts_tick();');
  end if;
end $$;

-- Finance hears about every recorded payment.
create or replace function public.listing_payment_alert()
returns trigger language plpgsql security definer set search_path = '' as $$
declare o public.listing_orders;
begin
  select * into o from public.listing_orders where id = new.order_id;
  perform public.staff_notify('listing.payment', 'Payment recorded · ' || o.reference,
    to_char(new.amount_kobo / 100.0, 'FM999,999,999,990.00') || ' NGN by ' || replace(new.method, '_', ' ') || ' · receipt ' || new.receipt_no,
    '/admin/business?id=' || o.business_id, o.reference, 'business', o.business_id);
  return new;
exception when others then return new;
end $$;
revoke all on function public.listing_payment_alert() from public, anon, authenticated;
drop trigger if exists listing_payment_alert on public.listing_order_payments;
create trigger listing_payment_alert after insert on public.listing_order_payments for each row execute function public.listing_payment_alert();
