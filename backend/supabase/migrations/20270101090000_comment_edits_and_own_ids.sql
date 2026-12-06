-- Story comments: members edit their own comments (website and app), and the
-- reader's own comments are found without exposing who wrote anything.
--
-- Why: members may not read comments.author_id (members stay anonymous, so
-- that column is not granted). The website's "which comments are mine" read
-- filtered on author_id and failed, so members never saw Delete on their own
-- comments, and the moderator read of hidden comments (which selected
-- author_id) failed the whole viewer request. Two narrow definer functions
-- replace those reads; neither returns an author id.

alter table public.comments add column if not exists edited_at timestamptz;
grant select (edited_at) on table public.comments to anon, authenticated;

-- Any change to the text of a visible comment is marked "edited", whoever made
-- it (author or staff). Deleting (body blanked, state 'deleted') is not an edit.
create or replace function public.comments_mark_edited()
returns trigger
language plpgsql
set search_path to ''
as $$
begin
  if new.body is distinct from old.body and new.state = 'visible' and old.state = 'visible' then
    new.edited_at := now();
  end if;
  return new;
end $$;
revoke all on function public.comments_mark_edited() from public, anon, authenticated;

drop trigger if exists comments_mark_edited on public.comments;
create trigger comments_mark_edited before update of body on public.comments
  for each row execute function public.comments_mark_edited();

-- Edit your own visible comment. Same rules as posting (1-4,000 characters,
-- active and not banned), audited like delete. Direct UPDATE stays revoked
-- from the app path: this function is the one way members change text.
create or replace function public.comment_edit(p_comment_id uuid, p_body text)
returns timestamptz
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_actor uuid := auth.uid();
  v_author uuid;
  v_state text;
  v_body text := btrim(coalesce(p_body, ''));
  v_edited timestamptz;
begin
  if v_actor is null then
    raise exception using errcode = '42501', message = 'not_authenticated';
  end if;
  if not public.is_member_active() or public.is_member_banned() then
    raise exception using errcode = '42501', message = 'member_not_active';
  end if;
  if char_length(v_body) < 1 or char_length(v_body) > 4000 then
    raise exception using errcode = '22023', message = 'comment_body_length';
  end if;
  select c.author_id, c.state into v_author, v_state
  from public.comments c
  where c.id = p_comment_id
  for update;
  if not found then
    raise exception using errcode = 'P0002', message = 'comment_not_found';
  end if;
  if v_author is distinct from v_actor then
    raise exception using errcode = '42501', message = 'not_comment_author';
  end if;
  if v_state <> 'visible' then
    raise exception using errcode = '22023', message = 'comment_not_editable';
  end if;
  update public.comments set body = v_body where id = p_comment_id returning edited_at into v_edited;
  perform public.audit_event('member', 'comment.edit', 'comment', p_comment_id, 'success',
    jsonb_build_object('comment_id', p_comment_id, 'length', char_length(v_body)));
  return v_edited;
end $$;
revoke all on function public.comment_edit(uuid, text) from public, anon;
grant execute on function public.comment_edit(uuid, text) to authenticated;

-- Members no longer update rows directly; editing goes through comment_edit.
revoke update on table public.comments from authenticated;

-- The signed-in reader's own comments on one story (ids only).
create or replace function public.comment_my_ids(p_article_id uuid)
returns setof uuid
language sql
stable
security definer
set search_path to ''
as $$
  select c.id from public.comments c
  where c.article_id = p_article_id and c.author_id = auth.uid() and auth.uid() is not null
  order by c.created_at
  limit 200;
$$;
revoke all on function public.comment_my_ids(uuid) from public, anon;
grant execute on function public.comment_my_ids(uuid) to authenticated;

-- Hidden comments on one story for moderators, with a guest flag instead of
-- the author id.
create or replace function public.comment_hidden_for_review(p_article_id uuid)
returns table (id uuid, parent_id uuid, body text, state text, created_at timestamptz, guest_name text, guest boolean)
language plpgsql
stable
security definer
set search_path to ''
as $$
begin
  if not public.has_capability('moderation.review') then
    raise exception using errcode = '42501', message = 'not_authorized';
  end if;
  return query
    select c.id, c.parent_id, c.body, c.state, c.created_at, c.guest_name, c.author_id is null
    from public.comments c
    where c.article_id = p_article_id and c.state = 'hidden'
    order by c.created_at
    limit 100;
end $$;
revoke all on function public.comment_hidden_for_review(uuid) from public, anon;
grant execute on function public.comment_hidden_for_review(uuid) to authenticated;
