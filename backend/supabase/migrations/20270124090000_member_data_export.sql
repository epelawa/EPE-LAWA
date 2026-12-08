-- Download my data (Settings → Account → Download my data).
-- One read-only function that returns everything the platform keeps about the
-- signed-in member as JSON, for the app to save and share. Only the caller's own
-- rows; never secrets (sign-in codes, push tokens, encryption keys, the chat
-- backup ciphertext) and never other people's private data. Encrypted chat
-- messages are on the server as ciphertext only, so they appear without text.

create or replace function public.member_data_export()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  return jsonb_build_object(
    'format', 'epelawa-member-export',
    'version', 1,
    'generated_at', now(),
    'user_id', v_uid,
    'account', (select jsonb_build_object('email', u.email, 'created_at', u.created_at, 'last_sign_in_at', u.last_sign_in_at) from auth.users u where u.id = v_uid),
    'profile', (select to_jsonb(p) from public.profiles p where p.user_id = v_uid),
    'privacy', (select to_jsonb(x) from public.member_privacy x where x.user_id = v_uid),
    'notification_preferences', (select to_jsonb(x) from public.notification_preferences x where x.user_id = v_uid),
    'topics_followed', coalesce((select jsonb_agg(to_jsonb(x)) from public.topic_follows x where x.user_id = v_uid), '[]'::jsonb),
    'saved_articles', coalesce((select jsonb_agg(to_jsonb(x)) from public.saved_articles x where x.user_id = v_uid), '[]'::jsonb),
    'following', coalesce((select jsonb_agg(to_jsonb(x)) from public.member_follows x where x.follower_id = v_uid), '[]'::jsonb),
    'blocked', coalesce((select jsonb_agg(to_jsonb(x)) from public.member_blocks x where x.blocker_id = v_uid), '[]'::jsonb),
    'comments', coalesce((select jsonb_agg(to_jsonb(x)) from (select * from public.comments c where c.author_id = v_uid order by c.created_at desc limit 5000) x), '[]'::jsonb),
    'comment_votes', coalesce((select jsonb_agg(to_jsonb(x)) from public.comment_votes x where x.user_id = v_uid), '[]'::jsonb),
    'business_reviews', coalesce((select jsonb_agg(to_jsonb(x)) from public.business_reviews x where x.author_id = v_uid), '[]'::jsonb),
    'business_claims', coalesce((select jsonb_agg(to_jsonb(x)) from public.business_claims x where x.user_id = v_uid), '[]'::jsonb),
    'businesses', coalesce((select jsonb_agg(to_jsonb(x)) from public.businesses x where x.owner_user_id = v_uid), '[]'::jsonb),
    'orders', coalesce((select jsonb_agg(to_jsonb(x)) from public.orders x where x.buyer_id = v_uid), '[]'::jsonb),
    'support_tickets', coalesce((select jsonb_agg(to_jsonb(x)) from public.support_tickets x where x.requester_user_id = v_uid), '[]'::jsonb),
    'radio_song_requests', coalesce((select jsonb_agg(to_jsonb(x)) from public.radio_song_requests x where x.user_id = v_uid), '[]'::jsonb),
    'poll_votes', coalesce((select jsonb_agg(to_jsonb(x)) from public.site_poll_votes x where x.user_id = v_uid), '[]'::jsonb),
    'corrections_submitted', coalesce((select jsonb_agg(to_jsonb(x)) from public.people_corrections x where x.submitted_by = v_uid), '[]'::jsonb),
    'moderation_appeals', coalesce((select jsonb_agg(to_jsonb(x)) from public.moderation_appeals x where x.user_id = v_uid), '[]'::jsonb),
    'reports_made', jsonb_build_object(
      'comments', coalesce((select jsonb_agg(to_jsonb(x)) from public.comment_reports x where x.reporter_id = v_uid), '[]'::jsonb),
      'chats', coalesce((select jsonb_agg(to_jsonb(x)) from public.chat_reports x where x.reporter_id = v_uid), '[]'::jsonb)
    ),
    'notifications', coalesce((select jsonb_agg(to_jsonb(x)) from (select * from public.notifications n where n.user_id = v_uid order by n.created_at desc limit 1000) x), '[]'::jsonb),
    'chats', jsonb_build_object(
      'memberships', coalesce((select jsonb_agg(to_jsonb(x)) from public.chat_members x where x.user_id = v_uid), '[]'::jsonb),
      'messages_sent', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'conversation_id', m.conversation_id, 'kind', m.kind, 'body', m.body, 'created_at', m.created_at, 'edited_at', m.edited_at, 'deleted_at', m.deleted_at))
        from (select * from public.chat_messages c where c.sender_id = v_uid order by c.created_at desc limit 5000) m), '[]'::jsonb),
      'reactions', coalesce((select jsonb_agg(to_jsonb(x)) from public.chat_reactions x where x.user_id = v_uid), '[]'::jsonb),
      'poll_votes', coalesce((select jsonb_agg(to_jsonb(x)) from public.chat_poll_votes x where x.user_id = v_uid), '[]'::jsonb),
      'starred', coalesce((select jsonb_agg(to_jsonb(x)) from public.chat_stars x where x.user_id = v_uid), '[]'::jsonb),
      'encrypted_backup_updated_at', (select b.updated_at from public.e2ee_backups b where b.user_id = v_uid)
    ),
    'devices', coalesce((select jsonb_agg(to_jsonb(x) - 'expo_push_token') from public.mobile_devices x where x.user_id = v_uid), '[]'::jsonb),
    'chat_devices', coalesce((select jsonb_agg(jsonb_build_object('device_id', d.device_id, 'name', d.name, 'created_at', d.created_at, 'approved_at', d.approved_at)) from public.e2ee_devices d where d.user_id = v_uid), '[]'::jsonb)
  );
end $$;

revoke all on function public.member_data_export() from public, anon;
grant execute on function public.member_data_export() to authenticated;
