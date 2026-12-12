-- T148: the Owner role is complete authority, several accounts can hold it,
-- Google sign-ins skip the admin password step-up, and admins can move a
-- business to another account.
--
-- Before this, "full owner" was hardcoded to two emails (info./admin.epelawa@gmail.com):
-- anyone given the Owner role still could not manage roles or staff, change
-- grants, open the enquiry desk, or receive owner alerts. Now an Owner is any
-- active, email-confirmed staff account that is either one of the two founding
-- accounts or holds the role named "Owner". Owners get every capability that
-- exists today or is added later, including staff.roles.manage.
--
-- One safeguard stays: the two founding accounts (is_primary_administrator,
-- still email-based) cannot be demoted, deactivated or deleted by anyone, so
-- owners can never lock the platform out of its own accounts.

-- 1. Who is an Owner -----------------------------------------------------------

create or replace function public.is_owner_account(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_user_id is not null and exists (
    select 1
      from public.staff_profiles p
      join auth.users u on u.id = p.user_id
     where p.user_id = p_user_id
       and p.is_active
       and u.email_confirmed_at is not null
       and (
         lower(u.email) in ('info.epelawa@gmail.com', 'admin.epelawa@gmail.com')
         or exists (
           select 1
             from public.staff_role_assignments a
             join public.staff_roles r on r.id = a.role_id
            where a.user_id = p.user_id
              and lower(btrim(r.name)) = 'owner'
         )
       )
  );
$$;

-- Internal helper: called only from the security definer functions below.
revoke all on function public.is_owner_account(uuid) from public, anon, authenticated;

-- 2. Capabilities: owners hold everything ----------------------------------------

create or replace function public.has_capability(p_capability text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_owner_account(auth.uid())
  or (
    p_capability <> 'staff.roles.manage'
    and exists(
      select 1 from public.staff_capability_grants g
      join public.staff_profiles p on p.user_id = g.user_id
      join auth.users u on u.id = g.user_id
      where g.user_id = auth.uid()
        and (g.capability = p_capability or g.capability = 'admin.access')
        and g.revoked_at is null
        and p.is_active
        and u.email_confirmed_at is not null
    )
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

-- Roles, staff, danger zone, settings, AI desk, cron token, broadcasts ... all gate on this.
create or replace function public.staff_roles_authorized()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_owner_account(auth.uid());
$$;

create or replace function public.staff_my_capabilities()
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array(
    select distinct k from (
      select c.key as k from public.capabilities c where public.has_capability(c.key)
      union all
      select 'staff.roles.manage' where public.staff_roles_authorized()
    ) x
    order by k
  ), '{}'::text[]);
$$;

create or replace function public.staff_enquiry_authorized()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists(
    select 1 from auth.users u join public.staff_profiles p on p.user_id = u.id
    where u.id = auth.uid()
      and u.email_confirmed_at is not null
      and p.is_active
      and (not p.must_change_password or public.staff_full_admin())
      and (public.is_owner_account(u.id) or public.has_capability('moderation.review'))
  );
$$;

-- Per-person grants: any Owner may set them (was: one email only).
create or replace function public.staff_user_set_grants(p_user_id uuid, p_capabilities text[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_cap text;
  v_caps text[] := coalesce(p_capabilities, '{}'::text[]);
begin
  if not public.is_owner_account(v_actor) then
    raise exception using errcode = '42501', message = 'staff_management_forbidden';
  end if;

  if not exists (select 1 from auth.users u where u.id = p_user_id) then
    raise exception using errcode = 'P0002', message = 'user_not_found';
  end if;

  if exists (
    select 1
      from unnest(v_caps) c
     where not exists (select 1 from public.capabilities k where k.key = c)
  ) then
    raise exception using errcode = '22023', message = 'unknown_capability';
  end if;

  if public.is_primary_administrator(p_user_id)
     and (not ('admin.access' = any(v_caps)) or not ('staff.manage' = any(v_caps))) then
    raise exception using errcode = '42501', message = 'primary_admin_protected';
  end if;

  update public.staff_capability_grants
     set revoked_at = now()
   where user_id = p_user_id
     and revoked_at is null
     and not (capability = any(v_caps));

  foreach v_cap in array v_caps loop
    insert into public.staff_capability_grants(user_id, capability, granted_at, granted_by, revoked_at)
    values (p_user_id, v_cap, now(), v_actor, null)
    on conflict (user_id, capability) do update
      set granted_at = excluded.granted_at,
          granted_by = excluded.granted_by,
          revoked_at = null;
  end loop;

  perform public.audit_event(
    'staff', 'staff.grants_change', 'staff_user', p_user_id, 'success',
    jsonb_build_object('capabilities', to_jsonb(v_caps))
  );
end;
$$;

revoke all on function public.staff_user_set_grants(uuid, text[]) from public, anon;
grant execute on function public.staff_user_set_grants(uuid, text[]) to authenticated;

-- The Owner role itself cannot be renamed away or deleted (that would silently
-- strip every owner), and there is only ever one role called Owner.
create or replace function public.staff_role_save(p_role_id uuid, p_name text, p_description text, p_capabilities text[])
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_actor uuid := auth.uid();
  v_name text := trim(coalesce(p_name, ''));
  v_caps text[];
  v_before jsonb;
  v_was_owner boolean := false;
begin
  if v_actor is null or not public.staff_roles_authorized() then
    raise exception using errcode = '42501', message = 'role_management_forbidden';
  end if;
  if char_length(v_name) not between 1 and 80 or char_length(coalesce(p_description, '')) > 500 then
    raise exception 'invalid_role';
  end if;
  if exists(select 1 from unnest(coalesce(p_capabilities, '{}')) c where c = 'staff.roles.manage') then
    raise exception 'privileged_capability_forbidden';
  end if;
  if p_role_id is not null then
    select lower(btrim(r.name)) = 'owner' into v_was_owner from public.staff_roles r where r.id = p_role_id;
  end if;
  if coalesce(v_was_owner, false) and lower(v_name) <> 'owner' then
    raise exception using errcode = '42501', message = 'owner_role_protected';
  end if;
  if lower(v_name) = 'owner' and exists(
    select 1 from public.staff_roles r where lower(btrim(r.name)) = 'owner' and r.id is distinct from p_role_id
  ) then
    raise exception using errcode = '23505', message = 'owner_role_exists';
  end if;
  select coalesce(array_agg(distinct c), '{}') into v_caps
    from unnest(coalesce(p_capabilities, '{}')) c join public.capabilities x on x.key = c;
  if cardinality(v_caps) <> cardinality(coalesce(p_capabilities, '{}')) then
    raise exception 'invalid_capability';
  end if;
  if p_role_id is null then
    insert into public.staff_roles(name, description, created_by)
      values (v_name, coalesce(p_description, ''), v_actor) returning id into v_id;
  else
    select jsonb_build_object('name', r.name, 'capabilities', coalesce((select jsonb_agg(rc.capability order by rc.capability) from public.staff_role_capabilities rc where rc.role_id = r.id), '[]'::jsonb))
      into v_before from public.staff_roles r where r.id = p_role_id;
    update public.staff_roles set name = v_name, description = coalesce(p_description, ''), updated_at = now()
      where id = p_role_id returning id into v_id;
    if v_id is null then raise exception 'role_not_found'; end if;
  end if;
  delete from public.staff_role_capabilities where role_id = v_id;
  insert into public.staff_role_capabilities(role_id, capability) select v_id, unnest(v_caps);
  perform public.audit_event('staff', 'staff.role_save', 'staff_role', v_id, 'success',
    jsonb_build_object('before', coalesce(v_before, 'null'::jsonb), 'after', jsonb_build_object('name', v_name, 'capabilities', to_jsonb(v_caps))));
  return v_id;
end;
$$;

create or replace function public.staff_role_delete(p_role_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not public.staff_roles_authorized() then
    raise exception using errcode = '42501', message = 'role_management_forbidden';
  end if;
  if exists(select 1 from public.staff_roles r where r.id = p_role_id and lower(btrim(r.name)) = 'owner') then
    raise exception using errcode = '42501', message = 'owner_role_protected';
  end if;
  delete from public.staff_roles where id = p_role_id;
  if not found then raise exception 'role_not_found'; end if;
  perform public.audit_event('staff', 'staff.role_delete', 'staff_role', p_role_id, 'success', '{}'::jsonb);
end;
$$;

-- 3. Owner alerts reach every Owner ----------------------------------------------

create or replace function public.ops_alert_recipients()
returns table(user_id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select distinct p.user_id
  from public.staff_profiles p
  join auth.users u on u.id = p.user_id
  where p.is_active
    and u.email_confirmed_at is not null
    and (
      public.is_owner_account(p.user_id)
      or exists (
        select 1 from public.staff_role_assignments a join public.staff_roles r on r.id = a.role_id
        where a.user_id = p.user_id and r.name in ('Owner', 'Super admin', 'Developer'))
    );
$$;

create or replace function public.staff_notify(p_event text, p_title text, p_body text, p_url text, p_ref text, p_resource_type text, p_resource_id uuid, p_only_user uuid default null::uuid, p_force_urgent boolean default false)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  v_count integer := 0;
  v_title text := left(btrim(coalesce(p_title, 'EPE LAWA admin')), 140);
  v_body text := coalesce(nullif(public.plain_alert_text(p_body), ''), 'Open the admin to see it.');
  v_url text := case when p_url ~ '^/[A-Za-z0-9/_?=&%.-]*$' and p_url !~ '^//' and length(p_url) <= 300 then p_url end;
  v_kind text;
  v_quiet boolean;
  v_notification uuid;
  v_local time := (now() at time zone 'Africa/Lagos')::time;
begin
  for r in
    select s.user_id,
      coalesce(bool_or(rule.urgent), false) or coalesce(p_force_urgent, false) or coalesce((select e.urgent from public.admin_notification_events e where e.key = p_event), false) as urgent,
      p.muted_events, p.quiet_start, p.quiet_end
    from public.staff_profiles s
    join auth.users u on u.id = s.user_id and u.email_confirmed_at is not null
    left join public.staff_role_assignments a on a.user_id = s.user_id
    left join public.admin_notification_rules rule on rule.role_id = a.role_id and rule.event_key = p_event and rule.enabled
    left join public.admin_notification_overrides o on o.user_id = s.user_id and o.event_key = p_event
    left join public.admin_notification_prefs p on p.user_id = s.user_id
    where s.is_active
      and (p_event not like 'system.%' or p_only_user is not null or s.user_id in (select x.user_id from public.ops_alert_recipients() x))
      and (p_only_user is null or s.user_id = p_only_user)
      and (p_only_user is not null or coalesce(o.enabled, rule.event_key is not null
           or (public.is_owner_account(s.user_id) and p_event <> 'system.test')))
    group by s.user_id, p.muted_events, p.quiet_start, p.quiet_end
  loop
    if p_only_user is null and p_event = any(coalesce(r.muted_events, '{}')) and not r.urgent then continue; end if;
    v_kind := case when r.urgent then 'admin_urgent' else 'admin_alert' end;
    v_quiet := r.quiet_start is not null and r.quiet_end is not null and not r.urgent and (
      case when r.quiet_start <= r.quiet_end then v_local >= r.quiet_start and v_local < r.quiet_end
           else v_local >= r.quiet_start or v_local < r.quiet_end end);
    v_notification := null;
    -- The inbox needs a member profile; staff without one still get the push.
    if exists (select 1 from public.profiles pr where pr.user_id = r.user_id and pr.deleted_at is null) then
      insert into public.notifications (user_id, kind, title, body, url, resource_type, resource_id)
        values (r.user_id, v_kind, v_title, v_body || coalesce(' · Ref ' || p_ref, ''), v_url, p_resource_type, p_resource_id)
        returning id into v_notification;
    end if;
    if not v_quiet then
      insert into public.member_push_queue (user_id, kind, title, body, url) values (r.user_id, v_kind, v_title, left(v_body || coalesce(' · Ref ' || p_ref, ''), 300), v_url);
    end if;
    insert into public.admin_notification_log (event_key, user_id, notification_id, title, ref, url, resource_type, resource_id, urgent, pushed)
      values (p_event, r.user_id, v_notification, v_title, p_ref, v_url, p_resource_type, p_resource_id, r.urgent, not v_quiet);
    v_count := v_count + 1;
  end loop;
  return v_count;
end $$;

-- 4. Google sign-ins confirm admin mode without a password ----------------------

alter table public.staff_step_up_sessions drop constraint if exists staff_step_up_sessions_method_check;
alter table public.staff_step_up_sessions
  add constraint staff_step_up_sessions_method_check check (method in ('password', 'fresh_sign_in', 'google'));

-- 5. Business ownership: visible and transferable -------------------------------

create or replace function public.staff_business_owners(p_ids uuid[])
returns table(business_id uuid, owner_user_id uuid, owner_email text, owner_name text, owner_handle text, owner_is_staff boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.has_capability('business.review') then
    raise exception using errcode = '42501', message = 'business_review_required';
  end if;
  return query
    select b.id, b.owner_user_id, u.email::text, pr.display_name, pr.handle::text,
           exists(select 1 from public.staff_profiles s where s.user_id = b.owner_user_id)
      from public.businesses b
      left join auth.users u on u.id = b.owner_user_id
      left join public.profiles pr on pr.user_id = b.owner_user_id
     where b.id = any(coalesce(p_ids, '{}'::uuid[]));
end;
$$;

revoke all on function public.staff_business_owners(uuid[]) from public, anon;
grant execute on function public.staff_business_owners(uuid[]) to authenticated;

-- p_account: the new owner's email, @handle or account id. Any member account
-- qualifies (staff or not); it needs a live member profile.
create or replace function public.staff_business_transfer(p_business_id uuid, p_account text, p_reason text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_key text := lower(btrim(coalesce(p_account, '')));
  v_reason text := left(btrim(coalesce(p_reason, '')), 500);
  v_target uuid;
  v_before uuid;
  v_name text;
begin
  if v_actor is null or not public.has_capability('business.review') then
    raise exception using errcode = '42501', message = 'business_transfer_forbidden';
  end if;
  if char_length(v_reason) < 5 then
    raise exception using errcode = '22023', message = 'reason_required';
  end if;
  if v_key = '' or char_length(v_key) > 254 then
    raise exception using errcode = '22023', message = 'account_required';
  end if;

  select b.owner_user_id, b.name into v_before, v_name
    from public.businesses b
   where b.id = p_business_id and b.deleted_at is null
   for update;
  if v_name is null then
    raise exception using errcode = 'P0002', message = 'business_not_found';
  end if;

  if v_key ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    v_target := v_key::uuid;
  elsif position('@' in v_key) > 1 then
    select u.id into v_target from auth.users u where lower(u.email) = v_key limit 1;
  else
    select pr.user_id into v_target from public.profiles pr where lower(pr.handle::text) = ltrim(v_key, '@') limit 1;
  end if;

  if v_target is null or not exists (
    select 1 from public.profiles pr where pr.user_id = v_target and pr.deleted_at is null
  ) then
    raise exception using errcode = 'P0002', message = 'account_not_found';
  end if;
  if v_target = v_before then
    raise exception using errcode = '22023', message = 'already_owner';
  end if;

  update public.businesses set owner_user_id = v_target where id = p_business_id;

  perform public.audit_event('staff', 'business.owner_transfer', 'business', p_business_id, 'success',
    jsonb_build_object('from_user_id', v_before, 'to_user_id', v_target, 'reason', v_reason));

  perform public.member_notify(v_target, 'business_status', left('You now manage ' || v_name, 140),
    'An EPE LAWA admin linked ' || v_name || ' to your account. You can update it from your dashboard.',
    '/dashboard/businesses', 'business', p_business_id, false);
  if v_before is not null then
    perform public.member_notify(v_before, 'business_status', left(v_name || ' moved to another account', 140),
      'An EPE LAWA admin moved ' || v_name || ' to another account. Contact support if this looks wrong.',
      '/dashboard/businesses', 'business', p_business_id, false);
  end if;
  return v_target;
end;
$$;

revoke all on function public.staff_business_transfer(uuid, text, text) from public, anon;
grant execute on function public.staff_business_transfer(uuid, text, text) to authenticated;
