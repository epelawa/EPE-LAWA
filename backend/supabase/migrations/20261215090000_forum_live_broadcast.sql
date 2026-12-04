-- Village Square live chat without polling.
-- A new visible reply broadcasts only ids (never the text) on two public topics:
--   forum-thread:<thread_id>  event "post"     → open thread screens fetch that one post (RLS still applies)
--   square-feed               event "activity" → the Square list shows a "new activity" pill (no auto refetch)
-- Realtime being down must never block posting.
create or replace function public.forum_post_broadcast()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.state = 'visible' and new.deleted_at is null then
    perform realtime.send(
      jsonb_build_object('post_id', new.id, 'thread_id', new.thread_id),
      'post',
      'forum-thread:' || new.thread_id::text,
      false
    );
    perform realtime.send(
      jsonb_build_object('thread_id', new.thread_id),
      'activity',
      'square-feed',
      false
    );
  end if;
  return new;
exception when others then
  return new;
end;
$$;

revoke all on function public.forum_post_broadcast() from public, anon, authenticated;

drop trigger if exists forum_post_broadcast on public.forum_posts;
create trigger forum_post_broadcast
  after insert on public.forum_posts
  for each row execute function public.forum_post_broadcast();
