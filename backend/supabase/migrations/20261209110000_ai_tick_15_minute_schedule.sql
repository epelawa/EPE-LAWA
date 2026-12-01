-- Owner (Vercel observability): the 5-minute autopilot heartbeat dominated
-- function invocations and Active CPU. Every AI schedule (news slots, job
-- schedules) now runs on a 15-minute heartbeat, so a slot fires at most
-- 15 minutes late. The pass itself still stops at its own time limit and
-- never overlaps.
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    if exists (select 1 from cron.job where jobname = 'epe-ai-autopilot-tick') then
      perform cron.unschedule('epe-ai-autopilot-tick');
    end if;
    perform cron.schedule('epe-ai-autopilot-tick', '*/15 * * * *', 'select public.ai_tick_dispatch()');
  end if;
end $$;
