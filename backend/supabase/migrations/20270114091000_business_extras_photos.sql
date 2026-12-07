-- Listing pages: approved photos only (uploaded or media-library), cover first,
-- each with its id so members can report it; plus the map pin and live period.
create or replace function public.business_profile_extras(p_slug text)
returns jsonb language sql stable security definer set search_path = '' as $function$
  with b as (
    select id, owner_user_id, latitude, longitude from public.businesses
    where slug = left(btrim(p_slug), 120) and status = 'published' and deleted_at is null
    limit 1
  )
  select case when not exists (select 1 from b) then null else jsonb_build_object(
    'photos', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'key', coalesce(p.image_key, m.object_key), 'alt', p.alt_text, 'cover', p.is_cover)
        order by p.is_cover desc, p.sort_order)
      from (select * from public.business_photos where business_id = (select id from b) and status = 'approved'
            order by is_cover desc, sort_order limit 12) p
      left join public.media_assets m on m.id = p.media_asset_id
      where coalesce(p.image_key, m.object_key) is not null
    ), '[]'::jsonb),
    'featured', exists (select 1 from public.business_featured f where f.business_id = (select id from b) and f.ends_at > now()),
    'claimed', (select owner_user_id is not null from b),
    'point', (select case when latitude is not null then jsonb_build_object('lat', latitude, 'lng', longitude) end from b)
  ) end;
$function$;
