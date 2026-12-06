-- The Backups desk's audit trail never worked: it called audit_event() with
-- p_-prefixed argument names (the function's are actor_kind, action, ...) and
-- outcomes ('requested', 'rejected') that audit_events rejects, and staff
-- cannot insert into audit_events anyway (audit_event is security invoker).
-- The error was ignored, so no backup, restore or restore-test request was
-- ever recorded.
--
-- staff_audit_backup() records those requests as the signed-in staff member,
-- only for the three backup actions, and only for someone holding the matching
-- capability.

create or replace function public.staff_audit_backup(
  p_action      text,
  p_key         text,
  p_resource_id uuid,
  p_outcome     text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_capability text;
begin
  v_capability := case p_action
    when 'backup.request'      then 'backup.create'
    when 'backup.restore_test' then 'backup.create'
    when 'backup.restore'      then 'backup.restore'
  end;
  if v_capability is null then
    raise exception 'Unknown backup action.' using errcode = '22023';
  end if;
  if p_outcome is null or p_outcome not in ('success', 'denied', 'error') then
    raise exception 'Unknown outcome.' using errcode = '22023';
  end if;
  if auth.uid() is null or not (public.staff_full_admin() or public.has_capability(v_capability)) then
    raise exception 'Not allowed.' using errcode = '42501';
  end if;

  insert into public.audit_events (actor_id, actor_kind, action, resource_type, resource_id, outcome, metadata)
  values (
    auth.uid(), 'staff', p_action, 'database_backup', p_resource_id, p_outcome,
    jsonb_build_object('key', left(coalesce(p_key, ''), 200), 'via', 'admin_backup_workspace')
  );
end;
$$;

revoke all on function public.staff_audit_backup(text, text, uuid, text) from public, anon;
grant execute on function public.staff_audit_backup(text, text, uuid, text) to authenticated;
