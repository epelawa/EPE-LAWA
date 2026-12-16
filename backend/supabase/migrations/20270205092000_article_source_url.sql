-- A news story can link to the original report it is based on (2026-12-15 request).
--
-- Staff add the original outlet's URL (with automatic platform detection in the
-- editors); readers see a "Read the original" button at the bottom of the story,
-- on the website and in the app. Additive:
--   * article_versions.source_url (https-only, nullable),
--   * article_source_set() for staff to set it on the current version,
--   * published_articles re-wrapped to expose source_url of the published version
--     (the same retain-the-definition pattern the cover migration uses).
-- No existing function signature changes; existing callers keep working.

alter table public.article_versions
  add column if not exists source_url text,
  add constraint article_versions_source_url_https
    check (source_url is null or source_url ~ '^https://[^\s]+$');

create or replace function public.article_source_set(p_article_id uuid, p_source_url text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_source text := nullif(pg_catalog.btrim(coalesce(p_source_url, '')), '');
  v_version uuid;
begin
  perform public.require_capability('article.create');
  if v_source is not null and v_source !~ '^https://[^\s]+$' then
    raise exception using errcode = '22023', message = 'invalid_source_url';
  end if;
  select current_version_id into v_version from public.articles where id = p_article_id;
  if v_version is null then
    raise exception using errcode = 'P0002', message = 'article_not_found';
  end if;
  update public.article_versions
     set source_url = v_source, updated_at = now()
   where id = v_version and article_id = p_article_id;
  if not found then
    raise exception using errcode = 'P0002', message = 'article_draft_not_found';
  end if;
  perform public.audit_event(
    'staff', 'article.source_set', 'article', p_article_id, 'success',
    jsonb_build_object('has_source', v_source is not null)
  );
  return true;
end;
$$;

revoke all on function public.article_source_set(uuid, text) from public, anon;
grant execute on function public.article_source_set(uuid, text) to authenticated;

-- Retain the exact current view definition (including the cover columns) as a subquery,
-- then append the published version's source_url. CREATE OR REPLACE preserves the grants.
do $$
declare
  v_definition text;
begin
  if pg_catalog.to_regclass('public.published_articles') is null then
    raise exception 'article_source_view_precondition_failed: published_articles view missing';
  end if;
  v_definition := pg_catalog.regexp_replace(
    pg_catalog.pg_get_viewdef('public.published_articles'::regclass, true), ';[[:space:]]*$', ''
  );
  execute pg_catalog.format(
    $source_view$
      create or replace view public.published_articles with (security_invoker = true) as
      select published_base.*, source_version.source_url
      from (%s) as published_base
      join public.articles as source_article on source_article.id = published_base.id
      join public.article_versions as source_version
        on source_version.id = source_article.published_version_id
    $source_view$,
    v_definition
  );
end;
$$;

notify pgrst, 'reload schema';
