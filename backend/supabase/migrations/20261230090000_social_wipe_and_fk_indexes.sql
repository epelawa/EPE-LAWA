-- Follow-up to member_social_and_forum_upgrade.
--
-- 1. Admin → Danger zone → "Delete all data" truncates the forum tables. The new
--    tables that point at them (thread follows, post revisions, solved answer)
--    made that TRUNCATE fail ("cannot truncate a table referenced in a foreign
--    key constraint"). The wipe now includes them, plus private messages and the
--    member push queue. Member follows are kept, like topic follows and blocks.
-- 2. Indexes for the three new foreign keys that had none (faster deletes of
--    accounts and posts, and the schema rule "every foreign key is indexed").

create index if not exists dm_conversations_user_high_idx on public.dm_conversations (user_high);
create index if not exists dm_conversations_created_by_idx on public.dm_conversations (created_by) where created_by is not null;
create index if not exists forum_threads_solved_post_idx on public.forum_threads (solved_post_id) where solved_post_id is not null;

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
  -- follows, bans and blocks, and sign-in email records.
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
    public.notifications, public.member_push_queue, public.support_tickets, public.support_ticket_messages, public.moderation_actions,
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
