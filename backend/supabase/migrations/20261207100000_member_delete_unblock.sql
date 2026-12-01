-- Admin "delete member" failed for every real member.
--
-- Root cause: audit_events.actor_id (and people_corrections.submitted_by /
-- resolved_by) reference auth.users with NO ACTION. Every member gets an audit
-- row with themselves as actor the moment their profile is created
-- (member.profile_bootstrap), so `delete from auth.users` always hit a
-- foreign-key violation and the admin saw "Deletion failed".
--
-- Fix: keep the audit trail but detach the deleted person (SET NULL), index
-- the FK column (it had none, so every auth.users delete scanned the table),
-- let community contributions survive anonymously, and turn the remaining
-- legitimate blocker (purchase records) into a clear, named error.

alter table public.audit_events drop constraint if exists audit_events_actor_id_fkey;
alter table public.audit_events
  add constraint audit_events_actor_id_fkey foreign key (actor_id) references auth.users(id) on delete set null;
create index if not exists audit_events_actor_id_idx on public.audit_events (actor_id);

alter table public.people_corrections drop constraint if exists people_corrections_submitted_by_fkey;
alter table public.people_corrections
  add constraint people_corrections_submitted_by_fkey foreign key (submitted_by) references auth.users(id) on delete set null;
alter table public.people_corrections drop constraint if exists people_corrections_resolved_by_fkey;
alter table public.people_corrections
  add constraint people_corrections_resolved_by_fkey foreign key (resolved_by) references auth.users(id) on delete set null;

alter table public.history_contributions drop constraint if exists history_contributions_contributor_id_fkey;
alter table public.history_contributions
  add constraint history_contributions_contributor_id_fkey foreign key (contributor_id) references public.profiles(user_id) on delete set null;
alter table public.tourism_submissions drop constraint if exists tourism_submissions_contributor_id_fkey;
alter table public.tourism_submissions
  add constraint tourism_submissions_contributor_id_fkey foreign key (contributor_id) references public.profiles(user_id) on delete set null;

create or replace function public.admin_member_delete(p_user_id uuid, p_confirm_email text)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
begin
  if not public.staff_roles_authorized()
     or not exists (select 1 from public.staff_profiles sp where sp.user_id = auth.uid() and sp.is_active and not sp.must_change_password) then
    raise exception using errcode = '42501', message = 'forbidden';
  end if;
  if p_user_id is null or p_user_id = auth.uid() or not exists (
    select 1 from public.profiles p join auth.users u on u.id = p.user_id
     where p.user_id = p_user_id and p.deleted_at is null
       and lower(u.email) = lower(trim(coalesce(p_confirm_email, '')))
       and not exists (select 1 from public.staff_profiles s where s.user_id = p.user_id)
  ) then
    raise exception 'member_delete_forbidden';
  end if;
  -- Purchase records must be kept; say so instead of a generic FK failure.
  if exists (select 1 from public.orders o where o.buyer_id = p_user_id) then
    raise exception 'member_has_orders';
  end if;
  begin
    delete from auth.users where id = p_user_id;
    if not found then raise exception 'member_not_found'; end if;
  exception when foreign_key_violation then
    raise exception 'member_delete_blocked';
  end;
  perform public.audit_event('staff', 'member.delete', 'member', p_user_id, 'success', '{}'::jsonb);
end;
$function$;

revoke all on function public.admin_member_delete(uuid, text) from public, anon;
grant execute on function public.admin_member_delete(uuid, text) to authenticated, service_role;
