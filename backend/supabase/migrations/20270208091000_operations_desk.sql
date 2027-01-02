-- Extend existing App problems with retained incident workflow and read-only
-- database counters. No cron schedule, production repair or blanket purge.
create table public.operation_incidents (
  report_id bigint primary key references public.app_error_reports(id) on delete cascade,
  state text not null check (state in ('acknowledged','investigating','resolved')),
  owner_id uuid references auth.users(id) on delete set null,
  note text not null default '' check (length(note) <= 1000),
  observed_at timestamptz not null,
  updated_at timestamptz not null default now()
);
alter table public.operation_incidents enable row level security;
revoke all on public.operation_incidents from public, anon, authenticated;
grant all on public.operation_incidents to service_role;
create function public.operations_snapshot() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_db jsonb;
begin
  if not coalesce(public.staff_full_admin(),false) then raise exception using errcode='42501', message='forbidden'; end if;
  select jsonb_build_object('transactions',xact_commit+xact_rollback,'rollbacks',xact_rollback,
    'blocks_read',blks_read,'blocks_hit',blks_hit,'deadlocks',deadlocks,'stats_reset',stats_reset)
    into v_db from pg_catalog.pg_stat_database where datname=current_database();
  return jsonb_build_object('at',now(),'ticker_active_read',has_column_privilege('anon','public.news_ticker','active','select'),
    'database',v_db,'incidents',coalesce((select jsonb_agg(to_jsonb(i)) from public.operation_incidents i
      where updated_at > now()-interval '60 days'),'[]'::jsonb));
end $$;
create function public.operations_incident_save(p_id bigint,p_state text,p_note text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_seen timestamptz;
begin
  if not coalesce(public.staff_full_admin(),false) then raise exception using errcode='42501', message='forbidden'; end if;
  if p_state not in ('acknowledged','investigating','resolved') or length(coalesce(p_note,''))>1000 then
    raise exception using errcode='22023',message='invalid_incident'; end if;
  select last_seen into strict v_seen from public.app_error_reports where id=p_id for update;
  insert into public.operation_incidents(report_id,state,owner_id,note,observed_at)
    values(p_id,p_state,auth.uid(),coalesce(p_note,''),v_seen)
    on conflict(report_id) do update set state=excluded.state,owner_id=excluded.owner_id,note=excluded.note,observed_at=excluded.observed_at,updated_at=now();
  perform public.audit_event('staff','operations.incident','app_error',null,'success',jsonb_build_object('id',p_id,'state',p_state));
end $$;
create function public.operations_recovery_audit() returns void
language plpgsql security definer set search_path = '' as $$
begin
 if not coalesce(public.staff_full_admin(),false) then raise exception using errcode='42501',message='forbidden'; end if;
 perform public.audit_event('staff','operations.cache_refresh','public_live',null,'success','{"phase":"requested"}'::jsonb);
end $$;
revoke all on function public.operations_snapshot(), public.operations_incident_save(bigint,text,text), public.operations_recovery_audit() from public,anon;
grant execute on function public.operations_snapshot(), public.operations_incident_save(bigint,text,text), public.operations_recovery_audit() to authenticated;

create function public.operations_recovery_result(p_ok boolean) returns void
language plpgsql security definer set search_path='' as $$
begin
 if not coalesce(public.staff_full_admin(),false) then raise exception using errcode='42501',message='forbidden'; end if;
 if p_ok is null then raise exception 'invalid_recovery_result'; end if;
 perform public.audit_event('staff','operations.cache_refresh','public_live',null,
  case when p_ok then 'success' else 'error' end,jsonb_build_object('phase','completed','invalidated',p_ok));
end $$;
revoke all on function public.operations_recovery_result(boolean) from public,anon;
grant execute on function public.operations_recovery_result(boolean) to authenticated;
