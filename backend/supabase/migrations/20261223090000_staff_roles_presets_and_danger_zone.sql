-- Staff roles, member removal and the owner's danger zone.
--
-- 1. staff_my_capabilities(): everything the signed-in staff member may do, in
--    one call. The admin website and the app use it to show each role its own
--    dashboard. The owner and admin.access holders get every capability.
-- 2. Preset roles: Super admin, Editor, News reviewer, Support, Business admin,
--    Community manager and Radio manager. They are ordinary roles: the owner can
--    still edit or delete them on the Roles page.
-- 3. staff_member_elevate / staff_member_demote: make a member staff with one
--    role, or turn them back into a normal member. Owner only.
-- 4. admin_member_delete now removes any account except the owner's and your
--    own. Records the person made (articles, decisions, sources) stay and are
--    handed to the person deleting; personal rows go with the account.
-- 5. admin_danger_delete_all_news / admin_danger_wipe_content: owner-only bulk
--    deletes, each behind a typed confirmation phrase. Accounts, staff, roles and
--    every setting stay; content and activity go.

-- 1 ─ capabilities of the signed-in staff member ─────────────────────────────
create or replace function public.staff_my_capabilities()
returns text[]
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select array_agg(c.key order by c.key) from public.capabilities c where public.has_capability(c.key)),
    '{}'::text[]
  ) || case when public.staff_roles_authorized() then array['staff.roles.manage']::text[] else '{}'::text[] end;
$$;

revoke all on function public.staff_my_capabilities() from public, anon;
grant execute on function public.staff_my_capabilities() to authenticated;

-- 2 ─ preset roles ───────────────────────────────────────────────────────────
do $$
declare
  presets constant jsonb := jsonb_build_array(
    jsonb_build_object('name', 'Super admin', 'description', 'Everything in the admin, on the website and in the app. Only the owner can change staff roles.',
      'caps', (select jsonb_agg(key order by key) from public.capabilities)),
    jsonb_build_object('name', 'Editor', 'description', 'Write, edit, publish and take down news. Edit site pages and the breaking-news ticker.',
      'caps', jsonb_build_array('article.create', 'article.review', 'article.publish', 'article.unpublish', 'site.content')),
    jsonb_build_object('name', 'News reviewer', 'description', 'Check stories before they go out, send them back for changes, and handle reader corrections.',
      'caps', jsonb_build_array('article.review', 'article.unpublish')),
    jsonb_build_object('name', 'Support', 'description', 'Answer help requests, decide appeals and look after the Village Square and comments.',
      'caps', jsonb_build_array('moderation.review')),
    jsonb_build_object('name', 'Business admin', 'description', 'Approve businesses, claims and reviews, and run business adverts.',
      'caps', jsonb_build_array('business.review', 'advertising.manage')),
    jsonb_build_object('name', 'Community manager', 'description', 'Events, map suggestions, town history, tourism and Who is Who.',
      'caps', jsonb_build_array('events.review', 'map.review', 'history.review', 'tourism.review', 'people.manage')),
    jsonb_build_object('name', 'Radio manager', 'description', 'Radio programmes, schedule, presenters and song requests.',
      'caps', jsonb_build_array('radio.manage'))
  );
  preset jsonb;
  role_id uuid;
begin
  for preset in select * from jsonb_array_elements(presets) loop
    select id into role_id from public.staff_roles where lower(name) = lower(preset->>'name');
    if role_id is null then
      insert into public.staff_roles(name, description) values (preset->>'name', preset->>'description') returning id into role_id;
      insert into public.staff_role_capabilities(role_id, capability)
        select role_id, cap from jsonb_array_elements_text(coalesce(preset->'caps', '[]'::jsonb)) cap
        join public.capabilities c on c.key = cap
        on conflict do nothing;
    end if;
  end loop;
end $$;

-- 3 ─ make someone staff, or a member again ──────────────────────────────────
create or replace function public.staff_member_elevate(p_user_id uuid, p_role_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not public.staff_roles_authorized() then
    raise exception using errcode = '42501', message = 'role_management_forbidden';
  end if;
  if p_user_id is null or p_user_id = auth.uid() then raise exception 'self_assignment_forbidden'; end if;
  if public.is_primary_administrator(p_user_id) then
    raise exception using errcode = '42501', message = 'primary_admin_immutable';
  end if;
  if not exists (select 1 from auth.users u where u.id = p_user_id and u.email_confirmed_at is not null) then
    raise exception 'member_not_verified';
  end if;
  if not exists (select 1 from public.staff_roles r where r.id = p_role_id) then raise exception 'role_not_found'; end if;

  insert into public.staff_profiles(user_id, is_active) values (p_user_id, true)
    on conflict (user_id) do update set is_active = true;
  -- One preset role at a time keeps "what can this person do?" obvious.
  delete from public.staff_role_assignments where user_id = p_user_id and role_id <> p_role_id;
  insert into public.staff_role_assignments(user_id, role_id, assigned_by) values (p_user_id, p_role_id, auth.uid())
    on conflict do nothing;

  perform public.audit_event('staff', 'staff.elevate', 'staff_role', p_role_id, 'success', jsonb_build_object('target_user_id', p_user_id));
end;
$$;

create or replace function public.staff_member_demote(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not public.staff_roles_authorized() then
    raise exception using errcode = '42501', message = 'role_management_forbidden';
  end if;
  if p_user_id is null or p_user_id = auth.uid() then raise exception 'self_assignment_forbidden'; end if;
  if public.is_primary_administrator(p_user_id) then
    raise exception using errcode = '42501', message = 'primary_admin_immutable';
  end if;
  if not exists (select 1 from public.staff_profiles where user_id = p_user_id) then raise exception 'staff_profile_required'; end if;

  -- Roles and single grants go with the staff profile (both cascade).
  delete from public.staff_profiles where user_id = p_user_id;

  perform public.audit_event('staff', 'staff.demote', 'staff_profile', p_user_id, 'success', '{}'::jsonb);
end;
$$;

revoke all on function public.staff_member_elevate(uuid, uuid) from public, anon;
revoke all on function public.staff_member_demote(uuid) from public, anon;
grant execute on function public.staff_member_elevate(uuid, uuid) to authenticated;
grant execute on function public.staff_member_demote(uuid) to authenticated;

-- 4 ─ delete any member account ──────────────────────────────────────────────
create or replace function public.admin_member_delete(p_user_id uuid, p_confirm_email text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  ref record;
  actor uuid := auth.uid();
begin
  if not public.staff_roles_authorized()
     or not exists (select 1 from public.staff_profiles sp where sp.user_id = actor and sp.is_active and not sp.must_change_password) then
    raise exception using errcode = '42501', message = 'forbidden';
  end if;
  if p_user_id is null or p_user_id = actor or public.is_primary_administrator(p_user_id) or not exists (
    select 1 from auth.users u
     where u.id = p_user_id
       and lower(u.email) = lower(trim(coalesce(p_confirm_email, '')))
  ) then
    raise exception 'member_delete_forbidden';
  end if;

  -- Rows that point at this person without "on delete cascade/set null" would
  -- block the delete. Optional links are cleared; required ones (who wrote an
  -- article, who made a decision) are handed to the staff member deleting, so
  -- the site's records stay whole.
  for ref in
    select c.conrelid::regclass as tbl, a.attname as col, a.attnotnull as required
      from pg_constraint c
      join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
     where c.contype = 'f'
       and array_length(c.conkey, 1) = 1
       and c.confdeltype in ('r', 'a')
       and c.connamespace = 'public'::regnamespace
       and (c.confrelid = 'auth.users'::regclass or c.confrelid = 'public.profiles'::regclass)
  loop
    if ref.required then
      execute format('update %s set %I = $1 where %I = $2', ref.tbl, ref.col, ref.col) using actor, p_user_id;
    else
      execute format('update %s set %I = null where %I = $1', ref.tbl, ref.col, ref.col) using p_user_id;
    end if;
  end loop;

  delete from auth.users where id = p_user_id;
  if not found then raise exception 'member_not_found'; end if;

  perform public.audit_event('staff', 'member.delete', 'member', p_user_id, 'success', '{}'::jsonb);
end;
$$;

revoke all on function public.admin_member_delete(uuid, text) from public, anon;
grant execute on function public.admin_member_delete(uuid, text) to authenticated;

-- 5 ─ danger zone ────────────────────────────────────────────────────────────
create or replace function public.admin_danger_delete_all_news(p_confirm text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not public.staff_roles_authorized() then
    raise exception using errcode = '42501', message = 'forbidden';
  end if;
  if coalesce(p_confirm, '') <> 'DELETE ALL NEWS' then raise exception 'confirmation_mismatch'; end if;

  truncate table
    public.articles, public.article_versions, public.article_version_tags, public.article_likes,
    public.article_views, public.article_correction_reports, public.ai_article_meta, public.ai_news_seen,
    public.saved_articles, public.comments, public.comment_votes, public.comment_guest_votes, public.comment_reports;

  perform public.audit_event('staff', 'danger.delete_all_news', 'site', null, 'success', '{}'::jsonb);
end;
$$;

create or replace function public.admin_danger_wipe_content(p_confirm text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not public.staff_roles_authorized() then
    raise exception using errcode = '42501', message = 'forbidden';
  end if;
  if coalesce(p_confirm, '') <> 'DELETE ALL DATA' then raise exception 'confirmation_mismatch'; end if;

  -- Kept on purpose: accounts and profiles, staff, roles and capabilities,
  -- every settings table (site pages, AI, push schedule, maintenance, stream),
  -- categories, tags, authors, radio programmes and schedule, newsletter
  -- subscribers, devices, notification preferences, topic follows, bans and
  -- blocks, and sign-in email records.
  truncate table
    -- news and comments
    public.articles, public.article_versions, public.article_version_tags, public.article_likes,
    public.article_views, public.article_correction_reports, public.ai_article_meta, public.ai_news_seen,
    public.saved_articles, public.comments, public.comment_votes, public.comment_guest_votes, public.comment_reports,
    -- Village Square
    public.forum_threads, public.forum_posts, public.forum_reactions, public.forum_reports, public.forum_thread_reads,
    public.forum_polls, public.forum_poll_options, public.forum_poll_votes,
    -- businesses and orders
    public.businesses, public.business_ad_slots, public.business_claims, public.business_contact_clicks,
    public.business_featured, public.business_photos, public.business_reviews, public.business_review_moderation_history,
    public.business_verifications, public.products, public.orders, public.order_items, public.order_status_history,
    public.delivery_requests, public.payments, public.payment_events,
    -- community
    public.events, public.history_contributions, public.history_correction_requests, public.history_records,
    public.history_record_sources, public.people, public.people_corrections, public.people_offices, public.people_sources,
    public.people_verifications, public.tourism_destinations, public.tourism_submissions, public.job_postings,
    public.job_applications, public.site_polls, public.site_poll_options, public.site_poll_votes,
    public.map_correction_submissions, public.map_verified_knowledge, public.map_assistant_answers,
    -- live, radio and media
    public.live_broadcasts, public.live_broadcast_likes, public.live_recordings, public.news_ticker,
    public.episodes, public.radio_song_requests, public.radio_rights_records, public.media_assets,
    public.storage_compressed, public.storage_jobs,
    -- inboxes and moderation history
    public.notifications, public.support_tickets, public.support_ticket_messages, public.moderation_actions,
    public.moderation_appeals, public.private_enquiries, public.newsletter_pending_confirmations,
    public.newsletter_request_cooldowns, public.push_scheduled_sends,
    -- activity and logs
    public.site_visits, public.reader_presence, public.admin_activity_log, public.admin_activity_summaries,
    public.audit_events, public.ai_activity, public.ai_runs, public.ai_model_calls, public.ai_admin_chat_messages,
    public.ai_admin_chat_actions, public.ai_tick_nonces, public.cron_job_history, public.stream_status_checks,
    public.form_rate_buckets
  restart identity;

  -- The audit log starts again with this one line.
  perform public.audit_event('staff', 'danger.wipe_content', 'site', null, 'success', '{}'::jsonb);
end;
$$;

revoke all on function public.admin_danger_delete_all_news(text) from public, anon;
revoke all on function public.admin_danger_wipe_content(text) from public, anon;
grant execute on function public.admin_danger_delete_all_news(text) to authenticated;
grant execute on function public.admin_danger_wipe_content(text) to authenticated;
