-- Turn 101 (§18 and extras):
--   1. System and admin alerts reach only the Owner, Super admins and Developers,
--      in plain words (no database error text), and never a regular member.
--   2. "Ticket replies" get their own notification switch; listing updates keep
--      the "submissions" switch and chat the "messages" switch.
--   3. The bell badge updates in real time (a private nudge per member).
--   4. Members edit their own listings; edits to an approved listing go live
--      straight away (auto-approved) and are logged and announced to staff.
--   5. A listing that goes live (approved) is added to the ad carousel and the
--      Featured strip automatically until it ends; pausing or expiry removes it.
--   6. Ads added, paused or removed on the Ads desk show or disappear at once
--      on every open app and website (public realtime nudge).

-- ---------------------------------------------------------------------------
-- 1. System alerts: Owner, Super admin and Developer only.
-- ---------------------------------------------------------------------------
create or replace function public.ops_alert_recipients()
returns table (user_id uuid)
language sql
stable
security definer
set search_path to ''
as $$
  select distinct p.user_id
  from public.staff_profiles p
  join auth.users u on u.id = p.user_id
  where p.is_active
    and u.email_confirmed_at is not null
    and (
      lower(u.email) in ('info.epelawa@gmail.com', 'admin.epelawa@gmail.com')
      or exists (
        select 1 from public.staff_role_assignments a join public.staff_roles r on r.id = a.role_id
        where a.user_id = p.user_id and r.name in ('Owner', 'Super admin', 'Developer'))
    );
$$;
revoke all on function public.ops_alert_recipients() from public, anon, authenticated;

-- Plain words only: technical detail stays on the Backups desk, never in a notification.
create or replace function public.plain_alert_text(p_text text)
returns text
language sql
immutable
set search_path to ''
as $$
  select left(btrim(regexp_replace(
    split_part(split_part(split_part(split_part(coalesce(p_text, ''), 'ERROR:', 1), 'SQLSTATE', 1), 'Error:', 1), E'\n', 1),
    '\s+', ' ', 'g')), 300);
$$;
revoke all on function public.plain_alert_text(text) from public, anon, authenticated;

create or replace function public.ops_notify_admins(p_title text, p_body text, p_url text)
returns integer
language plpgsql
security definer
set search_path to ''
as $$
declare
  sent integer := 0;
  recipient uuid;
  v_body text := coalesce(nullif(public.plain_alert_text(p_body), ''), 'Open the admin for details.');
  v_kind text := case when p_title ilike 'urgent%' then 'admin_urgent' else 'admin_alert' end;
begin
  for recipient in
    select r.user_id from public.ops_alert_recipients() r
    where exists (select 1 from public.profiles p where p.user_id = r.user_id and p.deleted_at is null)
  loop
    begin
      insert into public.notifications (user_id, kind, title, body, url)
      values (recipient, v_kind, left(public.plain_alert_text(p_title), 140), v_body, p_url);
      sent := sent + 1;
    exception when others then
      null;
    end;
  end loop;
  return sent;
end;
$$;
revoke all on function public.ops_notify_admins(text, text, text) from public, anon, authenticated;

-- The restore-test and usage alerts say what happened in plain words; the
-- technical detail and numbers stay on the Backups desk.
do $$
declare v_def text;
begin
  v_def := pg_get_functiondef('public.ops_record_restore_drill(text, boolean, integer, bigint, jsonb, integer, text, text)'::regprocedure);
  v_def := replace(v_def, $q$' || coalesce(p_detail, '') || ' Open Backups for details.'$q$, $q$Open Backups for details.'$q$);
  if position($q$coalesce(p_detail, '') ||$q$ in v_def) > 0 then raise exception 'ops_record_restore_drill shape changed'; end if;
  execute v_def;
  v_def := pg_get_functiondef('public.ops_usage_check()'::regprocedure);
  v_def := replace(v_def, $q$      message,
      '/admin/backups'$q$, $q$      coalesce(nullif(m.label, ''), 'Usage') || ' is getting close to its limit. Open Backups for details.',
      '/admin/backups'$q$);
  if position('close to its limit' in v_def) = 0 then raise exception 'ops_usage_check shape changed'; end if;
  execute v_def;
end $$;

-- System events (system.*) on the admin alert rules follow the same rule.
do $$
declare v_def text;
begin
  v_def := pg_get_functiondef('public.staff_notify(text, text, text, text, text, text, uuid, uuid, boolean)'::regprocedure);
  if position('ops_alert_recipients' in v_def) = 0 then
    v_def := replace(v_def, E'    where s.is_active\n',
      E'    where s.is_active\n      and (p_event not like ''system.%'' or p_only_user is not null or s.user_id in (select x.user_id from public.ops_alert_recipients() x))\n');
    v_def := replace(v_def, $q$v_body text := left(btrim(coalesce(nullif(p_body, ''), 'Open the admin to see it.')), 900);$q$,
      $q$v_body text := coalesce(nullif(public.plain_alert_text(p_body), ''), 'Open the admin to see it.');$q$);
    if position('ops_alert_recipients' in v_def) = 0 or position('plain_alert_text' in v_def) = 0 then raise exception 'staff_notify shape changed'; end if;
    execute v_def;
  end if;
exception when undefined_function then null;
end $$;

-- Earlier system alerts (sent as member messages with an /admin link) leave the
-- inbox of anyone who should not have them; the right people keep them as admin alerts.
delete from public.notifications n
where n.kind = 'admin_message' and n.url like '/admin/%'
  and not exists (select 1 from public.ops_alert_recipients() r where r.user_id = n.user_id);
update public.notifications n
  set kind = case when n.title like 'Urgent:%' then 'admin_urgent' else 'admin_alert' end,
      body = case when n.title like 'Urgent: the restore test%' then 'The newest backup could not be restored cleanly into a test database. Open Backups for details.' else n.body end
where n.kind = 'admin_message' and n.url like '/admin/%';
delete from public.member_push_queue q where q.kind = 'admin_message' and q.url like '/admin/%' and q.status = 'pending';

-- ---------------------------------------------------------------------------
-- 2. Ticket replies get their own switch.
-- ---------------------------------------------------------------------------
alter table public.notification_preferences add column if not exists in_app_support boolean not null default true;
alter table public.notification_preferences add column if not exists push_support boolean not null default true;
grant select (in_app_support, push_support), insert (in_app_support, push_support), update (in_app_support, push_support)
  on table public.notification_preferences to authenticated;

do $$
declare v_def text;
begin
  v_def := pg_get_functiondef('public.member_notify(uuid, text, text, text, text, text, uuid, boolean)'::regprocedure);
  if position('np.in_app_support' in v_def) = 0 then
    v_def := replace(v_def, $q$when p_kind = 'support_reply' then 'messages'$q$, $q$when p_kind = 'support_reply' then 'support'$q$);
    v_def := replace(v_def, $q$when 'submissions' then np.in_app_submissions$q$, $q$when 'submissions' then np.in_app_submissions when 'support' then np.in_app_support$q$);
    v_def := replace(v_def, $q$when 'submissions' then np.push_submissions$q$, $q$when 'submissions' then np.push_submissions when 'support' then np.push_support$q$);
    v_def := replace(v_def, $q$v_push := v_group in ('messages', 'submissions');$q$, $q$v_push := v_group in ('messages', 'submissions', 'support');$q$);
    if position('np.push_support' in v_def) = 0 then raise exception 'member_notify shape changed'; end if;
    execute v_def;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 3. Real-time bell: a private nudge on the member's own topic (already
--    authorised for them by chat_realtime_topic_allowed).
-- ---------------------------------------------------------------------------
create or replace function public.notifications_nudge()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  begin
    perform realtime.send(jsonb_build_object('event', lower(tg_op)), 'notifications', 'chat-user:' || coalesce(new.user_id, old.user_id)::text, true);
  exception when others then null;
  end;
  return null;
end $$;
revoke all on function public.notifications_nudge() from public, anon, authenticated;
drop trigger if exists notifications_nudge on public.notifications;
create trigger notifications_nudge after insert or update of read_at on public.notifications
  for each row execute function public.notifications_nudge();

-- ---------------------------------------------------------------------------
-- 4. Owners edit their listings. An approved listing stays live (auto-approved);
--    a declined one goes back for review; one waiting for review stays waiting.
-- ---------------------------------------------------------------------------
insert into public.admin_notification_events (key, label, description, urgent, sort_order) values
  ('listing.edited', 'Listing edited by its owner', 'An owner changed a live listing; the change is already live', false, 15)
on conflict (key) do nothing;
insert into public.admin_notification_rules (event_key, role_id, enabled, urgent)
select 'listing.edited', r.id, true, false from public.staff_roles r where r.name in ('Owner', 'Super admin', 'Business admin')
on conflict do nothing;

create or replace function public.member_business_update(
  p_business_id uuid, p_name text, p_category_id uuid, p_description text, p_area text, p_address text,
  p_landmark text, p_phone text, p_whatsapp text, p_email text, p_website text
)
returns text
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_owner uuid;
  v_status text;
  v_name text := btrim(coalesce(p_name, ''));
  v_next text;
begin
  if auth.uid() is null then raise exception using errcode = '42501', message = 'not_authenticated'; end if;
  if public.is_member_banned() then raise exception using errcode = '42501', message = 'member_not_active'; end if;
  select b.owner_user_id, b.status into v_owner, v_status from public.businesses b where b.id = p_business_id and b.deleted_at is null for update;
  if not found or v_owner is distinct from auth.uid() then raise exception using errcode = '42501', message = 'not_business_owner'; end if;
  if v_status not in ('published', 'submitted', 'reviewing', 'rejected', 'delisted') then raise exception using errcode = '22023', message = 'business_not_editable'; end if;
  if char_length(v_name) not between 2 and 160
     or char_length(coalesce(p_description, '')) > 4000 or char_length(coalesce(p_area, '')) > 160
     or char_length(coalesce(p_address, '')) > 300 or char_length(coalesce(p_landmark, '')) > 200
     or char_length(coalesce(p_phone, '')) > 24 or char_length(coalesce(p_whatsapp, '')) > 24
     or char_length(coalesce(p_email, '')) > 254 or char_length(coalesce(p_website, '')) > 2048
     or (nullif(btrim(coalesce(p_website, '')), '') is not null and p_website !~ '^https://')
  then raise exception using errcode = '22023', message = 'business_fields_invalid'; end if;
  if not exists (select 1 from public.business_categories c where c.id = p_category_id and c.is_active) then
    raise exception using errcode = '22023', message = 'business_category_invalid';
  end if;
  v_next := case when v_status = 'rejected' then 'submitted' else v_status end;
  update public.businesses set
    name = v_name, category_id = p_category_id,
    description = nullif(btrim(coalesce(p_description, '')), ''), area = nullif(btrim(coalesce(p_area, '')), ''),
    address = nullif(btrim(coalesce(p_address, '')), ''), landmark = nullif(btrim(coalesce(p_landmark, '')), ''),
    phone = nullif(btrim(coalesce(p_phone, '')), ''), whatsapp = nullif(btrim(coalesce(p_whatsapp, '')), ''),
    email = nullif(btrim(coalesce(p_email, '')), ''), website = nullif(btrim(coalesce(p_website, '')), ''),
    status = v_next, review_note = case when v_status = 'rejected' then null else review_note end, updated_at = now()
  where id = p_business_id;
  perform public.audit_event('member', 'business.edit', 'business', p_business_id, 'success',
    jsonb_build_object('business_id', p_business_id, 'from', v_status, 'to', v_next, 'auto_approved', v_status = 'published'));
  if v_status = 'published' then
    begin
      perform public.staff_notify('listing.edited', 'Listing edited: ' || left(v_name, 80), 'The owner changed this listing. The change is live.',
        '/admin/business-review', null, 'business', p_business_id, null, false);
    exception when others then null;
    end;
  end if;
  return case when v_status = 'published' then 'live' when v_next = 'submitted' then 'review' else v_next end;
end $$;
revoke all on function public.member_business_update(uuid, text, uuid, text, text, text, text, text, text, text, text) from public, anon;
grant execute on function public.member_business_update(uuid, text, uuid, text, text, text, text, text, text, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Live listings go into the ad carousel and Featured until they end.
-- ---------------------------------------------------------------------------
alter table public.business_ad_slots add column if not exists source text not null default 'staff' check (source in ('staff', 'listing'));
alter table public.business_ad_slots add column if not exists auto_until timestamptz;

create or replace view public.business_ad_carousel as
  select s.id as slot_id, s.position, b.id as business_id, b.slug, b.name,
         left(coalesce(b.description, ''), 220) as description, b.area,
         b.logo_key, c.label as category_label
  from public.business_ad_slots s
  join public.businesses b on b.id = s.business_id
  join public.business_categories c on c.id = b.category_id
  where s.is_active and (s.auto_until is null or s.auto_until > now()) and b.status = 'published' and b.deleted_at is null
  order by s.position, s.created_at;
revoke all on public.business_ad_carousel from public, anon, authenticated;
grant select on public.business_ad_carousel to anon, authenticated;

create or replace function public.listing_order_promote()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_live boolean := new.status in ('live', 'expiring_soon') and new.ends_at is not null and new.ends_at > now();
begin
  if v_live then
    -- Staff-placed slots stay as the desk set them; listing slots follow the order.
    insert into public.business_ad_slots (business_id, position, is_active, source, auto_until)
      values (new.business_id, 500, true, 'listing', new.ends_at)
      on conflict (business_id) do update set
        is_active = case when public.business_ad_slots.source = 'listing' then true else public.business_ad_slots.is_active end,
        auto_until = case when public.business_ad_slots.source = 'listing' then excluded.auto_until else public.business_ad_slots.auto_until end;
    update public.business_featured set ends_at = new.ends_at
      where business_id = new.business_id and payment_id is null and ends_at > now() and starts_at < new.ends_at;
    if not found then
      insert into public.business_featured (business_id, starts_at, ends_at)
        select new.business_id, now(), new.ends_at
        where not exists (select 1 from public.business_featured f where f.business_id = new.business_id and f.ends_at > now());
    end if;
  elsif new.status in ('paused', 'expired', 'cancelled', 'rejected')
        and not exists (select 1 from public.listing_orders x where x.business_id = new.business_id and x.id <> new.id and x.status in ('live', 'expiring_soon')) then
    update public.business_ad_slots set is_active = false, auto_until = least(coalesce(auto_until, now()), now())
      where business_id = new.business_id and source = 'listing';
    update public.business_featured set ends_at = greatest(starts_at + interval '1 second', now())
      where business_id = new.business_id and payment_id is null and ends_at > now();
  end if;
  return null;
exception when others then
  -- Promotion must never stop a listing from going live or ending.
  return null;
end $$;
revoke all on function public.listing_order_promote() from public, anon, authenticated;
drop trigger if exists listing_order_promote on public.listing_orders;
create trigger listing_order_promote after insert or update of status, ends_at on public.listing_orders
  for each row execute function public.listing_order_promote();

-- Listings live right now get their slot and Featured window too.
update public.listing_orders set ends_at = ends_at where status in ('live', 'expiring_soon') and ends_at > now();

-- ---------------------------------------------------------------------------
-- 6. Ads change at once everywhere: a public nudge ("ads" topic) on any change.
-- ---------------------------------------------------------------------------
create or replace function public.ads_nudge()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  begin
    perform realtime.send(jsonb_build_object('table', tg_table_name), 'changed', 'public-ads', false);
  exception when others then null;
  end;
  return null;
end $$;
revoke all on function public.ads_nudge() from public, anon, authenticated;
drop trigger if exists ads_nudge on public.business_ad_slots;
create trigger ads_nudge after insert or update or delete on public.business_ad_slots
  for each statement execute function public.ads_nudge();
drop trigger if exists ads_nudge on public.business_featured;
create trigger ads_nudge after insert or update or delete on public.business_featured
  for each statement execute function public.ads_nudge();
