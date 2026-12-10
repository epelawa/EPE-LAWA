-- Epe Division gazetteer (owner brief T145: "add the 1-4"):
-- 1. database tables for places (settlements, facilities, landmarks), with a
--    PostGIS point where the extension exists (Supabase) and plain latitude /
--    longitude everywhere else (local PGlite tests);
-- 2. staff review, correction, merge, publish and location-confirm tools;
-- 3. dataset import (GIS FeatureServer, GRID3, GeoJSON, CSV) with the source
--    lineage the knowledge bank asks for (provider, title, URL, licence,
--    retrieval date, CRS, limitations), and nearest-facility search;
-- 4. role-based access: two new capabilities in the existing staff roles.
-- The Map AI reads published places with the service role only.
-- The gazetteer is reference data (like Itan towns and categories), so the
-- danger-zone "Delete all data" keeps it; every user reference is
-- "on delete set null", so deleting members never blocks on it.
begin;

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'postgis') then
    create schema if not exists extensions;
    create extension if not exists postgis with schema extensions;
  end if;
end;
$$;

-- 4 ─ capabilities ───────────────────────────────────────────────────────────
insert into public.capabilities(key, description) values
  ('map.places.manage', 'Review, correct, merge, confirm and publish map places (Epe gazetteer)'),
  ('map.places.import', 'Import map datasets (GIS, GRID3, GeoJSON, CSV) and export the gazetteer')
on conflict (key) do nothing;

-- Roles that already hold every map permission get the new ones; Community
-- manager (map suggestions) may review places but not import datasets.
insert into public.staff_role_capabilities(role_id, capability)
  select r.id, c.cap from public.staff_roles r
  cross join (values ('map.places.manage'), ('map.places.import')) c(cap)
  where exists (select 1 from public.staff_role_capabilities rc where rc.role_id = r.id and rc.capability = 'admin.access')
on conflict do nothing;
insert into public.staff_role_capabilities(role_id, capability)
  select r.id, 'map.places.manage' from public.staff_roles r where lower(r.name) = 'community manager'
on conflict do nothing;

-- 3 ─ import batches (source lineage) ────────────────────────────────────────
create table if not exists public.gazetteer_import_batches (
  id uuid primary key default gen_random_uuid(),
  source_kind text not null,
  provider text not null,
  dataset_title text not null,
  source_url text,
  licence text,
  retrieved_on date not null default ((now() at time zone 'Africa/Lagos')::date),
  coverage text,
  crs text not null default 'EPSG:4326',
  limitations text,
  verification_status text not null default 'MAPPED_SECONDARY',
  row_count integer not null default 0,
  added integer not null default 0,
  updated integer not null default 0,
  skipped integer not null default 0,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint gazetteer_batch_kind check (source_kind in ('knowledge_bank', 'geojson', 'csv', 'arcgis', 'json')),
  constraint gazetteer_batch_provider check (char_length(btrim(provider)) between 2 and 200),
  constraint gazetteer_batch_title check (char_length(btrim(dataset_title)) between 2 and 300),
  constraint gazetteer_batch_url check (source_url is null or source_url ~ '^https://[^[:space:]]+$'),
  constraint gazetteer_batch_licence check (licence is null or char_length(licence) <= 300),
  constraint gazetteer_batch_coverage check (coverage is null or char_length(coverage) <= 300),
  constraint gazetteer_batch_crs check (crs in ('EPSG:4326', 'CRS84')),
  constraint gazetteer_batch_limits check (limitations is null or char_length(limitations) <= 1200),
  constraint gazetteer_batch_status check (verification_status in ('VERIFIED_OFFICIAL', 'VERIFIED_MULTIPLE', 'MAPPED_SECONDARY', 'COMMUNITY_SUBMITTED', 'UNVERIFIED')),
  constraint gazetteer_batch_counts check (row_count >= 0 and added >= 0 and updated >= 0 and skipped >= 0)
);
create index if not exists gazetteer_import_batches_created_by_idx on public.gazetteer_import_batches(created_by);
create index if not exists gazetteer_import_batches_recent_idx on public.gazetteer_import_batches(created_at desc);

-- 1 ─ places ─────────────────────────────────────────────────────────────────
create table if not exists public.gazetteer_places (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  aliases text[] not null default '{}',
  kind text not null default 'settlement',
  category text,
  traditional_district text,
  lga text not null default 'Epe',
  lcda text,
  ward text,
  parent_id uuid references public.gazetteer_places(id) on delete set null,
  address text,
  description text,
  phone text,
  website text,
  latitude numeric(9,6),
  longitude numeric(9,6),
  location_source text,
  location_note text,
  location_confirmed boolean not null default false,
  located_at timestamptz,
  verification_status text not null default 'UNVERIFIED',
  published boolean not null default false,
  source_ids text[] not null default '{}',
  source_note text,
  source_url text,
  notes text,
  external_id text unique,
  batch_id uuid references public.gazetteer_import_batches(id) on delete set null,
  merged_into uuid references public.gazetteer_places(id) on delete set null,
  last_verified_at timestamptz,
  verified_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint gazetteer_slug check (slug ~ '^[a-z0-9][a-z0-9-]{1,118}$'),
  constraint gazetteer_name check (char_length(btrim(name)) between 2 and 160),
  constraint gazetteer_aliases check (cardinality(aliases) <= 30),
  constraint gazetteer_kind check (kind in ('settlement', 'facility', 'landmark', 'road', 'admin_area')),
  constraint gazetteer_category check (category is null or category in ('health', 'police', 'fire', 'school', 'market', 'government', 'worship', 'transport', 'bank', 'tourism', 'other')),
  constraint gazetteer_district check (traditional_district is null or traditional_district in ('Epe District', 'Eredo District', 'Ejinrin District', 'Agbowa District')),
  constraint gazetteer_lga check (char_length(btrim(lga)) between 2 and 80),
  constraint gazetteer_lcda check (lcda is null or char_length(lcda) <= 80),
  constraint gazetteer_ward check (ward is null or char_length(ward) <= 120),
  constraint gazetteer_address check (address is null or char_length(address) <= 300),
  constraint gazetteer_description check (description is null or char_length(description) <= 2000),
  constraint gazetteer_phone check (phone is null or phone ~ '^\+?[0-9][0-9 ()-]{5,24}$'),
  constraint gazetteer_website check (website is null or website ~ '^https://[^[:space:]]+$'),
  constraint gazetteer_coords_pair check ((latitude is null) = (longitude is null)),
  -- Epe Division and its edges (the same box the Map AI and map corrections use).
  constraint gazetteer_epe_bounds check (latitude is null or (latitude between 6.4 and 6.76 and longitude between 3.6 and 4.37)),
  constraint gazetteer_location_source check (location_source is null or location_source in ('knowledge_bank', 'staff', 'openstreetmap', 'import')),
  constraint gazetteer_location_state check ((latitude is null and location_source is null and not location_confirmed) or (latitude is not null and location_source is not null)),
  constraint gazetteer_location_note check (location_note is null or char_length(location_note) <= 300),
  constraint gazetteer_status check (verification_status in ('VERIFIED_OFFICIAL', 'VERIFIED_MULTIPLE', 'MAPPED_SECONDARY', 'COMMUNITY_SUBMITTED', 'UNVERIFIED', 'DISPUTED', 'RETIRED')),
  constraint gazetteer_retired_hidden check (verification_status <> 'RETIRED' or not published),
  constraint gazetteer_merged_hidden check (merged_into is null or (not published and merged_into <> id)),
  constraint gazetteer_sources check (cardinality(source_ids) <= 20),
  constraint gazetteer_source_note check (source_note is null or char_length(source_note) <= 1200),
  constraint gazetteer_source_url check (source_url is null or source_url ~ '^https://[^[:space:]]+$'),
  constraint gazetteer_notes check (notes is null or char_length(notes) <= 2000),
  constraint gazetteer_external check (external_id is null or char_length(external_id) between 1 and 300)
);
create index if not exists gazetteer_places_public_idx on public.gazetteer_places(kind, category) where published and merged_into is null;
create index if not exists gazetteer_places_name_idx on public.gazetteer_places(lower(name));
create index if not exists gazetteer_places_queue_idx on public.gazetteer_places(published, verification_status, updated_at desc);
create index if not exists gazetteer_places_parent_idx on public.gazetteer_places(parent_id);
create index if not exists gazetteer_places_batch_idx on public.gazetteer_places(batch_id);
create index if not exists gazetteer_places_merged_idx on public.gazetteer_places(merged_into);
create index if not exists gazetteer_places_verified_by_idx on public.gazetteer_places(verified_by);
create index if not exists gazetteer_places_updated_by_idx on public.gazetteer_places(updated_by);

drop trigger if exists gazetteer_places_updated_at on public.gazetteer_places;
create trigger gazetteer_places_updated_at before update on public.gazetteer_places
  for each row execute function public.set_updated_at();

-- A geodesic point for spatial search, maintained by Postgres itself.
do $$
begin
  if exists (select 1 from pg_extension where extname = 'postgis') then
    execute 'alter table public.gazetteer_places add column if not exists location extensions.geography(Point, 4326)
      generated always as (case when latitude is null then null else
        extensions.st_setsrid(extensions.st_makepoint(longitude::double precision, latitude::double precision), 4326)::extensions.geography end) stored';
    execute 'create index if not exists gazetteer_places_location_idx on public.gazetteer_places using gist (location)';
  end if;
end;
$$;

alter table public.gazetteer_places enable row level security;
alter table public.gazetteer_import_batches enable row level security;
revoke all on public.gazetteer_places, public.gazetteer_import_batches from public, anon, authenticated;
grant select on public.gazetteer_places, public.gazetteer_import_batches to authenticated;
grant select on public.gazetteer_places, public.gazetteer_import_batches to service_role;
drop policy if exists gazetteer_places_staff_read on public.gazetteer_places;
create policy gazetteer_places_staff_read on public.gazetteer_places for select to authenticated
  using (public.has_capability('map.places.manage') or public.has_capability('map.places.import'));
drop policy if exists gazetteer_batches_staff_read on public.gazetteer_import_batches;
create policy gazetteer_batches_staff_read on public.gazetteer_import_batches for select to authenticated
  using (public.has_capability('map.places.manage') or public.has_capability('map.places.import'));
-- Every change goes through the functions below (capability checks + audit).

-- ─ helpers ──────────────────────────────────────────────────────────────────
create or replace function public.gazetteer_staff_check(p_capability text)
returns uuid language plpgsql stable security definer set search_path = '' as $$
declare v_actor uuid := auth.uid();
begin
  if v_actor is null or not exists (
    select 1 from auth.users u join public.staff_profiles p on p.user_id = u.id
    where u.id = v_actor and u.email_confirmed_at is not null and p.is_active
  ) then raise exception using errcode = '42501', message = 'active_verified_staff_required'; end if;
  if not public.has_capability(p_capability) then
    raise exception using errcode = '42501', message = 'map_places_permission_required';
  end if;
  return v_actor;
end; $$;
revoke all on function public.gazetteer_staff_check(text) from public, anon, authenticated;

create or replace function public.gazetteer_new_slug(p_name text)
returns text language plpgsql security definer set search_path = '' as $$
declare v_base text; v_slug text; v_n integer := 1;
begin
  v_base := btrim(regexp_replace(lower(coalesce(p_name, '')), '[^a-z0-9]+', '-', 'g'), '-');
  if char_length(v_base) < 2 then v_base := 'place'; end if;
  v_base := left(v_base, 100);
  v_slug := v_base;
  while exists (select 1 from public.gazetteer_places where slug = v_slug) loop
    v_n := v_n + 1;
    v_slug := v_base || '-' || v_n;
  end loop;
  return v_slug;
end; $$;
revoke all on function public.gazetteer_new_slug(text) from public, anon, authenticated;

create or replace function public.gazetteer_clean_aliases(p_value jsonb, p_name text)
returns text[] language sql immutable set search_path = '' as $$
  select coalesce(array_agg(distinct a order by a), '{}')
  from (
    select left(btrim(value), 80) a
    from jsonb_array_elements_text(case when jsonb_typeof(p_value) = 'array' then p_value else '[]'::jsonb end)
  ) x
  where char_length(a) between 2 and 80 and lower(a) <> lower(btrim(coalesce(p_name, '')));
$$;
revoke all on function public.gazetteer_clean_aliases(jsonb, text) from public, anon, authenticated;

create or replace function public.gazetteer_text(p_value jsonb, p_max integer)
returns text language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(p_value) = 'string' and char_length(btrim(p_value #>> '{}')) > 0
    then left(btrim(p_value #>> '{}'), p_max) end;
$$;
revoke all on function public.gazetteer_text(jsonb, integer) from public, anon, authenticated;

create or replace function public.gazetteer_number(p_value jsonb)
returns numeric language plpgsql immutable set search_path = '' as $$
begin
  if p_value is null or jsonb_typeof(p_value) = 'null' then return null; end if;
  if jsonb_typeof(p_value) = 'number' then return (p_value #>> '{}')::numeric; end if;
  if jsonb_typeof(p_value) = 'string' and btrim(p_value #>> '{}') ~ '^-?[0-9]+(\.[0-9]+)?$' then return btrim(p_value #>> '{}')::numeric; end if;
  return null;
end; $$;
revoke all on function public.gazetteer_number(jsonb) from public, anon, authenticated;

-- 2 ─ staff: create or correct one place ─────────────────────────────────────
create or replace function public.gazetteer_place_save(p_id uuid, p_place jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := public.gazetteer_staff_check('map.places.manage');
  v_before public.gazetteer_places%rowtype;
  v_name text := public.gazetteer_text(p_place->'name', 160);
  v_lat numeric := public.gazetteer_number(p_place->'latitude');
  v_lng numeric := public.gazetteer_number(p_place->'longitude');
  v_status text := coalesce(public.gazetteer_text(p_place->'verification_status', 40), 'UNVERIFIED');
  v_published boolean := coalesce((p_place->>'published')::boolean, false);
  v_moved boolean;
  v_id uuid;
begin
  if jsonb_typeof(p_place) <> 'object' or v_name is null or char_length(v_name) < 2 then
    raise exception using errcode = '22023', message = 'place_name_required';
  end if;
  if (v_lat is null) <> (v_lng is null) then raise exception using errcode = '22023', message = 'place_coordinates_pair'; end if;
  if v_status = 'RETIRED' then v_published := false; end if;
  if p_id is not null then
    select * into v_before from public.gazetteer_places where id = p_id for update;
    if not found then raise exception using errcode = 'P0002', message = 'place_not_found'; end if;
    if v_before.merged_into is not null then raise exception using errcode = '40001', message = 'place_merged'; end if;
  end if;
  v_moved := p_id is null and v_lat is not null
    or p_id is not null and (v_lat is distinct from v_before.latitude or v_lng is distinct from v_before.longitude);
  if p_id is null then
    insert into public.gazetteer_places(slug, name, aliases, kind, category, traditional_district, lga, lcda, ward, address, description,
      phone, website, latitude, longitude, location_source, location_confirmed, located_at, verification_status, published,
      source_note, source_url, notes, last_verified_at, verified_by, updated_by)
    values (public.gazetteer_new_slug(v_name), v_name, public.gazetteer_clean_aliases(p_place->'aliases', v_name),
      coalesce(public.gazetteer_text(p_place->'kind', 20), 'settlement'), public.gazetteer_text(p_place->'category', 20),
      public.gazetteer_text(p_place->'traditional_district', 40), coalesce(public.gazetteer_text(p_place->'lga', 80), 'Epe'),
      public.gazetteer_text(p_place->'lcda', 80), public.gazetteer_text(p_place->'ward', 120), public.gazetteer_text(p_place->'address', 300),
      public.gazetteer_text(p_place->'description', 2000), public.gazetteer_text(p_place->'phone', 25), public.gazetteer_text(p_place->'website', 500),
      v_lat, v_lng, case when v_lat is not null then 'staff' end, v_lat is not null, case when v_lat is not null then now() end,
      v_status, v_published, public.gazetteer_text(p_place->'source_note', 1200), public.gazetteer_text(p_place->'source_url', 500),
      public.gazetteer_text(p_place->'notes', 2000),
      case when v_status like 'VERIFIED%' then now() end, case when v_status like 'VERIFIED%' then v_actor end, v_actor)
    returning id into v_id;
  else
    update public.gazetteer_places set
      name = v_name,
      aliases = public.gazetteer_clean_aliases(p_place->'aliases', v_name),
      kind = coalesce(public.gazetteer_text(p_place->'kind', 20), kind),
      category = public.gazetteer_text(p_place->'category', 20),
      traditional_district = public.gazetteer_text(p_place->'traditional_district', 40),
      lga = coalesce(public.gazetteer_text(p_place->'lga', 80), lga),
      lcda = public.gazetteer_text(p_place->'lcda', 80),
      ward = public.gazetteer_text(p_place->'ward', 120),
      address = public.gazetteer_text(p_place->'address', 300),
      description = public.gazetteer_text(p_place->'description', 2000),
      phone = public.gazetteer_text(p_place->'phone', 25),
      website = public.gazetteer_text(p_place->'website', 500),
      latitude = v_lat,
      longitude = v_lng,
      -- A point typed by staff is a staff-confirmed point; an unchanged one keeps its origin.
      location_source = case when v_lat is null then null when v_moved then 'staff' else location_source end,
      location_confirmed = case when v_lat is null then false when v_moved then true else location_confirmed end,
      located_at = case when v_lat is null then null when v_moved then now() else located_at end,
      location_note = case when v_lat is null or v_moved then null else location_note end,
      verification_status = v_status,
      published = v_published,
      source_note = public.gazetteer_text(p_place->'source_note', 1200),
      source_url = public.gazetteer_text(p_place->'source_url', 500),
      notes = public.gazetteer_text(p_place->'notes', 2000),
      last_verified_at = case when v_status like 'VERIFIED%' and v_status is distinct from v_before.verification_status then now() else last_verified_at end,
      verified_by = case when v_status like 'VERIFIED%' and v_status is distinct from v_before.verification_status then v_actor else verified_by end,
      updated_by = v_actor
    where id = p_id returning id into v_id;
  end if;
  perform public.audit_event('staff', 'map.place_save', 'gazetteer_place', v_id, 'success',
    jsonb_build_object('created', p_id is null, 'name', v_name, 'published', v_published, 'status', v_status, 'moved', v_moved));
  return v_id;
end; $$;
revoke all on function public.gazetteer_place_save(uuid, jsonb) from public, anon;
grant execute on function public.gazetteer_place_save(uuid, jsonb) to authenticated;

-- 2 ─ staff: publish, hide, confirm or clear a location, retire, merge ───────
create or replace function public.gazetteer_place_review(p_id uuid, p_action text, p_target uuid default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := public.gazetteer_staff_check('map.places.manage');
  v_place public.gazetteer_places%rowtype;
  v_target public.gazetteer_places%rowtype;
begin
  if p_action not in ('publish', 'unpublish', 'confirm_location', 'clear_location', 'retire', 'merge') then
    raise exception using errcode = '22023', message = 'invalid_place_action';
  end if;
  select * into v_place from public.gazetteer_places where id = p_id for update;
  if not found then raise exception using errcode = 'P0002', message = 'place_not_found'; end if;
  if v_place.merged_into is not null then raise exception using errcode = '40001', message = 'place_merged'; end if;
  if p_action = 'publish' then
    if v_place.verification_status = 'RETIRED' then raise exception using errcode = '22023', message = 'place_retired'; end if;
    update public.gazetteer_places set published = true, updated_by = v_actor where id = p_id;
  elsif p_action = 'unpublish' then
    update public.gazetteer_places set published = false, updated_by = v_actor where id = p_id;
  elsif p_action = 'confirm_location' then
    if v_place.latitude is null then raise exception using errcode = '22023', message = 'place_has_no_location'; end if;
    update public.gazetteer_places set location_confirmed = true, updated_by = v_actor,
      last_verified_at = now(), verified_by = v_actor where id = p_id;
  elsif p_action = 'clear_location' then
    update public.gazetteer_places set latitude = null, longitude = null, location_source = null, location_confirmed = false,
      located_at = null, location_note = null, updated_by = v_actor where id = p_id;
  elsif p_action = 'retire' then
    update public.gazetteer_places set verification_status = 'RETIRED', published = false, updated_by = v_actor where id = p_id;
  else
    select * into v_target from public.gazetteer_places where id = p_target for update;
    if not found or v_target.id = v_place.id or v_target.merged_into is not null then
      raise exception using errcode = '22023', message = 'invalid_merge_target';
    end if;
    -- The duplicate's names become aliases of the kept place; its point fills a gap only.
    update public.gazetteer_places set
      aliases = (select coalesce(array_agg(distinct a order by a), '{}') from (
        select unnest(v_target.aliases || v_place.aliases || array[v_place.name]) a) x
        where lower(a) <> lower(v_target.name) and char_length(a) between 2 and 80),
      latitude = coalesce(latitude, v_place.latitude),
      longitude = coalesce(longitude, v_place.longitude),
      location_source = case when latitude is null then v_place.location_source else location_source end,
      location_confirmed = case when latitude is null then v_place.location_confirmed else location_confirmed end,
      located_at = case when latitude is null then v_place.located_at else located_at end,
      source_ids = (select coalesce(array_agg(distinct s), '{}') from unnest(v_target.source_ids || v_place.source_ids) s),
      updated_by = v_actor
    where id = v_target.id;
    update public.gazetteer_places set parent_id = v_target.id where parent_id = v_place.id;
    update public.gazetteer_places set merged_into = v_target.id, published = false, verification_status = 'RETIRED',
      updated_by = v_actor where id = v_place.id;
  end if;
  perform public.audit_event('staff', 'map.place_review', 'gazetteer_place', p_id, 'success',
    jsonb_build_object('action', p_action, 'target', p_target, 'name', v_place.name));
  return coalesce(v_target.id, p_id);
end; $$;
revoke all on function public.gazetteer_place_review(uuid, text, uuid) from public, anon;
grant execute on function public.gazetteer_place_review(uuid, text, uuid) to authenticated;

-- Staff "find missing locations": a map-search point, saved unconfirmed.
create or replace function public.gazetteer_place_locate(p_id uuid, p_latitude numeric, p_longitude numeric, p_note text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := public.gazetteer_staff_check('map.places.manage'); v_done boolean;
begin
  if p_latitude is null or p_longitude is null or p_latitude not between 6.4 and 6.76 or p_longitude not between 3.6 and 4.37 then
    raise exception using errcode = '22023', message = 'location_outside_epe_division';
  end if;
  update public.gazetteer_places set latitude = round(p_latitude, 6), longitude = round(p_longitude, 6), location_source = 'openstreetmap',
    location_confirmed = false, located_at = now(), location_note = left(btrim(coalesce(p_note, '')), 300), updated_by = v_actor
  where id = p_id and latitude is null and merged_into is null
  returning true into v_done;
  if coalesce(v_done, false) then
    perform public.audit_event('staff', 'map.place_locate', 'gazetteer_place', p_id, 'success', jsonb_build_object('source', 'openstreetmap'));
  end if;
  return coalesce(v_done, false);
end; $$;
revoke all on function public.gazetteer_place_locate(uuid, numeric, numeric, text) from public, anon;
grant execute on function public.gazetteer_place_locate(uuid, numeric, numeric, text) to authenticated;

-- A search that found nothing is noted, so the next "find missing locations"
-- run tries other places (editing or clearing the place clears the note).
create or replace function public.gazetteer_place_locate_miss(p_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := public.gazetteer_staff_check('map.places.manage'); v_done boolean;
begin
  update public.gazetteer_places set location_note = 'Not found on OpenStreetMap search', updated_by = v_actor
  where id = p_id and latitude is null and merged_into is null and location_note is null
  returning true into v_done;
  return coalesce(v_done, false);
end; $$;
revoke all on function public.gazetteer_place_locate_miss(uuid) from public, anon;
grant execute on function public.gazetteer_place_locate_miss(uuid) to authenticated;

-- The Map AI's own finds (service role only): a point it found for a place with
-- none, kept unconfirmed until staff check it. Never replaces an existing point.
create or replace function public.gazetteer_ai_location(p_slug text, p_latitude numeric, p_longitude numeric, p_note text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if p_latitude is null or p_longitude is null or p_latitude not between 6.4 and 6.76 or p_longitude not between 3.6 and 4.37 then return false; end if;
  update public.gazetteer_places set latitude = round(p_latitude, 6), longitude = round(p_longitude, 6), location_source = 'openstreetmap',
    location_confirmed = false, located_at = now(), location_note = left(btrim(coalesce(p_note, '')), 300)
  where slug = p_slug and latitude is null and merged_into is null and published
  returning id into v_id;
  if v_id is null then return false; end if;
  perform public.audit_event('system', 'map.place_ai_locate', 'gazetteer_place', v_id, 'success', jsonb_build_object('source', 'openstreetmap'));
  return true;
end; $$;
revoke all on function public.gazetteer_ai_location(text, numeric, numeric, text) from public, anon, authenticated;
grant execute on function public.gazetteer_ai_location(text, numeric, numeric, text) to service_role;

-- 3 ─ dataset import ─────────────────────────────────────────────────────────
-- Rows arrive already parsed (GeoJSON, CSV, ArcGIS query, knowledge-bank JSON)
-- in WGS84. An import never overwrites what staff wrote: it adds aliases and
-- fills empty fields. New places stay unpublished for review unless the
-- importer may also publish (map.places.manage) and asked for it.
create or replace function public.gazetteer_import(p_batch jsonb, p_rows jsonb, p_publish boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := public.gazetteer_staff_check('map.places.import');
  v_publish boolean := coalesce(p_publish, false) and public.has_capability('map.places.manage');
  v_status text := coalesce(public.gazetteer_text(p_batch->'verification_status', 40), 'MAPPED_SECONDARY');
  v_kind text := coalesce(public.gazetteer_text(p_batch->'kind', 20), 'settlement');
  v_category text := public.gazetteer_text(p_batch->'category', 20);
  v_provider text := public.gazetteer_text(p_batch->'provider', 200);
  v_title text := public.gazetteer_text(p_batch->'dataset_title', 300);
  v_url text := public.gazetteer_text(p_batch->'source_url', 500);
  v_batch uuid;
  v_row jsonb;
  v_name text; v_lat numeric; v_lng numeric; v_ext text; v_aliases text[]; v_row_kind text; v_row_category text;
  v_match public.gazetteer_places%rowtype;
  v_added integer := 0; v_updated integer := 0; v_skipped integer := 0; v_outside integer := 0; v_total integer;
begin
  if jsonb_typeof(p_batch) <> 'object' or jsonb_typeof(p_rows) <> 'array' then raise exception using errcode = '22023', message = 'invalid_import'; end if;
  v_total := jsonb_array_length(p_rows);
  if v_total = 0 or v_total > 3000 then raise exception using errcode = '22023', message = 'import_row_count'; end if;
  if v_status like 'VERIFIED%' and not public.has_capability('map.places.manage') then
    raise exception using errcode = '42501', message = 'verified_import_needs_manage';
  end if;
  insert into public.gazetteer_import_batches(source_kind, provider, dataset_title, source_url, licence, retrieved_on, coverage, crs, limitations,
    verification_status, row_count, created_by)
  values (coalesce(public.gazetteer_text(p_batch->'source_kind', 20), 'json'), v_provider, v_title, v_url,
    public.gazetteer_text(p_batch->'licence', 300), coalesce((public.gazetteer_text(p_batch->'retrieved_on', 10))::date, (now() at time zone 'Africa/Lagos')::date),
    public.gazetteer_text(p_batch->'coverage', 300), coalesce(public.gazetteer_text(p_batch->'crs', 20), 'EPSG:4326'),
    public.gazetteer_text(p_batch->'limitations', 1200), v_status, v_total, v_actor)
  returning id into v_batch;

  for v_row in select value from jsonb_array_elements(p_rows) loop
    v_name := public.gazetteer_text(v_row->'name', 160);
    v_lat := public.gazetteer_number(v_row->'latitude');
    v_lng := public.gazetteer_number(v_row->'longitude');
    v_ext := public.gazetteer_text(v_row->'external_id', 300);
    v_row_kind := coalesce(public.gazetteer_text(v_row->'kind', 20), v_kind);
    v_row_category := case when v_row ? 'category' then public.gazetteer_text(v_row->'category', 20) when v_row_kind = v_kind then v_category end;
    if v_name is null or char_length(v_name) < 2 or v_row_kind not in ('settlement', 'facility', 'landmark', 'road', 'admin_area')
       or (v_row_category is not null and v_row_category not in ('health', 'police', 'fire', 'school', 'market', 'government', 'worship', 'transport', 'bank', 'tourism', 'other')) then
      v_skipped := v_skipped + 1; continue;
    end if;
    if (v_lat is null) <> (v_lng is null) then v_lat := null; v_lng := null; end if;
    if v_lat is not null and not (v_lat between 6.4 and 6.76 and v_lng between 3.6 and 4.37) then
      v_outside := v_outside + 1; continue;
    end if;
    v_lat := round(v_lat, 6); v_lng := round(v_lng, 6);
    v_aliases := public.gazetteer_clean_aliases(v_row->'aliases', v_name);
    v_match := null;
    if v_ext is not null then
      select * into v_match from public.gazetteer_places where external_id = v_ext for update;
    end if;
    if v_match.id is null then
      -- Same name (or alias) and kind, and not far apart when both have a point.
      select g.* into v_match from public.gazetteer_places g
      where g.merged_into is null and g.kind = v_row_kind
        and (lower(g.name) = lower(v_name) or lower(v_name) = any (select lower(a) from unnest(g.aliases) a))
        and (g.latitude is null or v_lat is null
             or abs(g.latitude - v_lat) < 0.01 and abs(g.longitude - v_lng) < 0.01)
      order by g.published desc, g.created_at
      limit 1 for update;
    end if;
    if v_match.id is not null then
      update public.gazetteer_places set
        aliases = (select coalesce(array_agg(distinct a order by a), '{}') from unnest(v_match.aliases || v_aliases) a where lower(a) <> lower(v_match.name)),
        latitude = coalesce(latitude, v_lat),
        longitude = coalesce(longitude, v_lng),
        location_source = case when latitude is null and v_lat is not null then 'import' else location_source end,
        located_at = case when latitude is null and v_lat is not null then now() else located_at end,
        location_note = case when latitude is null and v_lat is not null then left(v_provider || ': ' || v_title, 300) else location_note end,
        category = coalesce(category, v_row_category),
        address = coalesce(address, public.gazetteer_text(v_row->'address', 300)),
        phone = coalesce(phone, case when public.gazetteer_text(v_row->'phone', 25) ~ '^\+?[0-9][0-9 ()-]{5,24}$' then public.gazetteer_text(v_row->'phone', 25) end),
        website = coalesce(website, case when public.gazetteer_text(v_row->'website', 500) ~ '^https://[^[:space:]]+$' then public.gazetteer_text(v_row->'website', 500) end),
        traditional_district = coalesce(traditional_district, case when public.gazetteer_text(v_row->'traditional_district', 40) in ('Epe District', 'Eredo District', 'Ejinrin District', 'Agbowa District') then public.gazetteer_text(v_row->'traditional_district', 40) end),
        external_id = coalesce(external_id, case when not exists (select 1 from public.gazetteer_places e where e.external_id = v_ext) then v_ext end),
        updated_by = v_actor
      where id = v_match.id
        and (latitude is null and v_lat is not null
          or not (v_aliases <@ aliases)
          or category is null and v_row_category is not null
          or external_id is null and v_ext is not null
          or address is null and public.gazetteer_text(v_row->'address', 300) is not null);
      if found then v_updated := v_updated + 1; else v_skipped := v_skipped + 1; end if;
    else
      insert into public.gazetteer_places(slug, name, aliases, kind, category, traditional_district, lga, address, description, phone, website,
        latitude, longitude, location_source, located_at, location_note, verification_status, published, source_ids, source_note, source_url,
        notes, external_id, batch_id, updated_by)
      values (public.gazetteer_new_slug(v_name), v_name, v_aliases, v_row_kind, v_row_category,
        case when public.gazetteer_text(v_row->'traditional_district', 40) in ('Epe District', 'Eredo District', 'Ejinrin District', 'Agbowa District') then public.gazetteer_text(v_row->'traditional_district', 40) end,
        coalesce(public.gazetteer_text(v_row->'lga', 80), 'Epe'), public.gazetteer_text(v_row->'address', 300), public.gazetteer_text(v_row->'description', 2000),
        case when public.gazetteer_text(v_row->'phone', 25) ~ '^\+?[0-9][0-9 ()-]{5,24}$' then public.gazetteer_text(v_row->'phone', 25) end,
        case when public.gazetteer_text(v_row->'website', 500) ~ '^https://[^[:space:]]+$' then public.gazetteer_text(v_row->'website', 500) end,
        v_lat, v_lng, case when v_lat is not null then 'import' end, case when v_lat is not null then now() end,
        case when v_lat is not null then left(v_provider || ': ' || v_title, 300) end,
        v_status, v_publish,
        (select coalesce(array_agg(left(y.s, 20)), '{}') from (select s from jsonb_array_elements_text(case when jsonb_typeof(v_row->'source_ids') = 'array' then v_row->'source_ids' else '[]'::jsonb end) s limit 20) y),
        left(v_provider || ' — ' || v_title, 1200), v_url, public.gazetteer_text(v_row->'notes', 2000), v_ext, v_batch, v_actor);
      v_added := v_added + 1;
    end if;
  end loop;

  update public.gazetteer_import_batches set added = v_added, updated = v_updated, skipped = v_skipped + v_outside where id = v_batch;
  perform public.audit_event('staff', 'map.places_import', 'gazetteer_import_batch', v_batch, 'success',
    jsonb_build_object('added', v_added, 'updated', v_updated, 'skipped', v_skipped, 'outside', v_outside, 'published', v_publish, 'provider', v_provider));
  return jsonb_build_object('batch_id', v_batch, 'added', v_added, 'updated', v_updated, 'skipped', v_skipped, 'outside', v_outside, 'published', v_publish);
end; $$;
revoke all on function public.gazetteer_import(jsonb, jsonb, boolean) from public, anon;
grant execute on function public.gazetteer_import(jsonb, jsonb, boolean) to authenticated;

-- Counts by verification status, geography and category (quality gate 10).
create or replace function public.gazetteer_stats()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not (public.has_capability('map.places.manage') or public.has_capability('map.places.import')) then
    raise exception using errcode = '42501', message = 'map_places_permission_required';
  end if;
  return jsonb_build_object(
    'total', (select count(*) from public.gazetteer_places where merged_into is null),
    'published', (select count(*) from public.gazetteer_places where published),
    'located', (select count(*) from public.gazetteer_places where merged_into is null and latitude is not null),
    'confirmed', (select count(*) from public.gazetteer_places where merged_into is null and location_confirmed),
    'found_by_search', (select count(*) from public.gazetteer_places where merged_into is null and location_source = 'openstreetmap' and not location_confirmed),
    'by_status', (select coalesce(jsonb_object_agg(verification_status, n), '{}') from (select verification_status, count(*) n from public.gazetteer_places where merged_into is null group by 1) x),
    'by_kind', (select coalesce(jsonb_object_agg(kind, n), '{}') from (select kind, count(*) n from public.gazetteer_places where merged_into is null group by 1) x),
    'by_category', (select coalesce(jsonb_object_agg(coalesce(category, 'none'), n), '{}') from (select category, count(*) n from public.gazetteer_places where merged_into is null group by 1) x),
    'by_district', (select coalesce(jsonb_object_agg(coalesce(traditional_district, 'none'), n), '{}') from (select traditional_district, count(*) n from public.gazetteer_places where merged_into is null group by 1) x),
    'spatial', exists (select 1 from pg_catalog.pg_attribute where attrelid = 'public.gazetteer_places'::pg_catalog.regclass and attname = 'location' and not attisdropped)
  );
end; $$;
revoke all on function public.gazetteer_stats() from public, anon;
grant execute on function public.gazetteer_stats() to authenticated;

-- Nearest published places with a point (PostGIS geodesic distance where the
-- extension exists, the haversine formula otherwise). Straight-line distance:
-- callers must say so, never present it as road distance or travel time.
create or replace function public.gazetteer_nearby(p_latitude double precision, p_longitude double precision,
  p_category text default null, p_kind text default null, p_radius_km double precision default 10, p_limit integer default 5)
returns table(slug text, name text, kind text, category text, traditional_district text, latitude double precision, longitude double precision,
  distance_km double precision, location_confirmed boolean, location_source text, verification_status text)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_radius double precision := least(greatest(coalesce(p_radius_km, 10), 0.1), 60);
  v_limit integer := least(greatest(coalesce(p_limit, 5), 1), 20);
begin
  if p_latitude is null or p_longitude is null or p_latitude not between -90 and 90 or p_longitude not between -180 and 180 then return; end if;
  if exists (select 1 from pg_catalog.pg_attribute where attrelid = 'public.gazetteer_places'::pg_catalog.regclass and attname = 'location' and not attisdropped) then
    return query execute
      'select g.slug, g.name, g.kind, g.category, g.traditional_district, g.latitude::double precision, g.longitude::double precision,
         extensions.st_distance(g.location, extensions.st_setsrid(extensions.st_makepoint($2, $1), 4326)::extensions.geography) / 1000.0,
         g.location_confirmed, g.location_source, g.verification_status
       from public.gazetteer_places g
       where g.published and g.merged_into is null and g.location is not null
         and ($3::text is null or g.category = $3) and ($4::text is null or g.kind = $4)
         and extensions.st_dwithin(g.location, extensions.st_setsrid(extensions.st_makepoint($2, $1), 4326)::extensions.geography, $5 * 1000)
       order by 8 limit $6'
      using p_latitude, p_longitude, p_category, p_kind, v_radius, v_limit;
  else
    return query
      select x.slug, x.name, x.kind, x.category, x.traditional_district, x.lat, x.lng, x.km, x.location_confirmed, x.location_source, x.verification_status
      from (
        select g.slug, g.name, g.kind, g.category, g.traditional_district, g.latitude::double precision lat, g.longitude::double precision lng,
          g.location_confirmed, g.location_source, g.verification_status,
          6371.0 * 2 * asin(sqrt(power(sin(radians(g.latitude::double precision - p_latitude) / 2), 2)
            + cos(radians(p_latitude)) * cos(radians(g.latitude::double precision)) * power(sin(radians(g.longitude::double precision - p_longitude) / 2), 2))) km
        from public.gazetteer_places g
        where g.published and g.merged_into is null and g.latitude is not null
          and (p_category is null or g.category = p_category) and (p_kind is null or g.kind = p_kind)
          and g.latitude between p_latitude - v_radius / 111.0 and p_latitude + v_radius / 111.0
      ) x
      where x.km <= v_radius
      order by x.km
      limit v_limit;
  end if;
end; $$;
revoke all on function public.gazetteer_nearby(double precision, double precision, text, text, double precision, integer) from public, anon, authenticated;
grant execute on function public.gazetteer_nearby(double precision, double precision, text, text, double precision, integer) to service_role;

commit;
