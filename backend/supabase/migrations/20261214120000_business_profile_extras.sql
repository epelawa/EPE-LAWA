-- One public read for the app's business profile: gallery photos, whether the
-- listing is featured right now, and whether an owner has claimed it.
-- Only published, non-deleted businesses; returns object keys (public R2
-- files) and booleans — never the owner's identity.
create or replace function public.business_profile_extras(p_slug text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with b as (
    select id, owner_user_id from public.businesses
    where slug = left(btrim(p_slug), 120) and status = 'published' and deleted_at is null
    limit 1
  )
  select case when not exists (select 1 from b) then null else jsonb_build_object(
    'photos', coalesce((
      select jsonb_agg(jsonb_build_object('key', m.object_key, 'alt', p.alt_text) order by p.sort_order)
      from (select * from public.business_photos where business_id = (select id from b) order by sort_order limit 12) p
      join public.media_assets m on m.id = p.media_asset_id
      where m.object_key is not null
    ), '[]'::jsonb),
    'featured', exists (select 1 from public.business_featured f where f.business_id = (select id from b) and f.ends_at > now()),
    'claimed', (select owner_user_id is not null from b)
  ) end;
$$;
revoke all on function public.business_profile_extras(text) from public;
grant execute on function public.business_profile_extras(text) to anon, authenticated;
