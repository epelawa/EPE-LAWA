-- Public queries filter active; column ACLs must permit the predicate as well
-- as the public projection. Existing RLS continues to hide drafts/expired rows.
grant select (active) on public.news_ticker to anon;
