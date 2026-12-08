-- Cover photo details become optional.
-- A story's cover photo no longer needs alt text, a credit, a source page or a licence
-- link before it can be saved. Whatever is given is still checked: links must be safe
-- public HTTPS addresses and the lengths stay capped. A story without a cover still
-- carries no cover details at all. The article_versions check constraint and every
-- article RPC call this one function, so relaxing it here relaxes them together.
create or replace function public.news_cover_metadata_is_valid(
  p_cover_url text,
  p_cover_alt text,
  p_cover_credit text,
  p_cover_source_url text,
  p_cover_license_url text,
  p_cover_caption text
)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select case when p_cover_url is null then
    p_cover_alt is null and p_cover_credit is null and p_cover_source_url is null
    and p_cover_license_url is null and p_cover_caption is null
  else
    public.news_cover_url_is_safe(p_cover_url)
    and (p_cover_alt is null or pg_catalog.char_length(pg_catalog.btrim(p_cover_alt)) <= 500)
    and (p_cover_credit is null or pg_catalog.char_length(pg_catalog.btrim(p_cover_credit)) <= 300)
    and (p_cover_source_url is null or public.news_cover_url_is_safe(p_cover_source_url))
    and (p_cover_license_url is null or public.news_cover_url_is_safe(p_cover_license_url))
    and (p_cover_caption is null or pg_catalog.char_length(pg_catalog.btrim(p_cover_caption)) <= 500)
  end;
$$;
