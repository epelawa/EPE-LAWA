-- News clean-up.
--
-- 1. Automatic: when a month ends, that month's news is deleted (articles,
--    every version, comments, likes, views, saves, correction reports). Only
--    the current month (West Africa Time) is kept. Runs every night at 00:10
--    WAT, so a missed night is caught up the next. Admin can switch it off
--    (app_settings 'news.retention' {"enabled": bool}, on by default).
-- 2. Pictures: cover pictures uploaded for those stories (our own storage,
--    media/covers/…) are queued in media_delete_queue and the website removes
--    them from Cloudflare R2 (the database can't reach R2). A picture still
--    used by a story that stays is never queued.
-- 3. "Delete all news" (Danger zone) now also queues every story picture.
--
-- ai_news_seen is kept (its article link just becomes empty), so the AI desk
-- never rewrites an old report again after its story was cleaned up.

create table if not exists public.media_delete_queue (
  id bigserial primary key,
  url text not null check (char_length(url) between 8 and 2000),
  reason text not null check (reason in ('news_retention', 'news_delete_all')),
  created_at timestamptz not null default now(),
  attempts integer not null default 0
);
create unique index if not exists media_delete_queue_url on public.media_delete_queue (url);
alter table public.media_delete_queue enable row level security;
revoke all on public.media_delete_queue from public, anon, authenticated;

create table if not exists public.news_retention_runs (
  id bigserial primary key,
  nonce text unique check (nonce is null or nonce ~ '^[a-f0-9]{64}$'),
  kind text not null check (kind in ('auto', 'manual', 'delete_all')),
  cutoff timestamptz,
  articles integer not null default 0,
  pictures_queued integer not null default 0,
  pictures_removed integer,
  created_at timestamptz not null default now(),
  consumed_at timestamptz
);
create index if not exists news_retention_runs_created on public.news_retention_runs (created_at desc);
alter table public.news_retention_runs enable row level security;
revoke all on public.news_retention_runs from public, anon, authenticated;

insert into public.app_settings (key, value, is_public) values ('news.retention', '{"enabled": true}'::jsonb, false)
on conflict (key) do nothing;

-- Start of the current month in Lagos time.
create or replace function public.news_month_start()
returns timestamptz language sql stable set search_path = '' as $$
  select (date_trunc('month', now() at time zone 'Africa/Lagos')) at time zone 'Africa/Lagos';
$$;

-- Deletes the given articles completely and queues their uploaded pictures.
-- Internal: callers check who may do this.
create or replace function public.news_delete_articles(p_ids uuid[], p_reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_urls text[];
  v_articles integer := 0;
  v_queued integer := 0;
begin
  if coalesce(cardinality(p_ids), 0) = 0 then return jsonb_build_object('articles', 0, 'pictures', 0); end if;
  select coalesce(array_agg(distinct v.cover_url), '{}') into v_urls
    from public.article_versions v where v.article_id = any (p_ids) and v.cover_url ~ '^https://';
  perform set_config('app.newsroom_article_delete', 'on', true);
  delete from public.comments where article_id = any (p_ids);
  delete from public.article_versions where article_id = any (p_ids);
  delete from public.articles where id = any (p_ids);
  get diagnostics v_articles = row_count;
  -- Only pictures no remaining story uses; the website keeps just our own uploads.
  insert into public.media_delete_queue (url, reason)
    select u, p_reason from unnest(v_urls) u
    where not exists (select 1 from public.article_versions v where v.cover_url = u)
  on conflict (url) do nothing;
  get diagnostics v_queued = row_count;
  return jsonb_build_object('articles', v_articles, 'pictures', v_queued);
end $$;
revoke all on function public.news_delete_articles(uuid[], text) from public, anon, authenticated;

-- The nightly job (and "Run clean-up now"): previous months' news goes.
create or replace function public.news_retention_run(p_kind text default 'auto')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_cutoff timestamptz := public.news_month_start();
  v_ids uuid[];
  v_result jsonb;
begin
  select coalesce(array_agg(a.id), '{}') into v_ids from (
    select a.id from public.articles a where coalesce(a.published_at, a.created_at) < v_cutoff limit 2000
  ) a;
  v_result := public.news_delete_articles(v_ids, 'news_retention');
  insert into public.news_retention_runs (kind, cutoff, articles, pictures_queued)
    values (case when p_kind = 'manual' then 'manual' else 'auto' end, v_cutoff, (v_result->>'articles')::integer, (v_result->>'pictures')::integer);
  if (v_result->>'articles')::integer > 0 then
    perform public.audit_event(case when p_kind = 'manual' then 'staff' else 'system' end, 'news.retention', 'site', null, 'success',
      v_result || jsonb_build_object('cutoff', v_cutoff));
  end if;
  return v_result || jsonb_build_object('cutoff', v_cutoff);
end $$;
revoke all on function public.news_retention_run(text) from public, anon, authenticated;

-- pg_cron entry point: clean up (when switched on), then ask the website to
-- remove the queued pictures from storage.
create or replace function public.news_retention_dispatch()
returns void language plpgsql security definer set search_path to 'public', 'extensions', 'pg_temp' as $$
declare
  v_on boolean;
  v_origin text;
  v_nonce text;
begin
  select coalesce((value->>'enabled')::boolean, true) into v_on from public.app_settings where key = 'news.retention';
  if coalesce(v_on, true) then perform public.news_retention_run('auto'); end if;
  delete from public.news_retention_runs where created_at < now() - interval '400 days';
  if not exists (select 1 from public.media_delete_queue) then return; end if;
  select site_origin into v_origin from public.push_schedule_settings where id = 1;
  v_origin := coalesce(nullif(v_origin, ''), 'https://epelawa.vercel.app');
  if v_origin !~ '^https://[a-z0-9.-]+$' then return; end if;
  v_nonce := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  insert into public.news_retention_runs (nonce, kind) values (v_nonce, 'auto');
  begin
    perform net.http_post(
      url := v_origin || '/api/cron/news-retention',
      body := jsonb_build_object('nonce', v_nonce),
      headers := '{"content-type":"application/json"}'::jsonb,
      timeout_milliseconds := 10000);
  exception when others then
    null; -- The queue waits for the next night or the admin button.
  end;
end $$;
revoke all on function public.news_retention_dispatch() from public, anon, authenticated;

-- The website proves the request came from the job above.
create or replace function public.news_retention_consume(p_nonce text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_found bigint;
begin
  if coalesce(auth.role(), '') <> 'service_role' then raise exception using errcode = '42501', message = 'forbidden'; end if;
  if p_nonce is null or p_nonce !~ '^[a-f0-9]{64}$' then return false; end if;
  update public.news_retention_runs set consumed_at = now()
    where nonce = p_nonce and consumed_at is null and created_at > now() - interval '15 minutes'
    returning id into v_found;
  return v_found is not null;
end $$;
revoke all on function public.news_retention_consume(text) from public, anon, authenticated;
grant execute on function public.news_retention_consume(text) to service_role;

-- The website's storage worker: take a batch, then report what was removed.
create or replace function public.media_delete_queue_take(p_limit integer default 200)
returns table (id bigint, url text) language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' then raise exception using errcode = '42501', message = 'forbidden'; end if;
  return query
    update public.media_delete_queue q set attempts = q.attempts + 1
    where q.id in (select x.id from public.media_delete_queue x order by x.id limit greatest(1, least(coalesce(p_limit, 200), 500)))
    returning q.id, q.url;
end $$;
revoke all on function public.media_delete_queue_take(integer) from public, anon, authenticated;
grant execute on function public.media_delete_queue_take(integer) to service_role;

create or replace function public.media_delete_queue_done(p_ids bigint[], p_keys text[], p_removed integer)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' then raise exception using errcode = '42501', message = 'forbidden'; end if;
  delete from public.media_delete_queue where id = any (coalesce(p_ids, '{}'));
  -- The picture library forgets removed files too.
  delete from public.media_assets where bucket = 'public' and object_key = any (coalesce(p_keys, '{}'));
  -- Gave up after many tries (a file that can never be removed): stop retrying.
  delete from public.media_delete_queue where attempts >= 20;
  update public.news_retention_runs set pictures_removed = coalesce(pictures_removed, 0) + greatest(coalesce(p_removed, 0), 0)
    where id = (select max(r.id) from public.news_retention_runs r where r.nonce is null);
end $$;
revoke all on function public.media_delete_queue_done(bigint[], text[], integer) from public, anon, authenticated;
grant execute on function public.media_delete_queue_done(bigint[], text[], integer) to service_role;

-- Admin: status, switch and "Run clean-up now".
create or replace function public.staff_news_retention_status()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not (public.has_capability('article.publish') or public.staff_full_admin()) then raise exception using errcode = '42501', message = 'forbidden'; end if;
  return jsonb_build_object(
    'enabled', coalesce((select (value->>'enabled')::boolean from public.app_settings where key = 'news.retention'), true),
    'cutoff', public.news_month_start(),
    'next_run', (date_trunc('month', now() at time zone 'Africa/Lagos') + interval '1 month') at time zone 'Africa/Lagos',
    'older', (select count(*) from public.articles a where coalesce(a.published_at, a.created_at) < public.news_month_start()),
    'total', (select count(*) from public.articles),
    'pictures_waiting', (select count(*) from public.media_delete_queue),
    'last', (select jsonb_build_object('at', r.created_at, 'kind', r.kind, 'articles', r.articles, 'pictures', coalesce(r.pictures_removed, r.pictures_queued))
             from public.news_retention_runs r where r.nonce is null order by r.id desc limit 1));
end $$;
revoke all on function public.staff_news_retention_status() from public, anon;
grant execute on function public.staff_news_retention_status() to authenticated;

create or replace function public.staff_news_retention_set(p_enabled boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.staff_full_admin() then raise exception using errcode = '42501', message = 'forbidden'; end if;
  insert into public.app_settings (key, value, is_public, updated_at, updated_by)
    values ('news.retention', jsonb_build_object('enabled', coalesce(p_enabled, true)), false, now(), auth.uid())
  on conflict (key) do update set value = excluded.value, updated_at = now(), updated_by = auth.uid();
  perform public.audit_event('staff', 'news.retention_setting', 'site', null, 'success', jsonb_build_object('enabled', coalesce(p_enabled, true)));
end $$;
revoke all on function public.staff_news_retention_set(boolean) from public, anon;
grant execute on function public.staff_news_retention_set(boolean) to authenticated;

create or replace function public.staff_news_retention_run_now()
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not public.staff_full_admin() then raise exception using errcode = '42501', message = 'forbidden'; end if;
  return public.news_retention_run('manual');
end $$;
revoke all on function public.staff_news_retention_run_now() from public, anon;
grant execute on function public.staff_news_retention_run_now() to authenticated;

-- "Delete all news" (owner, Danger zone): pictures are queued before the tables are emptied.
do $$
declare
  v_def text := pg_get_functiondef('public.admin_danger_delete_all_news(text)'::regprocedure);
  v_new text;
begin
  if position('media_delete_queue' in v_def) > 0 then return; end if;
  v_new := replace(v_def, '  truncate table
    public.articles,',
    '  insert into public.media_delete_queue (url, reason)
    select distinct v.cover_url, ''news_delete_all'' from public.article_versions v where v.cover_url ~ ''^https://''
  on conflict (url) do nothing;
  truncate table
    public.articles,');
  if v_new = v_def then raise exception 'admin_danger_delete_all_news: expected text not found'; end if;
  execute v_new;
end $$;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'epe-news-retention';
    -- 23:10 UTC = 00:10 West Africa Time.
    perform cron.schedule('epe-news-retention', '10 23 * * *', 'select public.news_retention_dispatch()');
  end if;
end $$;
