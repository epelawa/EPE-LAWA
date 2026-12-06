-- Staff roles do what their descriptions say.
--
-- 1. has_capability(): a role or grant with admin.access (Owner, Super admin)
--    now counts as every capability, as the admin website and the app already
--    assumed. staff.roles.manage stays with the owner accounts only.
-- 2. staff_full_admin(): the owner accounts or anyone with admin.access.
--    "Super admin" is described as "everything in the admin ... only the owner
--    can change staff roles", but members, broadcast, AI, logs, emails and
--    maintenance were checked with the owner-only staff_roles_authorized().
--    Those functions and their read policies now use staff_full_admin().
--    Staff roles, staff accounts, account deletion and the danger zone stay
--    owner only.
-- 3. staff_enquiry_authorized(): support tickets were owner only, so the
--    "Support" role ("Answer help requests ...") could not open them. Anyone
--    with moderation.review (and full admins) can now work the support desk.

-- 1 ─ admin.access counts as every capability ────────────────────────────────
create or replace function public.has_capability(p_capability text)
returns boolean
language sql
stable
security definer
set search_path to ''
as $$
  select exists(
    select 1 from public.staff_profiles p join auth.users u on u.id = p.user_id
    where u.id = auth.uid()
      and p.is_active
      and u.email_confirmed_at is not null
      and lower(u.email) in ('info.epelawa@gmail.com', 'admin.epelawa@gmail.com')
  )
  or exists(
    select 1 from public.staff_capability_grants g
    join public.staff_profiles p on p.user_id = g.user_id
    join auth.users u on u.id = g.user_id
    where g.user_id = auth.uid()
      and (g.capability = p_capability or (g.capability = 'admin.access' and p_capability <> 'staff.roles.manage'))
      and g.revoked_at is null
      and p.is_active
      and u.email_confirmed_at is not null
      and (p_capability <> 'staff.roles.manage' or lower(u.email) = 'info.epelawa@gmail.com')
  )
  or (
    p_capability <> 'staff.roles.manage'
    and exists(
      select 1 from public.staff_role_assignments a
      join public.staff_profiles p on p.user_id = a.user_id
      join auth.users u on u.id = p.user_id
      join public.staff_role_capabilities rc on rc.role_id = a.role_id
      where a.user_id = auth.uid()
        and (rc.capability = p_capability or rc.capability = 'admin.access')
        and p.is_active
        and u.email_confirmed_at is not null
    )
  );
$$;
revoke all on function public.has_capability(text) from public;
grant execute on function public.has_capability(text) to anon, authenticated;

-- 2 ─ full admins: owner accounts or admin.access ─────────────────────────────
create or replace function public.staff_full_admin()
returns boolean
language sql
stable
security definer
set search_path to ''
as $$
  select coalesce(public.staff_roles_authorized(), false) or coalesce(public.has_capability('admin.access'), false);
$$;
revoke all on function public.staff_full_admin() from public, anon;
grant execute on function public.staff_full_admin() to authenticated;

-- Swap the owner-only check for the full-admin check in these functions. Their
-- bodies are otherwise kept exactly as they are (grants survive CREATE OR REPLACE).
do $$
declare
  fn record;
  definition text;
  changed int := 0;
begin
  for fn in
    select p.oid, p.proname
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prokind = 'f'
      and p.proname in (
        'admin_audit_feed', 'admin_email_overview', 'admin_member_list', 'admin_member_message',
        'ai_activity_resolve', 'ai_admin_save', 'ai_breaking_save', 'ai_job_schedules_save',
        'ai_models_save', 'ai_news_schedule_save', 'ai_providers_save',
        'auth_email_queue_operator', 'maintenance_admin_status', 'maintenance_set'
      )
  loop
    definition := pg_get_functiondef(fn.oid);
    if position('public.staff_roles_authorized()' in definition) > 0 then
      execute replace(definition, 'public.staff_roles_authorized()', 'public.staff_full_admin()');
      changed := changed + 1;
    end if;
  end loop;
  raise notice 'full-admin check applied to % functions', changed;
end $$;

-- The read policies behind the Logs and AI pages.
do $$
declare
  pol record;
begin
  for pol in
    select tablename, policyname, qual
    from pg_policies
    where schemaname = 'public'
      and tablename in ('admin_activity_log', 'admin_activity_summaries', 'ai_activity', 'ai_model_calls', 'ai_news_seen', 'ai_runs', 'ai_settings')
      and cmd = 'SELECT'
      and qual like '%staff_roles_authorized()%'
  loop
    execute format('alter policy %I on public.%I using (%s)', pol.policyname, pol.tablename,
      replace(pol.qual, 'staff_roles_authorized()', 'staff_full_admin()'));
  end loop;
end $$;

-- 3 ─ the support desk is for moderators, not only the owner ─────────────────
create or replace function public.staff_enquiry_authorized()
returns boolean
language sql
stable
security definer
set search_path to ''
as $$
  select exists(
    select 1 from auth.users u join public.staff_profiles p on p.user_id = u.id
    where u.id = auth.uid()
      and u.email_confirmed_at is not null
      and p.is_active
      and not p.must_change_password
      and (lower(u.email) = 'info.epelawa@gmail.com' or public.has_capability('moderation.review'))
  );
$$;
