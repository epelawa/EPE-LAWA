-- EPE LAWA — "Hot in Epe": trending = the newest stories, ranked by how much
-- readers engage with them. Score = (1 + views in the last 7 days + 4 × comments
-- + 3 × likes) / (hours since publication + 2)^1.15, over the 60 newest stories.
-- One cheap call for the home screen; anon-executable, read-only.

create or replace function public.trending_articles(p_limit integer default 10)
returns table (
  article_id uuid,
  views bigint,
  comments bigint,
  likes bigint,
  score double precision
)
language sql
stable
security definer
set search_path = ''
as $$
  with recent as (
    select pa.id, pa.published_at
    from public.published_articles pa
    where pa.published_at is not null
    order by pa.published_at desc
    limit 60
  ),
  counted as (
    select
      r.id,
      r.published_at,
      (select count(*) from public.article_views av where av.article_id = r.id and av.viewed_on >= (now() at time zone 'Africa/Lagos')::date - 7) as views,
      (select count(*) from public.comments c where c.article_id = r.id and c.state = 'visible' and c.deleted_at is null) as comments,
      (select count(*) from public.article_likes l where l.article_id = r.id) as likes
    from recent r
  )
  select
    c.id,
    c.views,
    c.comments,
    c.likes,
    (1 + c.views + 4 * c.comments + 3 * c.likes)::double precision
      / power(greatest(extract(epoch from (now() - c.published_at)) / 3600.0, 0) + 2, 1.15) as score
  from counted c
  order by score desc, c.published_at desc
  limit least(greatest(coalesce(p_limit, 10), 1), 20);
$$;

revoke all on function public.trending_articles(integer) from public;
grant execute on function public.trending_articles(integer) to anon, authenticated;
