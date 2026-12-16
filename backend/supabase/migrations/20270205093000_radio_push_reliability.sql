-- Thursday radio push reliability (2026-12-16 request: "more reliable and more on time").
--
-- Live evidence before this change: pg_cron ticks fire within ~0.15 s of each
-- minute and all succeed, the published slot (Epelawa on Radio Lagos, Thursday
-- 13:30) enqueues at 13:30 WAT, and the sends complete. The one real gap is the
-- enqueue window: a slot starting in the last two minutes is only caught by the
-- ticks at :30 and :31 — one delayed or dropped tick minute loses the push for
-- that week. This migration widens the windows (dedupe keys keep it a single
-- push), and gives the delivery ping more headroom for a cold server start:
--   * published slot window 2 min -> 5 min (a push at most 5 minutes late beats
--     no push at all; the dedupe key radio:<slot>:<date> makes repeats harmless),
--   * flyer fallback window 13:30–13:32 -> 13:30–13:34 (same shape),
--   * pg_net delivery ping timeout 5 s -> 8 s (a failed ping self-heals on the
--     next minute's tick; this makes the first, on-time attempt far likelier
--     to land).
-- Additive: one function re-created (same signature, same grants), cron job
-- re-registered with the same name and schedule.

create or replace function public.push_radio_tick()
returns integer
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_lagos timestamp := (now() at time zone 'Africa/Lagos');
  v_dow smallint := extract(dow from v_lagos)::smallint;
  v_minute time := date_trunc('minute', v_lagos)::time;
  v_inserted integer := 0;
  v_rows integer := 0;
  v_published integer := 0;
  v_origin text;
  v_fallback boolean;
begin
  select site_origin, radio_fallback_enabled into v_origin, v_fallback from public.push_schedule_settings where id = 1;

  select count(*) into v_published
  from public.radio_schedule s join public.programmes p on p.id = s.programme_id
  where s.publication_status = 'published' and p.is_active and p.publication_status = 'published';

  if v_published > 0 then
    -- Any published slot that started within the last five minutes (Lagos time).
    -- The dedupe key fires exactly one push per slot per day even though five
    -- ticks can see the same slot.
    insert into public.push_scheduled_sends (dedupe_key, kind, title, body, url, due_at)
    select
      'radio:' || s.id::text || ':' || to_char(v_lagos, 'YYYY-MM-DD'),
      'radio_live',
      left(p.name || ' is on air', 140),
      'EPE LAWA Radio is live now. Tap to listen.',
      '/radio',
      now()
    from public.radio_schedule s join public.programmes p on p.id = s.programme_id
    where s.publication_status = 'published' and p.is_active and p.publication_status = 'published'
      and s.day_of_week = v_dow
      and s.starts_at <= v_minute
      and s.starts_at > v_minute - interval '5 minutes'
    on conflict (dedupe_key) do nothing;
    get diagnostics v_inserted = row_count;
  elsif coalesce(v_fallback, false) and v_dow = 4 and v_minute >= time '13:30' and v_minute < time '13:34' then
    insert into public.push_scheduled_sends (dedupe_key, kind, title, body, url, due_at)
    values ('radio:flyer:' || to_char(v_lagos, 'YYYY-MM-DD'), 'radio_live', 'EPE LAWA Radio is on air',
            'The Thursday 1:30 pm programme is starting now. Tap to listen.', '/radio', now())
    on conflict (dedupe_key) do nothing;
    get diagnostics v_inserted = row_count;
  end if;

  select count(*) into v_rows from public.push_scheduled_sends where status = 'pending' and due_at <= now();
  if v_rows > 0 and v_origin is not null then
    perform net.http_post(
      url := v_origin || '/api/push/scheduled',
      body := '{}'::jsonb,
      headers := '{"content-type":"application/json"}'::jsonb,
      timeout_milliseconds := 8000
    );
  end if;
  return v_inserted;
end;
$$;

revoke all on function public.push_radio_tick() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    if exists (select 1 from cron.job where jobname = 'epe-radio-push-tick') then
      perform cron.unschedule('epe-radio-push-tick');
    end if;
    perform cron.schedule('epe-radio-push-tick', '* * * * *', 'select public.push_radio_tick()');
  end if;
end;
$$;
