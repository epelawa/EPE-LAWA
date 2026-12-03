-- EPE LAWA — restore forum replies.
--
-- 20261115010000_forum_moderation_schema_repair revoked every privilege on
-- public.forum_posts and re-granted only SELECT, and it did not recreate the
-- forum_posts_insert_own policy from 20261102200010_forum. Since then no member
-- could reply to a thread: the website composer and the mobile app both got
-- "permission denied for table forum_posts" (42501).
--
-- This restores exactly the original member write path: a signed-in, active,
-- unbanned member may insert their own post into an open, undeleted thread.
-- Moderation state, hiding and deletion stay with the capability-checked RPCs.

grant insert (thread_id, author_id, body) on table public.forum_posts to authenticated;

drop policy if exists forum_posts_insert_own on public.forum_posts;
create policy forum_posts_insert_own on public.forum_posts
  for insert to authenticated
  with check (
    author_id = (select auth.uid())
    and public.is_member_active()
    and not public.is_member_banned()
    and exists (
      select 1 from public.forum_threads t
      where t.id = forum_posts.thread_id
        and t.state = 'open'
        and t.deleted_at is null
    )
  );
