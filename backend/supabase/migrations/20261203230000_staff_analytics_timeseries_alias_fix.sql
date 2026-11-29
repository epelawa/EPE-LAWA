-- EPE LAWA — repair staff_analytics_timeseries output-name ambiguity.
--
-- 20261203160000_staff_analytics_window_cap.sql rewrote timeseries with the CTE
-- column alias "total", which collides with the OUT parameter named "total"
-- (42702 at every call, so the admin analytics page fell back to
-- "Analytics unavailable"). Same internal-alias pattern the engagement and
-- visitor functions already use: nothing inside the body is named like an OUT
-- parameter.

create or replace function public.staff_analytics_timeseries(p_days integer default 30)
returns table ("day" date, "metric" text, "total" bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  p_days := least(greatest(p_days, 1), 365);
  if not (public.has_capability('article.publish')
    or public.has_capability('business.review')
    or public.has_capability('moderation.review')) then
    raise exception using errcode = '42501', message = 'analytics_forbidden';
  end if;
  return query
  with span as (
    select generate_series(current_date - p_days + 1, current_date, interval '1 day')::date as span_day
  ),
  views as (
    select v.viewed_on as view_day, count(*)::bigint as view_total
    from public.article_views v
    where v.viewed_on > current_date - p_days
    group by 1
  ),
  clicks as (
    select c."day" as click_day, sum(c.clicks)::bigint as click_total
    from public.business_contact_clicks c
    where c."day" > current_date - p_days
    group by 1
  ),
  members as (
    select p.created_at::date as member_day, count(*)::bigint as member_total
    from public.profiles p
    where p.created_at::date > current_date - p_days
    group by 1
  ),
  combined as (
    select view_day as day_key, 'article_views'::text as metric_key, view_total as metric_total from views
    union all
    select click_day, 'business_clicks'::text, click_total from clicks
    union all
    select member_day, 'new_members'::text, member_total from members
  )
  select s.span_day,
         g.metric_key::text,
         coalesce(c.metric_total, 0::bigint)
  from span s
  cross join (values ('article_views'), ('business_clicks'), ('new_members')) as g(metric_key)
  left join combined c on c.day_key = s.span_day and c.metric_key = g.metric_key
  order by g.metric_key, s.span_day;
end;
$$;

revoke all on function public.staff_analytics_timeseries(integer) from public, anon, authenticated;
grant execute on function public.staff_analytics_timeseries(integer) to authenticated;
