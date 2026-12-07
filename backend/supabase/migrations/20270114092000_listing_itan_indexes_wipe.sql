-- Follow-up to listings_plans_itan_support_alerts (schema rules from backend/tests/schema.test.mjs).
--
-- 1. Indexes for the new foreign keys (faster deletes of accounts, orders and
--    stories, and the rule "every foreign key is indexed").
-- 2. updated_at kept by the shared set_updated_at() trigger on the new tables.
-- 3. Admin -> Danger zone -> "Delete all data" truncates businesses and
--    business_photos; the new listing orders, payments, events and photo
--    reports point at them, which made that TRUNCATE fail. They are content,
--    so the wipe now includes them, plus Itan stories and the admin alert log.
--    Plans, add-ons, promo codes, Itan towns/categories and alert rules are
--    settings and are kept.

create index if not exists admin_notification_overrides_user_idx on public.admin_notification_overrides (user_id);
create index if not exists admin_notification_rules_role_idx on public.admin_notification_rules (role_id);
create index if not exists admin_notification_rules_escalate_role_idx on public.admin_notification_rules (escalate_role_id) where escalate_role_id is not null;
create index if not exists app_settings_updated_by_idx on public.app_settings (updated_by) where updated_by is not null;
create index if not exists business_photo_reports_reporter_idx on public.business_photo_reports (reporter_id);
create index if not exists business_photos_reviewed_by_idx on public.business_photos (reviewed_by) where reviewed_by is not null;
create index if not exists itan_stories_category_idx on public.itan_stories (category_id) where category_id is not null;
create index if not exists itan_stories_town_idx on public.itan_stories (town_id) where town_id is not null;
create index if not exists itan_stories_created_by_idx on public.itan_stories (created_by) where created_by is not null;
create index if not exists itan_stories_updated_by_idx on public.itan_stories (updated_by) where updated_by is not null;
create index if not exists listing_order_events_actor_idx on public.listing_order_events (actor_id) where actor_id is not null;
create index if not exists listing_order_payments_order_idx on public.listing_order_payments (order_id);
create index if not exists listing_order_payments_recorded_by_idx on public.listing_order_payments (recorded_by) where recorded_by is not null;
create index if not exists listing_orders_owner_viewed_by_idx on public.listing_orders (owner_viewed_by) where owner_viewed_by is not null;
create index if not exists listing_orders_plan_idx on public.listing_orders (plan_id) where plan_id is not null;
create index if not exists listing_plans_category_idx on public.listing_plans (category_id) where category_id is not null;

do $t$
declare t text;
begin
  foreach t in array array['admin_notification_prefs', 'admin_notification_rules', 'app_settings', 'itan_stories', 'listing_orders', 'listing_plans'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_set_updated_at', t);
    execute format('create trigger %I before update on public.%I for each row execute function public.set_updated_at()', t || '_set_updated_at', t);
  end loop;
end $t$;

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
  -- subscribers, devices, notification preferences, topic follows, member
  -- follows, bans and blocks, sign-in email records, listing plans, add-ons and
  -- promo codes, Itan towns and categories, and admin alert rules.
  truncate table
    -- news and comments
    public.articles, public.article_versions, public.article_version_tags, public.article_likes,
    public.article_views, public.article_correction_reports, public.ai_article_meta, public.ai_news_seen,
    public.saved_articles, public.comments, public.comment_votes, public.comment_guest_votes, public.comment_reports,
    -- Village Square
    public.forum_threads, public.forum_posts, public.forum_reactions, public.forum_reports, public.forum_thread_reads,
    public.forum_polls, public.forum_poll_options, public.forum_poll_votes,
    public.forum_thread_follows, public.forum_post_revisions,
    -- private messages (member content, like posts)
    public.dm_conversations, public.dm_participants, public.dm_messages,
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
    public.site_visits, public.reader_presence, public.admin_activity_log, public.admin_activity_summaries,
    public.audit_events, public.ai_activity, public.ai_runs, public.ai_model_calls, public.ai_admin_chat_messages,
    public.ai_admin_chat_actions, public.ai_tick_nonces, public.cron_job_history, public.stream_status_checks,
    public.form_rate_buckets
  restart identity;

  -- The audit log starts again with this one line.
  perform public.audit_event('staff', 'danger.wipe_content', 'site', null, 'success', '{}'::jsonb);
end;
$$;

revoke all on function public.admin_danger_wipe_content(text) from public, anon;
grant execute on function public.admin_danger_wipe_content(text) to authenticated;
