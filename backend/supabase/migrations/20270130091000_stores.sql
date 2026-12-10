-- T135 G: Storefronts. A published business can open a store: products with
-- a photo, price, stock and category, shown in the Stores directory with
-- "Order on WhatsApp" / "Call". The store goes live once its monthly fee
-- (set by an admin) is paid to the EPE LAWA admins — only admins collect the
-- fee. Payment is manual: a bank transfer by default, and admins can also turn
-- on WhatsApp checkout and email checkout (the owner sends the order to the
-- admin, who replies with how to pay). An admin confirms every payment.
-- Shoppers pay the business directly: they check out a basket on WhatsApp or
-- by email to the seller — EPE LAWA never takes shoppers' money.
-- A store that is not renewed is paused, not deleted.
-- Everything goes through the functions below; the tables are not readable
-- directly.

create table if not exists public.stores (
  business_id uuid primary key references public.businesses(id) on delete cascade,
  status text not null default 'unpaid' check (status in ('unpaid', 'live', 'paused', 'suspended')),
  paid_until timestamptz,
  about text check (about is null or char_length(about) <= 1000),
  categories text[] not null default '{}' check (cardinality(categories) <= 20),
  suspended_reason text check (suspended_reason is null or char_length(suspended_reason) <= 300),
  reminded_for timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists stores_status_idx on public.stores (status, paid_until);
alter table public.stores enable row level security;
revoke all on table public.stores from public, anon, authenticated;
drop trigger if exists stores_set_updated_at on public.stores;
create trigger stores_set_updated_at before update on public.stores for each row execute function public.set_updated_at();

create table if not exists public.store_orders (
  id uuid primary key default gen_random_uuid(),
  reference text not null unique check (reference ~ '^ST-[A-Z0-9]{6}$'),
  business_id uuid not null references public.businesses(id) on delete cascade,
  user_id uuid references auth.users(id) on delete set null,
  months integer not null check (months between 1 and 12),
  amount_kobo bigint not null check (amount_kobo between 0 and 1000000000),
  method text not null check (method in ('manual', 'whatsapp', 'email')),
  status text not null default 'pending' check (status in ('pending', 'paid', 'cancelled')),
  payer_reference text check (payer_reference is null or char_length(payer_reference) <= 120),
  proof_key text check (proof_key is null or (proof_key ~ '^media/[A-Za-z0-9/_.-]+$' and char_length(proof_key) <= 300)),
  paid_at timestamptz,
  confirmed_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists store_orders_business_idx on public.store_orders (business_id, created_at desc);
create index if not exists store_orders_status_idx on public.store_orders (status, created_at desc);
create index if not exists store_orders_user_idx on public.store_orders (user_id);
create index if not exists store_orders_confirmed_by_idx on public.store_orders (confirmed_by);
alter table public.store_orders enable row level security;
revoke all on table public.store_orders from public, anon, authenticated;
drop trigger if exists store_orders_set_updated_at on public.store_orders;
create trigger store_orders_set_updated_at before update on public.store_orders for each row execute function public.set_updated_at();

alter table public.products add column if not exists photo_key text;
alter table public.products add column if not exists category text;
alter table public.products add column if not exists sort_order integer not null default 0;
alter table public.products add column if not exists hidden_by_staff boolean not null default false;
do $$ begin
  alter table public.products add constraint products_photo_key_format check (photo_key is null or (photo_key ~ '^media/[A-Za-z0-9/_.-]+$' and char_length(photo_key) <= 300));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.products add constraint products_category_length check (category is null or char_length(category) <= 60);
exception when duplicate_object then null; end $$;

-- Admin settings: fee and payment methods. Manual payment (bank transfer) is on
-- by default; WhatsApp and email checkout wait until an admin turns them on.
-- Bank details and the admin WhatsApp come from the listing settings.
insert into public.app_settings (key, value, is_public)
values ('store.config', '{"fee_kobo": 500000, "manual": true, "whatsapp": false, "email": false, "admin_email": "", "note": ""}'::jsonb, true)
on conflict (key) do nothing;

create or replace function public.store_config()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'fee_kobo', coalesce((c.value->>'fee_kobo')::bigint, 500000),
    'manual', coalesce((c.value->>'manual')::boolean, true),
    'whatsapp', coalesce((c.value->>'whatsapp')::boolean, false),
    'email', coalesce((c.value->>'email')::boolean, false),
    'note', coalesce(c.value->>'note', ''),
    'bank_details', (select b.value from public.app_settings b where b.key = 'listing.bank'),
    'admin_whatsapp', (select w.value #>> '{}' from public.app_settings w where w.key = 'listing.admin_whatsapp'),
    'admin_email', coalesce(nullif(c.value->>'admin_email', ''), 'hello@epelawa.com'))
  from (select coalesce((select value from public.app_settings where key = 'store.config'), '{}'::jsonb) as value) c;
$$;
revoke all on function public.store_config() from public;
grant execute on function public.store_config() to anon, authenticated;

-- The signed-in owner of a published business (raises otherwise).
create or replace function public.store_owned(p_business uuid)
returns public.businesses language plpgsql stable security definer set search_path = '' as $$
declare v public.businesses;
begin
  if auth.uid() is null then raise exception using errcode = '42501', message = 'not_signed_in'; end if;
  select * into v from public.businesses b where b.id = p_business and b.deleted_at is null;
  if v.id is null or v.owner_user_id is distinct from auth.uid() then raise exception using errcode = '42501', message = 'not_owner'; end if;
  if v.status <> 'published' then raise exception using errcode = '22023', message = 'business_not_live'; end if;
  return v;
end $$;
revoke all on function public.store_owned(uuid) from public, anon, authenticated;

create or replace function public.store_product_json(p public.products)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('id', p.id, 'name', p.name, 'description', p.description, 'price_kobo', p.price_kobo,
    'stock', p.stock, 'available', p.is_available and (p.stock is null or p.stock > 0), 'is_available', p.is_available,
    'photo_key', p.photo_key, 'category', p.category, 'sort_order', p.sort_order, 'hidden', p.hidden_by_staff, 'updated_at', p.updated_at);
$$;
revoke all on function public.store_product_json(public.products) from public, anon, authenticated;

------------------------------------------------------------------------------
-- Public: the Stores directory and a store's page.
------------------------------------------------------------------------------
create or replace function public.stores_list(p_search text default null, p_sort text default 'recent', p_limit integer default 60)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(row_json order by rn), '[]'::jsonb)
  from (
    select row_json, row_number() over (order by
        case when p_sort = 'products' then (row_json->>'products')::int end desc nulls last,
        case when p_sort = 'name' then lower(row_json->>'name') end asc nulls last,
        sort_time desc) as rn
    from (
      select jsonb_build_object('business_id', b.id, 'slug', b.slug, 'name', b.name, 'area', b.area, 'logo_key', b.logo_key,
        'about', s.about, 'categories', s.categories, 'whatsapp', b.whatsapp, 'phone', b.phone,
        'products', (select count(*) from public.products p where p.business_id = b.id and p.deleted_at is null and not p.hidden_by_staff),
        'from_kobo', (select min(p.price_kobo) from public.products p where p.business_id = b.id and p.deleted_at is null and not p.hidden_by_staff and p.is_available),
        'cover_key', (select p.photo_key from public.products p where p.business_id = b.id and p.deleted_at is null and not p.hidden_by_staff and p.photo_key is not null order by p.sort_order, p.created_at limit 1)
      ) as row_json,
      greatest(s.updated_at, coalesce((select max(p.updated_at) from public.products p where p.business_id = b.id), s.updated_at)) as sort_time
      from public.stores s join public.businesses b on b.id = s.business_id and b.deleted_at is null and b.status = 'published'
      where s.status = 'live' and s.paid_until > now()
        and (coalesce(btrim(p_search), '') = '' or b.name ilike '%' || btrim(p_search) || '%' or b.area ilike '%' || btrim(p_search) || '%'
             or exists (select 1 from public.products p where p.business_id = b.id and p.deleted_at is null and not p.hidden_by_staff and p.name ilike '%' || btrim(p_search) || '%')
             or exists (select 1 from unnest(s.categories) c where c ilike '%' || btrim(p_search) || '%'))
    ) base
  ) ranked
  where rn <= least(greatest(coalesce(p_limit, 60), 1), 200);
$$;
revoke all on function public.stores_list(text, text, integer) from public;
grant execute on function public.stores_list(text, text, integer) to anon, authenticated;

-- A store's page: live stores for everyone; the owner and staff also see it before it is live.
create or replace function public.store_page(p_slug text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  b public.businesses;
  s public.stores;
  v_owner boolean;
  v_staff boolean := public.has_capability('business.review') or public.has_capability('order.manage');
begin
  select * into b from public.businesses x where x.slug::text = p_slug and x.deleted_at is null and x.status = 'published';
  if b.id is null then return null; end if;
  select * into s from public.stores x where x.business_id = b.id;
  if s.business_id is null then return null; end if;
  v_owner := auth.uid() is not null and auth.uid() = b.owner_user_id;
  if not (s.status = 'live' and s.paid_until > now()) and not v_owner and not v_staff then return null; end if;
  return jsonb_build_object('business_id', b.id, 'slug', b.slug, 'name', b.name, 'area', b.area, 'address', b.address, 'logo_key', b.logo_key,
    'whatsapp', b.whatsapp, 'phone', b.phone, 'email', b.email, 'about', coalesce(s.about, b.description), 'categories', s.categories,
    'status', s.status, 'live', s.status = 'live' and s.paid_until > now(), 'mine', v_owner,
    'products', coalesce((select jsonb_agg(public.store_product_json(p) order by p.sort_order, p.created_at desc)
      from public.products p where p.business_id = b.id and p.deleted_at is null and (not p.hidden_by_staff or v_owner or v_staff)), '[]'::jsonb));
end $$;
revoke all on function public.store_page(text) from public;
grant execute on function public.store_page(text) to anon, authenticated;

------------------------------------------------------------------------------
-- Owners: open a store, edit it, products, pay the monthly fee.
------------------------------------------------------------------------------
create or replace function public.store_mine()
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('business_id', b.id, 'slug', b.slug, 'name', b.name, 'logo_key', b.logo_key,
      'store', case when s.business_id is null then null else jsonb_build_object('status', s.status, 'paid_until', s.paid_until,
        'live', s.status = 'live' and s.paid_until > now(), 'about', s.about, 'categories', s.categories, 'suspended_reason', s.suspended_reason) end,
      'products', (select count(*) from public.products p where p.business_id = b.id and p.deleted_at is null),
      'pending', (select jsonb_build_object('id', o.id, 'reference', o.reference, 'amount_kobo', o.amount_kobo, 'months', o.months, 'method', o.method,
          'payer_reference', o.payer_reference, 'created_at', o.created_at)
        from public.store_orders o where o.business_id = b.id and o.status = 'pending' order by o.created_at desc limit 1)
    ) order by b.name), '[]'::jsonb)
  from public.businesses b left join public.stores s on s.business_id = b.id
  where b.owner_user_id = auth.uid() and b.deleted_at is null and b.status = 'published';
$$;
revoke all on function public.store_mine() from public, anon;
grant execute on function public.store_mine() to authenticated;

create or replace function public.store_open(p_business uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.store_owned(p_business);
  insert into public.stores (business_id) values (p_business) on conflict do nothing;
end $$;
revoke all on function public.store_open(uuid) from public, anon;
grant execute on function public.store_open(uuid) to authenticated;

create or replace function public.store_update(p_business uuid, p_about text, p_categories text[])
returns void language plpgsql security definer set search_path = '' as $$
declare v_cats text[];
begin
  perform public.store_owned(p_business);
  select coalesce(array_agg(distinct left(btrim(c), 40)) filter (where btrim(c) <> ''), '{}') into v_cats from unnest(coalesce(p_categories, '{}')) c;
  if cardinality(v_cats) > 20 then raise exception using errcode = '22023', message = 'too_many_categories'; end if;
  update public.stores set about = nullif(left(btrim(coalesce(p_about, '')), 1000), ''), categories = v_cats where business_id = p_business;
  if not found then raise exception using errcode = '22023', message = 'no_store'; end if;
end $$;
revoke all on function public.store_update(uuid, text, text[]) from public, anon;
grant execute on function public.store_update(uuid, text, text[]) to authenticated;

create or replace function public.store_product_save(p_business uuid, p_product uuid, p_row jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_name text := btrim(coalesce(p_row->>'name', ''));
  v_price bigint;
  v_stock integer;
  v_photo text := nullif(btrim(coalesce(p_row->>'photo_key', '')), '');
  v_slug text;
  p public.products;
begin
  perform public.store_owned(p_business);
  if not exists (select 1 from public.stores s where s.business_id = p_business) then raise exception using errcode = '22023', message = 'no_store'; end if;
  if char_length(v_name) not between 1 and 160 then raise exception using errcode = '22023', message = 'invalid_name'; end if;
  begin
    v_price := (p_row->>'price_kobo')::bigint;
    v_stock := nullif(p_row->>'stock', '')::integer;
  exception when others then raise exception using errcode = '22023', message = 'invalid_price'; end;
  if v_price is null or v_price < 0 or v_price > 1000000000 then raise exception using errcode = '22023', message = 'invalid_price'; end if;
  if v_stock is not null and v_stock < 0 then raise exception using errcode = '22023', message = 'invalid_stock'; end if;
  if v_photo is not null and (v_photo !~ '^media/store/[A-Za-z0-9/_.-]+$' or char_length(v_photo) > 300) then raise exception using errcode = '22023', message = 'invalid_photo'; end if;
  if p_product is null then
    if (select count(*) from public.products x where x.business_id = p_business and x.deleted_at is null) >= 200 then
      raise exception using errcode = '22023', message = 'product_limit'; end if;
    v_slug := trim(both '-' from regexp_replace(lower(left(v_name, 60)), '[^a-z0-9]+', '-', 'g'));
    v_slug := coalesce(nullif(v_slug, ''), 'item') || '-' || lower(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));
    insert into public.products (business_id, slug, name, description, price_kobo, stock, is_available, photo_key, category, sort_order)
    values (p_business, v_slug, v_name, nullif(left(btrim(coalesce(p_row->>'description', '')), 4000), ''), v_price, v_stock,
      coalesce((p_row->>'is_available')::boolean, true), v_photo, nullif(left(btrim(coalesce(p_row->>'category', '')), 60), ''),
      coalesce((p_row->>'sort_order')::int, 0))
    returning * into p;
  else
    update public.products x set name = v_name, description = nullif(left(btrim(coalesce(p_row->>'description', '')), 4000), ''),
      price_kobo = v_price, stock = v_stock, is_available = coalesce((p_row->>'is_available')::boolean, x.is_available),
      photo_key = v_photo, category = nullif(left(btrim(coalesce(p_row->>'category', '')), 60), ''),
      sort_order = coalesce((p_row->>'sort_order')::int, x.sort_order)
    where x.id = p_product and x.business_id = p_business and x.deleted_at is null
    returning * into p;
    if p.id is null then raise exception using errcode = 'P0002', message = 'not_found'; end if;
  end if;
  return public.store_product_json(p);
end $$;
revoke all on function public.store_product_save(uuid, uuid, jsonb) from public, anon;
grant execute on function public.store_product_save(uuid, uuid, jsonb) to authenticated;

create or replace function public.store_product_delete(p_product uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_business uuid;
begin
  select business_id into v_business from public.products where id = p_product and deleted_at is null;
  if v_business is null then return; end if;
  perform public.store_owned(v_business);
  update public.products set deleted_at = now(), is_available = false where id = p_product;
end $$;
revoke all on function public.store_product_delete(uuid) from public, anon;
grant execute on function public.store_product_delete(uuid) to authenticated;

-- A new fee order (replaces an older unpaid one). The price is the admin's fee right now.
create or replace function public.store_order_create(p_business uuid, p_months integer, p_method text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_config jsonb := public.store_config();
  v_ref text;
  o public.store_orders;
begin
  perform public.store_owned(p_business);
  if not exists (select 1 from public.stores s where s.business_id = p_business) then raise exception using errcode = '22023', message = 'no_store'; end if;
  if exists (select 1 from public.stores s where s.business_id = p_business and s.status = 'suspended') then raise exception using errcode = '42501', message = 'store_suspended'; end if;
  if p_months is null or p_months not between 1 and 12 then raise exception using errcode = '22023', message = 'invalid_months'; end if;
  if p_method is null or p_method not in ('manual', 'whatsapp', 'email') or not coalesce((v_config->>p_method)::boolean, false) then
    raise exception using errcode = '22023', message = 'method_off'; end if;
  update public.store_orders set status = 'cancelled' where business_id = p_business and status = 'pending';
  loop
    v_ref := public.listing_new_code('ST-');
    exit when not exists (select 1 from public.store_orders where reference = v_ref);
  end loop;
  insert into public.store_orders (reference, business_id, user_id, months, amount_kobo, method)
  values (v_ref, p_business, auth.uid(), p_months, (v_config->>'fee_kobo')::bigint * p_months, p_method)
  returning * into o;
  return jsonb_build_object('id', o.id, 'reference', o.reference, 'amount_kobo', o.amount_kobo, 'months', o.months, 'method', o.method,
    'bank_details', v_config->'bank_details', 'admin_whatsapp', v_config->'admin_whatsapp', 'admin_email', v_config->'admin_email', 'note', v_config->'note');
end $$;
revoke all on function public.store_order_create(uuid, integer, text) from public, anon;
grant execute on function public.store_order_create(uuid, integer, text) to authenticated;

-- "I've paid": the transfer reference for the admin who confirms it.
create or replace function public.store_order_paid_note(p_order uuid, p_payer_reference text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_business uuid;
begin
  select business_id into v_business from public.store_orders where id = p_order and status = 'pending';
  if v_business is null then raise exception using errcode = 'P0002', message = 'not_found'; end if;
  perform public.store_owned(v_business);
  update public.store_orders set payer_reference = nullif(left(btrim(coalesce(p_payer_reference, '')), 120), '') where id = p_order;
end $$;
revoke all on function public.store_order_paid_note(uuid, text) from public, anon;
grant execute on function public.store_order_paid_note(uuid, text) to authenticated;

------------------------------------------------------------------------------
-- Paid: the store goes live (or gets more time). Only an admin confirms payments.
------------------------------------------------------------------------------
create or replace function public.store_order_settle(p_order uuid, p_actor uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  o public.store_orders;
  s public.stores;
begin
  select * into o from public.store_orders where id = p_order for update;
  if o.id is null then raise exception using errcode = 'P0002', message = 'not_found'; end if;
  if o.status = 'paid' then return jsonb_build_object('reference', o.reference, 'already', true); end if;
  update public.store_orders set status = 'paid', paid_at = now(), confirmed_by = p_actor
    where id = o.id;
  update public.stores set
      paid_until = greatest(coalesce(paid_until, now()), now()) + make_interval(months => o.months),
      status = case when status = 'suspended' then status else 'live' end,
      reminded_for = null
    where business_id = o.business_id
    returning * into s;
  if o.user_id is not null then
    perform public.member_notify(o.user_id, 'listing_status', 'Your store is live',
      'Payment ' || o.reference || ' received. Your store is open until ' || to_char(s.paid_until at time zone 'Africa/Lagos', 'FMDD Mon YYYY') || '.',
      '/my-store', 'store', o.business_id, false);
  end if;
  return jsonb_build_object('reference', o.reference, 'paid_until', s.paid_until, 'status', s.status);
end $$;
revoke all on function public.store_order_settle(uuid, uuid) from public, anon, authenticated;

------------------------------------------------------------------------------
-- Staff: fee and methods, confirm payments, pause/resume stores, hide products.
------------------------------------------------------------------------------
create or replace function public.staff_can_stores()
returns boolean language sql stable security definer set search_path = '' as $$
  select public.has_capability('business.review') or public.has_capability('order.manage');
$$;
revoke all on function public.staff_can_stores() from public, anon;
grant execute on function public.staff_can_stores() to authenticated;

create or replace function public.staff_store_overview()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.staff_can_stores() then raise exception using errcode = '42501', message = 'forbidden'; end if;
  return jsonb_build_object(
    'config', public.store_config(),
    'pending', coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'reference', o.reference, 'business_id', o.business_id, 'business', b.name,
        'amount_kobo', o.amount_kobo, 'months', o.months, 'method', o.method, 'payer_reference', o.payer_reference, 'created_at', o.created_at) order by o.created_at)
      from public.store_orders o join public.businesses b on b.id = o.business_id where o.status = 'pending'), '[]'::jsonb),
    'stores', coalesce((select jsonb_agg(jsonb_build_object('business_id', b.id, 'slug', b.slug, 'name', b.name, 'status', s.status,
        'paid_until', s.paid_until, 'live', s.status = 'live' and s.paid_until > now(), 'suspended_reason', s.suspended_reason,
        'products', (select count(*) from public.products p where p.business_id = b.id and p.deleted_at is null),
        'hidden', (select count(*) from public.products p where p.business_id = b.id and p.deleted_at is null and p.hidden_by_staff)) order by s.updated_at desc)
      from public.stores s join public.businesses b on b.id = s.business_id and b.deleted_at is null), '[]'::jsonb),
    'revenue_kobo', coalesce((select sum(amount_kobo) from public.store_orders where status = 'paid'
      and paid_at >= date_trunc('month', now() at time zone 'Africa/Lagos') at time zone 'Africa/Lagos'), 0));
end $$;
revoke all on function public.staff_store_overview() from public, anon;
grant execute on function public.staff_store_overview() to authenticated;

create or replace function public.staff_store_config_set(p_fee_kobo bigint, p_manual boolean, p_whatsapp boolean, p_email boolean, p_admin_email text, p_note text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_email text := lower(btrim(coalesce(p_admin_email, '')));
begin
  if not public.staff_can_stores() then raise exception using errcode = '42501', message = 'forbidden'; end if;
  if p_fee_kobo is null or p_fee_kobo < 0 or p_fee_kobo > 100000000 then raise exception using errcode = '22023', message = 'invalid_fee'; end if;
  if not (coalesce(p_manual, false) or coalesce(p_whatsapp, false) or coalesce(p_email, false)) then
    raise exception using errcode = '22023', message = 'no_payment_method'; end if;
  if v_email <> '' and (v_email !~ '^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]+$' or char_length(v_email) > 200) then
    raise exception using errcode = '22023', message = 'invalid_email'; end if;
  if coalesce(p_whatsapp, false) and coalesce((select w.value #>> '{}' from public.app_settings w where w.key = 'listing.admin_whatsapp'), '') = '' then
    raise exception using errcode = '22023', message = 'admin_whatsapp_missing'; end if;
  insert into public.app_settings (key, value, is_public, updated_at, updated_by)
  values ('store.config', jsonb_build_object('fee_kobo', p_fee_kobo, 'manual', coalesce(p_manual, false), 'whatsapp', coalesce(p_whatsapp, false),
    'email', coalesce(p_email, false), 'admin_email', v_email, 'note', left(btrim(coalesce(p_note, '')), 500)), true, now(), auth.uid())
  on conflict (key) do update set value = excluded.value, updated_at = now(), updated_by = auth.uid();
  perform public.audit_event('staff', 'settings.update', 'setting', null, 'success', jsonb_build_object('key', 'store.config', 'fee_kobo', p_fee_kobo));
  return public.store_config();
end $$;
revoke all on function public.staff_store_config_set(bigint, boolean, boolean, boolean, text, text) from public, anon;
grant execute on function public.staff_store_config_set(bigint, boolean, boolean, boolean, text, text) to authenticated;

create or replace function public.staff_store_order_decide(p_order uuid, p_confirm boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_result jsonb;
begin
  if not public.staff_can_stores() then raise exception using errcode = '42501', message = 'forbidden'; end if;
  if p_confirm then
    v_result := public.store_order_settle(p_order, auth.uid());
  else
    update public.store_orders set status = 'cancelled', confirmed_by = auth.uid() where id = p_order and status = 'pending';
    v_result := jsonb_build_object('cancelled', found);
  end if;
  perform public.audit_event('staff', case when p_confirm then 'store.payment_confirm' else 'store.payment_decline' end, 'store_order', p_order, 'success', '{}'::jsonb);
  return v_result;
end $$;
revoke all on function public.staff_store_order_decide(uuid, boolean) from public, anon;
grant execute on function public.staff_store_order_decide(uuid, boolean) to authenticated;

create or replace function public.staff_store_set(p_business uuid, p_action text, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare s public.stores;
begin
  if not public.staff_can_stores() then raise exception using errcode = '42501', message = 'forbidden'; end if;
  if p_action = 'suspend' then
    update public.stores set status = 'suspended', suspended_reason = nullif(left(btrim(coalesce(p_reason, '')), 300), '') where business_id = p_business returning * into s;
  elsif p_action = 'resume' then
    update public.stores set status = case when paid_until > now() then 'live' when paid_until is null then 'unpaid' else 'paused' end, suspended_reason = null where business_id = p_business returning * into s;
  elsif p_action = 'add_month' then
    update public.stores set paid_until = greatest(coalesce(paid_until, now()), now()) + interval '1 month',
      status = case when status = 'suspended' then status else 'live' end where business_id = p_business returning * into s;
  else
    raise exception using errcode = '22023', message = 'invalid_action';
  end if;
  if s.business_id is null then raise exception using errcode = 'P0002', message = 'not_found'; end if;
  perform public.audit_event('staff', 'store.' || p_action, 'business', p_business, 'success', jsonb_build_object('reason', p_reason));
end $$;
revoke all on function public.staff_store_set(uuid, text, text) from public, anon;
grant execute on function public.staff_store_set(uuid, text, text) to authenticated;

create or replace function public.staff_store_product_hide(p_product uuid, p_hidden boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.staff_can_stores() then raise exception using errcode = '42501', message = 'forbidden'; end if;
  update public.products set hidden_by_staff = coalesce(p_hidden, true) where id = p_product;
  perform public.audit_event('staff', case when p_hidden then 'store.product_hide' else 'store.product_show' end, 'product', p_product, 'success', '{}'::jsonb);
end $$;
revoke all on function public.staff_store_product_hide(uuid, boolean) from public, anon;
grant execute on function public.staff_store_product_hide(uuid, boolean) to authenticated;

------------------------------------------------------------------------------
-- Daily: pause stores whose month ran out; remind owners 3 days before.
------------------------------------------------------------------------------
create or replace function public.store_maintenance()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_paused integer := 0;
  v_reminded integer := 0;
  r record;
begin
  for r in
    update public.stores s set status = 'paused' where s.status = 'live' and s.paid_until <= now()
    returning s.business_id
  loop
    v_paused := v_paused + 1;
    perform public.member_notify(b.owner_user_id, 'listing_status', 'Your store is paused',
      b.name || '''s store month has ended. Pay the monthly fee to open it again; your products are kept.', '/my-store', 'store', b.id, true)
    from public.businesses b where b.id = r.business_id and b.owner_user_id is not null;
  end loop;
  for r in
    select s.business_id, s.paid_until, b.owner_user_id, b.name from public.stores s join public.businesses b on b.id = s.business_id
    where s.status = 'live' and s.paid_until > now() and s.paid_until <= now() + interval '3 days'
      and s.reminded_for is distinct from s.paid_until and b.owner_user_id is not null
  loop
    v_reminded := v_reminded + 1;
    update public.stores set reminded_for = r.paid_until where business_id = r.business_id;
    perform public.member_notify(r.owner_user_id, 'listing_status', 'Your store month ends soon',
      r.name || '''s store closes on ' || to_char(r.paid_until at time zone 'Africa/Lagos', 'FMDD Mon') || '. Open Your store to renew and stay open.',
      '/my-store', 'store', r.business_id, true);
  end loop;
  return jsonb_build_object('paused', v_paused, 'reminded', v_reminded);
end $$;
revoke all on function public.store_maintenance() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'epe-store-maintenance';
    -- 07:00 UTC = 08:00 West Africa Time.
    perform cron.schedule('epe-store-maintenance', '0 7 * * *', 'select public.store_maintenance()');
  end if;
end $$;

-- Danger zone "Delete all data" empties the store tables with the products.
do $$
declare
  v_def text := pg_get_functiondef('public.admin_danger_wipe_content(text)'::regprocedure);
  v_new text;
begin
  if position('public.store_orders' in v_def) > 0 then return; end if;
  v_new := replace(v_def, 'public.business_verifications, public.products, ', 'public.business_verifications, public.products, public.stores, public.store_orders, ');
  if v_new = v_def then raise exception 'admin_danger_wipe_content: expected text not found'; end if;
  execute v_new;
end $$;
