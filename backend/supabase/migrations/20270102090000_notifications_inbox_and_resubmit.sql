-- Notifications: replies to your story comments, and decisions on what you
-- submitted (business listings, events), each with its own in-app and push
-- switch; business owners see why a listing was rejected and can fix and
-- resubmit it.

------------------------------------------------------------------------------
-- Kinds and switches
------------------------------------------------------------------------------
alter table public.notifications drop constraint if exists notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind = any (array[
  'comment_reply', 'forum_reply', 'forum_mention', 'member_follow', 'direct_message', 'news_published',
  'radio_live', 'order_status', 'moderation', 'admin_message', 'business_status', 'event_status'
]));

do $$
declare c text;
begin
  -- The push queue's kind check was created unnamed; replace whichever check lists the kinds.
  for c in select conname from pg_constraint where conrelid = 'public.member_push_queue'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%forum_mention%' loop
    execute format('alter table public.member_push_queue drop constraint %I', c);
  end loop;
end $$;
alter table public.member_push_queue add constraint member_push_queue_kind_check check (kind = any (array[
  'comment_reply', 'forum_reply', 'forum_mention', 'member_follow', 'direct_message', 'business_status', 'event_status'
]));

-- "Your submissions": decisions on listings and events you sent. On by default
-- in the app and as a phone alert, because they answer something you asked for.
alter table public.notification_preferences add column if not exists in_app_submissions boolean not null default true;
alter table public.notification_preferences add column if not exists push_submissions boolean not null default true;
grant select (in_app_submissions, push_submissions), insert (in_app_submissions, push_submissions), update (in_app_submissions, push_submissions)
  on table public.notification_preferences to authenticated;

create or replace function public.member_notify(
  p_user_id uuid,
  p_kind text,
  p_title text,
  p_body text,
  p_url text,
  p_resource_type text,
  p_resource_id uuid,
  p_collapse boolean default false
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_group text := case
    when p_kind in ('forum_reply', 'forum_mention') then 'forum'
    when p_kind = 'member_follow' then 'social'
    when p_kind = 'direct_message' then 'messages'
    when p_kind = 'comment_reply' then 'comments'
    when p_kind in ('business_status', 'event_status') then 'submissions'
  end;
  v_in_app boolean;
  v_push boolean;
  v_title text := left(btrim(regexp_replace(coalesce(p_title, ''), '\s+', ' ', 'g')), 140);
  v_body text := left(btrim(regexp_replace(coalesce(p_body, ''), '\s+', ' ', 'g')), 1000);
  v_url text := p_url;
  v_existing uuid;
begin
  if p_user_id is null or v_group is null then return; end if;
  if v_title = '' then v_title := 'EPE LAWA'; end if;
  if v_body = '' then v_body := 'Open EPE LAWA to see it.'; end if;
  if v_url is not null and (v_url !~ '^/[A-Za-z0-9/_?=&%.-]*$' or v_url ~ '^//' or length(v_url) > 300) then
    v_url := null;
  end if;
  if not exists (select 1 from public.profiles p where p.user_id = p_user_id and p.deleted_at is null) then return; end if;

  select
    case v_group when 'forum' then np.in_app_forum when 'social' then np.in_app_social when 'comments' then np.in_app_comments
      when 'submissions' then np.in_app_submissions else np.in_app_messages end,
    case v_group when 'forum' then np.push_forum when 'social' then np.push_social when 'comments' then np.push_comments
      when 'submissions' then np.push_submissions else np.push_messages end
  into v_in_app, v_push
  from public.notification_preferences np where np.user_id = p_user_id;
  if not found then
    v_in_app := true;
    v_push := v_group in ('messages', 'submissions');
  end if;

  if coalesce(v_in_app, false) then
    if p_collapse and p_resource_id is not null then
      update public.notifications n
        set title = v_title, body = v_body, url = v_url, created_at = now()
        where n.id = (
          select x.id from public.notifications x
          where x.user_id = p_user_id and x.kind = p_kind and x.resource_id = p_resource_id and x.read_at is null
          order by x.created_at desc limit 1
        )
        returning n.id into v_existing;
    end if;
    if v_existing is null then
      insert into public.notifications (user_id, kind, title, body, url, resource_type, resource_id)
        values (p_user_id, p_kind, v_title, v_body, v_url, p_resource_type, p_resource_id);
    end if;
  end if;

  -- At most one push per member per destination per minute.
  if coalesce(v_push, false) and not exists (
    select 1 from public.member_push_queue q
    where q.user_id = p_user_id and q.kind = p_kind and q.url is not distinct from v_url
      and q.created_at > now() - interval '60 seconds'
  ) then
    insert into public.member_push_queue (user_id, kind, title, body, url)
      values (p_user_id, p_kind, v_title, left(v_body, 300), v_url);
  end if;
end;
$$;
revoke all on function public.member_notify(uuid, text, text, text, text, text, uuid, boolean) from public, anon, authenticated;

------------------------------------------------------------------------------
-- Replies to your story comment
------------------------------------------------------------------------------
create or replace function public.comments_notify_reply()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_parent_author uuid;
  v_slug text;
begin
  if new.parent_id is null or new.state <> 'visible' then return new; end if;
  select c.author_id into v_parent_author from public.comments c where c.id = new.parent_id and c.state = 'visible';
  if v_parent_author is null or v_parent_author is not distinct from new.author_id then return new; end if;
  if new.author_id is not null and public.member_blocked_between(v_parent_author, new.author_id) then return new; end if;
  select a.slug into v_slug from public.articles a where a.id = new.article_id and a.published_version_id is not null;
  if v_slug is null then return new; end if;
  -- Several replies to one comment collapse into one unread notification.
  perform public.member_notify(
    v_parent_author, 'comment_reply', 'New reply to your comment', left(new.body, 200),
    '/news/' || v_slug, 'comment', new.parent_id, true
  );
  return new;
exception when others then
  -- A notification problem must never stop a reply from being posted.
  return new;
end $$;
revoke all on function public.comments_notify_reply() from public, anon, authenticated;

drop trigger if exists comments_notify_reply on public.comments;
create trigger comments_notify_reply after insert on public.comments
  for each row execute function public.comments_notify_reply();

------------------------------------------------------------------------------
-- Business listings: the owner hears the decision and can resubmit
------------------------------------------------------------------------------
alter table public.businesses add column if not exists review_note text;
alter table public.businesses add column if not exists reviewed_at timestamptz;
alter table public.businesses drop constraint if exists businesses_review_note_length;
alter table public.businesses add constraint businesses_review_note_length check (review_note is null or char_length(review_note) <= 1000);

create or replace function public.business_review_decide(p_business_id uuid, p_status text, p_note text, p_evidence text, p_verify boolean default true)
returns void
language plpgsql
security definer
set search_path to ''
as $$
declare
  previous text;
  v_owner uuid;
  v_name text;
  v_slug text;
  v_note text := btrim(coalesce(p_note, ''));
begin
  perform public.require_capability('business.review');
  if not exists(select 1 from public.staff_profiles sp where sp.user_id = auth.uid() and sp.is_active and not sp.must_change_password)
  then raise exception using errcode = '42501', message = 'staff_password_change_required'; end if;
  if p_status not in ('reviewing','published','rejected') or p_status is null
     or length(v_note) not between 5 and 1000
     or length(btrim(coalesce(p_evidence,''))) > 2000
  then raise exception using errcode = '22023', message = 'invalid_decision'; end if;
  select status, owner_user_id, name, slug::text into previous, v_owner, v_name, v_slug
    from public.businesses where id = p_business_id and deleted_at is null for update;
  if previous is null or previous not in ('submitted','reviewing')
  then raise exception using errcode = '40001', message = 'business_review_conflict'; end if;
  if p_status = 'published' and coalesce(p_verify, true) then
    insert into public.business_verifications(business_id, verified_by, note)
    values (p_business_id, auth.uid(), coalesce(nullif(btrim(coalesce(p_evidence,'')), ''), 'Checked by EPE LAWA staff'));
  end if;
  update public.businesses
    set status = p_status, updated_at = now(),
        published_at = case when p_status = 'published' then now() else published_at end,
        -- The owner sees the reason for a rejection (and nothing for other decisions).
        review_note = case when p_status = 'rejected' then v_note else null end,
        reviewed_at = case when p_status in ('published', 'rejected') then now() else reviewed_at end
    where id = p_business_id;
  perform public.audit_event('staff', 'business.review', 'business', p_business_id, 'success',
    jsonb_build_object('from', previous, 'to', p_status, 'note', v_note, 'verified', p_status = 'published' and coalesce(p_verify, true)));
  if v_owner is not null and p_status = 'published' then
    perform public.member_notify(v_owner, 'business_status', 'Your listing is live', v_name || ' is now in the business directory.',
      '/business-directory/' || v_slug, 'business', p_business_id, false);
  elsif v_owner is not null and p_status = 'rejected' then
    perform public.member_notify(v_owner, 'business_status', 'Your listing needs changes', v_name || ': ' || v_note || ' You can edit it and send it again.',
      '/dashboard/businesses', 'business', p_business_id, false);
  end if;
end $$;
revoke all on function public.business_review_decide(uuid, text, text, text, boolean) from public, anon;
grant execute on function public.business_review_decide(uuid, text, text, text, boolean) to authenticated;

-- The signed-in member's own listings, with the reason for a rejection.
create or replace function public.member_my_businesses()
returns table (
  id uuid, slug text, name text, status text, review_note text, reviewed_at timestamptz, created_at timestamptz, updated_at timestamptz,
  category_id uuid, description text, area text, address text, landmark text, phone text, whatsapp text, email text, website text
)
language sql
stable
security definer
set search_path to ''
as $$
  select b.id, b.slug::text, b.name, b.status, b.review_note, b.reviewed_at, b.created_at, b.updated_at,
    b.category_id, b.description, b.area, b.address, b.landmark, b.phone, b.whatsapp, b.email, b.website
  from public.businesses b
  where b.owner_user_id = auth.uid() and auth.uid() is not null and b.deleted_at is null
  order by b.updated_at desc
  limit 50;
$$;
revoke all on function public.member_my_businesses() from public, anon;
grant execute on function public.member_my_businesses() to authenticated;

-- Fix a rejected listing and send it back for review. Owner only; the same
-- limits as a new submission (checked again in the website/app code).
create or replace function public.member_business_resubmit(
  p_business_id uuid, p_name text, p_category_id uuid, p_description text, p_area text, p_address text,
  p_landmark text, p_phone text, p_whatsapp text, p_email text, p_website text
)
returns void
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_owner uuid;
  v_status text;
  v_name text := btrim(coalesce(p_name, ''));
begin
  if auth.uid() is null then raise exception using errcode = '42501', message = 'not_authenticated'; end if;
  if public.is_member_banned() then raise exception using errcode = '42501', message = 'member_not_active'; end if;
  select b.owner_user_id, b.status into v_owner, v_status from public.businesses b where b.id = p_business_id and b.deleted_at is null for update;
  if not found or v_owner is distinct from auth.uid() then raise exception using errcode = '42501', message = 'not_business_owner'; end if;
  if v_status <> 'rejected' then raise exception using errcode = '22023', message = 'business_not_rejected'; end if;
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
  update public.businesses set
    name = v_name, category_id = p_category_id,
    description = nullif(btrim(coalesce(p_description, '')), ''), area = nullif(btrim(coalesce(p_area, '')), ''),
    address = nullif(btrim(coalesce(p_address, '')), ''), landmark = nullif(btrim(coalesce(p_landmark, '')), ''),
    phone = nullif(btrim(coalesce(p_phone, '')), ''), whatsapp = nullif(btrim(coalesce(p_whatsapp, '')), ''),
    email = nullif(btrim(coalesce(p_email, '')), ''), website = nullif(btrim(coalesce(p_website, '')), ''),
    status = 'submitted', review_note = null, updated_at = now()
  where id = p_business_id;
  perform public.audit_event('member', 'business.resubmit', 'business', p_business_id, 'success', jsonb_build_object('business_id', p_business_id));
end $$;
revoke all on function public.member_business_resubmit(uuid, text, uuid, text, text, text, text, text, text, text, text) from public, anon;
grant execute on function public.member_business_resubmit(uuid, text, uuid, text, text, text, text, text, text, text, text) to authenticated;

------------------------------------------------------------------------------
-- Events: the member who submitted hears the decision
------------------------------------------------------------------------------
create or replace function public.staff_event_decide(p_event_id uuid, p_status text, p_note text)
returns void
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_submitter uuid;
  v_title text;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if not (public.has_capability('events.review') or public.has_capability('article.publish')) then
    raise exception using errcode = '42501', message = 'event_forbidden';
  end if;
  if p_status not in ('published', 'rejected') then
    raise exception using errcode = '22023', message = 'event_status_invalid';
  end if;
  if p_status = 'rejected' and (v_note is null or char_length(v_note) < 2) then
    raise exception using errcode = '22023', message = 'event_note_required';
  end if;
  select e.submitter_id, e.title into v_submitter, v_title from public.events e
    where e.id = p_event_id and (e.status = 'submitted' or (e.status = 'published' and p_status = 'rejected'))
    for update;
  if not found then
    raise exception using errcode = '22023', message = 'event_unknown';
  end if;
  update public.events
     set status = p_status,
         published_at = case when p_status = 'published' then now() else null end,
         updated_at = now()
   where id = p_event_id;
  perform public.audit_event('staff', 'event.decide', 'event', p_event_id, 'success',
    jsonb_build_object('status', p_status, 'note', v_note));
  if v_submitter is not null then
    if p_status = 'published' then
      perform public.member_notify(v_submitter, 'event_status', 'Your event is on the calendar', v_title || ' is now listed in Events.', '/events', 'event', p_event_id, false);
    else
      perform public.member_notify(v_submitter, 'event_status', 'Your event was not listed', v_title || ': ' || v_note, '/events', 'event', p_event_id, false);
    end if;
  end if;
end $$;
revoke all on function public.staff_event_decide(uuid, text, text) from public, anon;
grant execute on function public.staff_event_decide(uuid, text, text) to authenticated;
