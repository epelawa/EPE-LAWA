-- Apply before deploying the atomic Storage desk opener.
-- Drain existing workers first. If duplicate running jobs already exist this
-- index intentionally FAILS rather than silently cancelling an active worker.
-- Investigate/finish those jobs before retrying; no R2 objects are touched here.
begin;
create unique index if not exists storage_jobs_one_running_idx
  on public.storage_jobs ((true)) where status = 'running';

create function public.storage_job_open(p_kind text, p_scope text, p_started_by uuid)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare v_id uuid;
begin
  -- Serialize the stale-job check and insert as one short transaction. The
  -- unique index also fences legacy openers during a rolling server deployment.
  if not pg_try_advisory_xact_lock(2060206, 2) then return null; end if;
  if p_kind is null or p_kind not in ('cleanup','compress') or p_scope is null
     or p_scope not in ('public','private','public+private','public:check','private:check','public+private:check') then
    raise exception using errcode='22023', message='invalid_storage_job';
  end if;
  -- Existing workers have a 240-second budget and bounded object requests.
  -- Retain the existing ten-minute abandoned-job threshold; never cancel recent jobs.
  update public.storage_jobs set status='failed', finished_at=clock_timestamp(),
    progress='Stopped before finishing (time limit).'
    where status='running' and started_at < clock_timestamp() - interval '10 minutes';
  if exists (select 1 from public.storage_jobs where status='running') then return null; end if;
  insert into public.storage_jobs(kind,scope,started_by,progress)
    values(p_kind,p_scope,p_started_by,'Starting…') returning id into v_id;
  return v_id;
end $$;
revoke all on function public.storage_job_open(text,text,uuid) from public,anon,authenticated;
grant execute on function public.storage_job_open(text,text,uuid) to service_role;
commit;
