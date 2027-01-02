create table public.managed_content (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('announcement', 'update', 'tour')),
  slug text not null check (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' and char_length(slug) <= 120),
  title text not null check (char_length(title) between 1 and 200),
  subtitle text not null default '',
  body jsonb not null default '[]'::jsonb,
  media jsonb not null default '{}'::jsonb,
  action jsonb not null default '{}'::jsonb,
  status text not null default 'draft' check (status in ('draft', 'published', 'paused', 'archived')),
  visibility text not null default 'public' check (visibility in ('public', 'members', 'staff')),
  publish_at timestamptz not null default now(),
  expires_at timestamptz,
  platform text[] not null default '{}'::text[],
  audience text[] not null default '{everyone}'::text[],
  version text,
  min_version text,
  featured boolean not null default false,
  revision integer not null default 1,
  created_by uuid not null references auth.users(id) on delete restrict,
  updated_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (kind, slug),
  check (expires_at is null or expires_at > publish_at),
  check (char_length(subtitle) <= 300),
  check (jsonb_typeof(body) = 'array' and jsonb_array_length(body) <= 50),
  check (jsonb_typeof(media) = 'object'),
  check (jsonb_typeof(action) = 'object'),
  check (platform <@ array['web', 'android', 'ios']::text[]),
  check (audience <@ array['everyone', 'members', 'staff']::text[]),
  check (version is null or version ~ '^[0-9]{1,4}(\.[0-9]{1,5}){0,3}$'),
  check (min_version is null or min_version ~ '^[0-9]{1,4}(\.[0-9]{1,5}){0,3}$')
);

create table public.managed_content_state (
  user_id uuid not null references auth.users(id) on delete cascade,
  content_id uuid not null references public.managed_content(id) on delete cascade,
  state text not null check (state in ('dismissed', 'read', 'started', 'completed', 'skipped')),
  revision integer not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, content_id)
);

create index managed_content_public_read_idx on public.managed_content (kind, status, publish_at);
create index managed_content_featured_idx on public.managed_content (featured, publish_at) where featured;
create index managed_content_created_by_idx on public.managed_content (created_by);
create index managed_content_updated_by_idx on public.managed_content (updated_by);
create index managed_content_state_content_idx on public.managed_content_state (content_id);

create trigger managed_content_set_updated_at before update on public.managed_content
  for each row execute function public.set_updated_at();
create trigger managed_content_state_set_updated_at before update on public.managed_content_state
  for each row execute function public.set_updated_at();

alter table public.managed_content enable row level security;
alter table public.managed_content_state enable row level security;

revoke all on table public.managed_content from public, anon, authenticated;
revoke all on table public.managed_content_state from public, anon, authenticated;
grant select on table public.managed_content to anon, authenticated;
grant all on table public.managed_content to service_role;
grant all on table public.managed_content_state to service_role;

create policy managed_content_read_anon on public.managed_content
  for select to anon using (
    status = 'published' and visibility = 'public'
    and publish_at <= now() and (expires_at is null or expires_at > now())
    and audience @> array['everyone']::text[]
  );

create policy managed_content_read_member on public.managed_content
  for select to authenticated using (
    status = 'published'
    and visibility in ('public', 'members')
    and publish_at <= now() and (expires_at is null or expires_at > now())
    and (audience @> array['everyone']::text[] or audience @> array['members']::text[])
    and not (audience @> array['staff']::text[])
  );

create policy managed_content_read_staff on public.managed_content
  for select to authenticated using (
    coalesce(public.staff_full_admin(), false) or coalesce(public.has_capability('site.content'), false)
  );

create or replace function public.managed_content_action_url(p_url text)
returns boolean language sql immutable set search_path = '' as $$
  select (
    p_url ~ '^/[A-Za-z0-9._~!$&()*+,;=:@%/-]*$'
    and p_url not like '//%'
    and p_url not like '%..%'
  ) or (
    p_url ~ '^https://[A-Za-z0-9.-]+(/[A-Za-z0-9._~!$&()*+,;=:@%/?=-]*)?$'
  );
$$;

create or replace function public.managed_content_video_url(p_url text)
returns boolean language sql immutable set search_path = '' as $$
  select
    p_url ~ '^https://www\.youtube\.com/watch\?v=[A-Za-z0-9_-]{1,100}(&[A-Za-z0-9_=-]+)*$'
    or p_url ~ '^https://youtu\.be/[A-Za-z0-9_-]{1,100}$'
    or p_url ~ '^https://player\.vimeo\.com/video/[0-9]{1,20}$'
    or p_url ~ '^https://(epelawa\.com|www\.epelawa\.com)/[A-Za-z0-9._~!$&()*+,;=:@%/?=-]+\.mp4([?].*)?$';
$$;

create or replace function public.managed_content_write(p_id uuid, p_payload jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := auth.uid();
  v_id uuid := p_id;
  v_row public.managed_content%rowtype;
  v_kind text;
  v_slug text;
  v_title text;
  v_subtitle text;
  v_status text;
  v_visibility text;
  v_publish timestamptz;
  v_expires timestamptz;
  v_platform text[];
  v_audience text[];
  v_version text;
  v_min text;
  v_featured boolean;
  v_revision integer;
begin
  if v_actor is null or not (coalesce(public.staff_full_admin(), false) or coalesce(public.has_capability('site.content'), false)) then
    raise exception using errcode = '42501', message = 'not_allowed';
  end if;
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' or length(p_payload::text) > 20000 then
    raise exception using errcode = '22023', message = 'payload_invalid';
  end if;
  if exists (
    select 1 from jsonb_object_keys(p_payload) k
    where k not in ('kind', 'slug', 'title', 'subtitle', 'body', 'media', 'action', 'status', 'visibility', 'publish_at', 'expires_at', 'platform', 'audience', 'version', 'min_version', 'featured', 'revision')
  ) then
    raise exception using errcode = '22023', message = 'payload_invalid';
  end if;

  v_kind := p_payload ->> 'kind';
  v_slug := p_payload ->> 'slug';
  v_title := btrim(coalesce(p_payload ->> 'title', ''));
  v_subtitle := btrim(coalesce(p_payload ->> 'subtitle', ''));
  v_status := coalesce(p_payload ->> 'status', 'draft');
  v_visibility := coalesce(p_payload ->> 'visibility', 'public');
  if v_kind not in ('announcement', 'update', 'tour') then raise exception using errcode = '22023', message = 'kind_invalid'; end if;
  if v_slug is null or v_slug !~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' or char_length(v_slug) > 120 then raise exception using errcode = '22023', message = 'slug_invalid'; end if;
  if char_length(v_title) not between 1 and 200 or char_length(v_subtitle) > 300 then raise exception using errcode = '22023', message = 'title_invalid'; end if;
  if v_status not in ('draft', 'published', 'paused', 'archived') then raise exception using errcode = '22023', message = 'status_invalid'; end if;
  if v_visibility not in ('public', 'members', 'staff') then raise exception using errcode = '22023', message = 'visibility_invalid'; end if;

  if p_payload ? 'body' then
    if jsonb_typeof(p_payload -> 'body') <> 'array' or jsonb_array_length(p_payload -> 'body') > 50 then raise exception using errcode = '22023', message = 'body_invalid'; end if;
    if exists (
      select 1 from jsonb_array_elements(p_payload -> 'body') b
      where jsonb_typeof(b) <> 'object'
         or (b ->> 'type') not in ('paragraph', 'heading')
         or char_length(coalesce(b ->> 'text', '')) not between 1 and 5000
         or coalesce(b ->> 'text', '') ~ '[<>]'
         or exists (select 1 from jsonb_object_keys(b) k where k not in ('type', 'text'))
    ) then raise exception using errcode = '22023', message = 'body_invalid'; end if;
  end if;

  if p_payload ? 'media' then
    if jsonb_typeof(p_payload -> 'media') <> 'object' or exists (
      select 1 from jsonb_object_keys(p_payload -> 'media') k where k not in ('image_key', 'image_alt', 'video_url', 'video_key', 'animation_key', 'caption')
    ) then raise exception using errcode = '22023', message = 'media_invalid'; end if;
    if coalesce(p_payload -> 'media' ->> 'image_key', '') <> ''
       and (p_payload -> 'media' ->> 'image_key' !~ '^[A-Za-z0-9._/-]{1,500}$' or p_payload -> 'media' ->> 'image_key' like '%..%') then
      raise exception using errcode = '22023', message = 'media_invalid';
    end if;
    if coalesce(p_payload -> 'media' ->> 'video_key', '') <> ''
       and p_payload -> 'media' ->> 'video_key' !~ '^media/managed-content/[A-Za-z0-9/_.-]+\.(mp4|webm)$' then
      raise exception using errcode = '22023', message = 'media_invalid';
    end if;
    if coalesce(p_payload -> 'media' ->> 'animation_key', '') <> ''
       and p_payload -> 'media' ->> 'animation_key' !~ '^media/managed-content/[A-Za-z0-9/_.-]+\.(gif|webp|apng)$' then
      raise exception using errcode = '22023', message = 'media_invalid';
    end if;
    if char_length(coalesce(p_payload -> 'media' ->> 'image_alt', '')) > 500 or char_length(coalesce(p_payload -> 'media' ->> 'caption', '')) > 500 then
      raise exception using errcode = '22023', message = 'media_invalid';
    end if;
    if coalesce(p_payload -> 'media' ->> 'video_url', '') <> '' and not public.managed_content_video_url(p_payload -> 'media' ->> 'video_url') then
      raise exception using errcode = '22023', message = 'video_invalid';
    end if;
  end if;

  if p_payload ? 'action' then
    if jsonb_typeof(p_payload -> 'action') <> 'object' or exists (
      select 1 from jsonb_object_keys(p_payload -> 'action') k where k not in ('label', 'href')
    ) then raise exception using errcode = '22023', message = 'action_invalid'; end if;
    if p_payload -> 'action' <> '{}'::jsonb and (
      char_length(coalesce(p_payload -> 'action' ->> 'label', '')) not between 1 and 100
      or not public.managed_content_action_url(coalesce(p_payload -> 'action' ->> 'href', ''))
    ) then
      raise exception using errcode = '22023', message = 'action_invalid';
    end if;
  end if;

  if p_payload ? 'platform' then
    if jsonb_typeof(p_payload -> 'platform') <> 'array' or jsonb_array_length(p_payload -> 'platform') > 3 or exists (
      select 1 from jsonb_array_elements_text(p_payload -> 'platform') p where p not in ('web', 'android', 'ios')
    ) then raise exception using errcode = '22023', message = 'platform_invalid'; end if;
    v_platform := array(select jsonb_array_elements_text(p_payload -> 'platform'));
  else
    v_platform := '{}'::text[];
  end if;
  if p_payload ? 'audience' then
    if jsonb_typeof(p_payload -> 'audience') <> 'array' or jsonb_array_length(p_payload -> 'audience') > 3 or exists (
      select 1 from jsonb_array_elements_text(p_payload -> 'audience') a where a not in ('everyone', 'members', 'staff')
    ) then raise exception using errcode = '22023', message = 'audience_invalid'; end if;
    v_audience := array(select jsonb_array_elements_text(p_payload -> 'audience'));
  else
    v_audience := array['everyone']::text[];
  end if;
  if v_visibility = 'public' and v_audience <> array['everyone']::text[] then
    raise exception using errcode = '22023', message = 'public_target_invalid';
  end if;
  if v_visibility = 'members' and v_audience @> array['staff']::text[] then raise exception using errcode = '22023', message = 'audience_invalid'; end if;
  if v_visibility = 'staff' and not v_audience @> array['staff']::text[] then raise exception using errcode = '22023', message = 'audience_invalid'; end if;

  v_version := nullif(p_payload ->> 'version', '');
  v_min := nullif(p_payload ->> 'min_version', '');
  if (v_version is not null and v_version !~ '^[0-9]{1,4}(\.[0-9]{1,5}){0,3}$')
     or (v_min is not null and v_min !~ '^[0-9]{1,4}(\.[0-9]{1,5}){0,3}$') then
    raise exception using errcode = '22023', message = 'version_invalid';
  end if;
  if v_version is not null and v_min is not null and public.app_version_parts(v_min) > public.app_version_parts(v_version) then
    raise exception using errcode = '22023', message = 'minimum_above_latest';
  end if;
  if p_payload ? 'featured' and jsonb_typeof(p_payload -> 'featured') <> 'boolean' then raise exception using errcode = '22023', message = 'featured_invalid'; end if;
  v_featured := coalesce((p_payload ->> 'featured')::boolean, false);

  v_publish := coalesce(nullif(p_payload ->> 'publish_at', '')::timestamptz, now());
  v_expires := nullif(p_payload ->> 'expires_at', '')::timestamptz;
  if v_expires is not null and v_expires <= v_publish then raise exception using errcode = '22023', message = 'window_invalid'; end if;

  if p_id is null then
    if exists (select 1 from public.managed_content where kind = v_kind and slug = v_slug) then
      raise exception using errcode = '23505', message = 'slug_exists';
    end if;
    insert into public.managed_content (
      kind, slug, title, subtitle, body, media, action, status, visibility,
      publish_at, expires_at, platform, audience, version, min_version, featured,
      created_by, updated_by
    ) values (
      v_kind, v_slug, v_title, v_subtitle, coalesce(p_payload -> 'body', '[]'::jsonb),
      coalesce(p_payload -> 'media', '{}'::jsonb), coalesce(p_payload -> 'action', '{}'::jsonb),
      v_status, v_visibility, v_publish, v_expires, v_platform, v_audience,
      v_version, v_min, v_featured, v_actor, v_actor
    ) returning id into v_id;
  else
    select * into v_row from public.managed_content where id = p_id for update;
    if not found then raise exception using errcode = 'P0002', message = 'not_found'; end if;
    v_revision := nullif(p_payload ->> 'revision', '')::integer;
    if v_revision is distinct from v_row.revision then raise exception using errcode = '40001', message = 'revision_conflict'; end if;
    update public.managed_content set
      kind = v_kind, slug = v_slug, title = v_title, subtitle = v_subtitle,
      body = coalesce(p_payload -> 'body', '[]'::jsonb), media = coalesce(p_payload -> 'media', '{}'::jsonb),
      action = coalesce(p_payload -> 'action', '{}'::jsonb), status = v_status, visibility = v_visibility,
      publish_at = v_publish, expires_at = v_expires, platform = v_platform, audience = v_audience,
      version = v_version, min_version = v_min, featured = v_featured,
      revision = v_row.revision + 1, updated_by = v_actor, updated_at = now()
    where id = p_id;
  end if;

  perform public.audit_event('staff', 'managed_content.save', 'managed_content', v_id, 'success',
    jsonb_build_object('kind', v_kind, 'slug', v_slug, 'status', v_status, 'visibility', v_visibility));
  return v_id;
end;
$$;

create or replace function public.managed_content_mark_state(p_content_id uuid, p_state text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := auth.uid();
begin
  if v_actor is null then raise exception using errcode = '42501', message = 'not_authenticated'; end if;
  if p_state not in ('dismissed', 'read', 'started', 'completed', 'skipped') then
    raise exception using errcode = '22023', message = 'state_invalid';
  end if;
  if not exists (
    select 1 from public.managed_content
    where id = p_content_id and status = 'published' and visibility <> 'staff'
      and publish_at <= now() and (expires_at is null or expires_at > now())
  ) then
    raise exception using errcode = 'P0002', message = 'not_found';
  end if;
  insert into public.managed_content_state (user_id, content_id, state, revision, updated_at)
    select v_actor, id, p_state, revision, now() from public.managed_content where id = p_content_id
    on conflict (user_id, content_id) do update set
      state = excluded.state, revision = excluded.revision, updated_at = now();
end;
$$;

create or replace function public.managed_content_state_get(p_content_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_state jsonb;
begin
  if auth.uid() is null then raise exception using errcode = '42501', message = 'not_authenticated'; end if;
  select jsonb_build_object('state', state, 'revision', revision) into v_state
  from public.managed_content_state
  where user_id = auth.uid() and content_id = p_content_id;
  return coalesce(v_state, '{}'::jsonb);
end;
$$;

revoke all on function public.managed_content_action_url(text) from public, anon, authenticated;
revoke all on function public.managed_content_video_url(text) from public, anon, authenticated;
revoke all on function public.managed_content_write(uuid, jsonb) from public, anon;
revoke all on function public.managed_content_mark_state(uuid, text) from public, anon;
revoke all on function public.managed_content_state_get(uuid) from public, anon;
grant execute on function public.managed_content_write(uuid, jsonb) to authenticated;
grant execute on function public.managed_content_mark_state(uuid, text) to authenticated;
grant execute on function public.managed_content_state_get(uuid) to authenticated;
