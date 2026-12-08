-- Durable audit evidence (item 16).
--
-- 1. The audit trail is append-only in the database itself, not only by
--    grants: no UPDATE, DELETE or TRUNCATE, even for the service role or a
--    security-definer function. Two narrow exceptions keep the existing
--    contracts working:
--      - the foreign key that detaches a deleted account (actor_id -> null,
--        nothing else changed), and
--      - the documented 24-month retention (rows older than 24 months may be
--        deleted).
-- 2. "Delete all data" (Danger zone) no longer wipes the audit trail or the
--    staff activity log, and its audit line records how much was removed.
-- 3. Deleting a member writes its evidence first, inside the same
--    transaction: a SHA-256 of the email (not the email), when the account was
--    created, and how many rows were handed to the deleting staff member or
--    cleared. Before, the line was written last with no details at all.

create or replace function public.audit_events_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'TRUNCATE' then
    raise exception using errcode = '42501', message = 'audit_events_append_only';
  end if;
  if tg_op = 'DELETE' then
    if old.created_at < now() - interval '24 months' then
      return old;
    end if;
    raise exception using errcode = '42501', message = 'audit_events_append_only';
  end if;
  -- UPDATE: only "on delete set null" detaching a deleted account.
  if old.actor_id is not null and new.actor_id is null
     and (to_jsonb(new) - 'actor_id') = (to_jsonb(old) - 'actor_id') then
    return new;
  end if;
  raise exception using errcode = '42501', message = 'audit_events_append_only';
end;
$$;

revoke all on function public.audit_events_guard() from public, anon, authenticated;

drop trigger if exists audit_events_append_only on public.audit_events;
create trigger audit_events_append_only
  before update or delete on public.audit_events
  for each row execute function public.audit_events_guard();

drop trigger if exists audit_events_no_truncate on public.audit_events;
create trigger audit_events_no_truncate
  before truncate on public.audit_events
  for each statement execute function public.audit_events_guard();

-- 2 ─ Danger zone: keep the evidence ─────────────────────────────────────────
create or replace function public.admin_danger_wipe_content(p_confirm text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  evidence jsonb;
begin
  if auth.uid() is null or not public.staff_roles_authorized() then
    raise exception using errcode = '42501', message = 'forbidden';
  end if;
  if coalesce(p_confirm, '') <> 'DELETE ALL DATA' then raise exception 'confirmation_mismatch'; end if;

  -- Durable evidence: how much was removed, counted before anything goes.
  select jsonb_build_object(
    'articles', (select count(*) from public.articles),
    'comments', (select count(*) from public.comments),
    'chat_messages', (select count(*) from public.chat_messages),
    'chat_conversations', (select count(*) from public.chat_conversations where kind <> 'general'),
    'businesses', (select count(*) from public.businesses),
    'listing_orders', (select count(*) from public.listing_orders),
    'events', (select count(*) from public.events),
    'itan_stories', (select count(*) from public.itan_stories),
    'notifications', (select count(*) from public.notifications),
    'support_tickets', (select count(*) from public.support_tickets),
    'forum_threads_archived', (select count(*) from archive.forum_threads)
  ) into evidence;

  -- Kept on purpose: accounts and profiles, staff, roles and capabilities,
  -- every settings table (site pages, AI, push schedule, maintenance, stream,
  -- chat limits and word filters), categories, tags, authors, radio programmes
  -- and schedule, newsletter subscribers, devices and encryption keys,
  -- notification preferences, privacy choices, topic follows, member follows,
  -- bans and blocks, sign-in email records, listing plans, add-ons and promo
  -- codes, Itan towns and categories, and admin alert rules. The General Group
  -- itself is kept (its messages go).
  truncate table
    -- news and comments
    public.articles, public.article_versions, public.article_version_tags, public.article_likes,
    public.article_views, public.article_correction_reports, public.ai_article_meta, public.ai_news_seen,
    public.saved_articles, public.comments, public.comment_votes, public.comment_guest_votes, public.comment_reports,
    -- the retired forum (archive)
    archive.forum_threads, archive.forum_posts, archive.forum_reactions, archive.forum_reports, archive.forum_thread_reads,
    archive.forum_polls, archive.forum_poll_options, archive.forum_poll_votes,
    archive.forum_thread_follows, archive.forum_post_revisions,
    -- chats (member content, like posts)
    public.chat_messages, public.chat_envelopes, public.chat_hidden_messages, public.chat_reactions, public.chat_stars,
    public.chat_poll_votes, public.chat_pins, public.chat_reports, public.chat_moderation_actions, public.chat_join_requests,
    public.chat_lookup_log,
    -- businesses and orders
    public.businesses, public.business_ad_slots, public.business_claims, public.business_contact_clicks,
    public.business_featured, public.business_photos, public.business_reviews, public.business_review_moderation_history,
    public.business_verifications, public.products, public.orders, public.order_items, public.order_status_history,
    public.delivery_requests, public.payments, public.payment_events,
    -- paid listing orders, their payments and history, photo reports
    public.listing_orders, public.listing_order_payments, public.listing_order_events, public.business_photo_reports,
    -- community
    public.events, public.history_contributions, public.history_correction_requests, public.history_records,
    public.history_record_sources, public.people, public.people_corrections, public.people_offices, public.people_sources,
    public.people_verifications, public.tourism_destinations, public.tourism_submissions, public.job_postings,
    public.job_applications, public.site_polls, public.site_poll_options, public.site_poll_votes,
    public.map_correction_submissions, public.map_verified_knowledge, public.map_assistant_answers,
    public.itan_stories,
    -- live, radio and media
    public.live_broadcasts, public.live_broadcast_likes, public.live_recordings, public.news_ticker,
    public.episodes, public.radio_song_requests, public.radio_rights_records, public.media_assets,
    public.storage_compressed, public.storage_jobs,
    -- inboxes and moderation history
    public.notifications, public.member_push_queue, public.admin_notification_log, public.support_tickets, public.support_ticket_messages, public.moderation_actions,
    public.moderation_appeals, public.private_enquiries, public.newsletter_pending_confirmations,
    public.newsletter_request_cooldowns, public.push_scheduled_sends,
    -- activity and logs
    public.site_visits, public.reader_presence, public.admin_activity_summaries,
    public.ai_activity, public.ai_runs, public.ai_model_calls, public.ai_admin_chat_messages,
    public.ai_admin_chat_actions, public.ai_tick_nonces, public.cron_job_history, public.stream_status_checks,
    public.form_rate_buckets
  restart identity;
  -- Member groups, DMs and channels are member content too; the General Group stays.
  delete from public.chat_conversations where kind <> 'general';
  update public.chat_conversations set last_message_at = null where kind = 'general';

  -- The audit trail and the staff activity log are evidence, not content: they
  -- are kept (20270119090000), and this line says what the wipe removed.
  perform public.audit_event('staff', 'danger.wipe_content', 'site', null, 'success', evidence);
end;
$$;

revoke all on function public.admin_danger_wipe_content(text) from public, anon;
grant execute on function public.admin_danger_wipe_content(text) to authenticated;

-- 3 ─ Member delete: evidence first ──────────────────────────────────────────
create or replace function public.admin_member_delete(p_user_id uuid, p_confirm_email text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  ref record;
  actor uuid := auth.uid();
  target_email text;
  target_created timestamptz;
  n bigint;
  reassigned jsonb := '{}'::jsonb;
  cleared jsonb := '{}'::jsonb;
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
  -- to_jsonb: read created_at without depending on the exact auth.users shape.
  select lower(u.email), (to_jsonb(u) ->> 'created_at')::timestamptz into target_email, target_created from auth.users u where u.id = p_user_id;

  -- Rows that point at this person without "on delete cascade/set null" would
  -- block the delete. Optional links are cleared; required ones (who wrote an
  -- article, who made a decision) are handed to the staff member deleting, so
  -- the site's records stay whole. Count them first, for the evidence.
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
    execute format('select count(*) from %s where %I = $1', ref.tbl, ref.col) into n using p_user_id;
    if n > 0 then
      if ref.required then
        reassigned := reassigned || jsonb_build_object(format('%s.%s', ref.tbl, ref.col), n);
      else
        cleared := cleared || jsonb_build_object(format('%s.%s', ref.tbl, ref.col), n);
      end if;
    end if;
  end loop;

  -- The evidence is written before anything changes (same transaction: if the
  -- delete fails, neither happens).
  perform public.audit_event('staff', 'member.delete', 'member', p_user_id, 'success', jsonb_build_object(
    'email_sha256', encode(sha256(convert_to(target_email, 'UTF8')), 'hex'),
    'account_created', target_created,
    'reassigned_to_actor', reassigned,
    'cleared', cleared
  ));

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
end;
$$;

revoke all on function public.admin_member_delete(uuid, text) from public, anon;
grant execute on function public.admin_member_delete(uuid, text) to authenticated;
