alter table public.media_assets drop constraint if exists media_kind;
alter table public.media_assets add constraint media_kind check (kind in ('image', 'video_thumb', 'document', 'gallery', 'external', 'video', 'animation'));

alter table public.media_assets add column if not exists expires_at timestamptz;
alter table public.media_assets add column if not exists unused_since timestamptz;
alter table public.media_assets add column if not exists expired_at timestamptz;
alter table public.media_assets add column if not exists expiry_claim_id uuid;
alter table public.media_assets add column if not exists expiry_claimed_at timestamptz;
create index if not exists media_assets_expiry_idx on public.media_assets (expires_at) where expires_at is not null;
create index if not exists media_assets_unused_idx on public.media_assets (unused_since) where unused_since is not null;

alter table public.managed_content add column if not exists media_expires_at timestamptz;
create index if not exists managed_content_media_expiry_idx on public.managed_content (media_expires_at) where media_expires_at is not null;

create or replace function public.managed_media_register(
  p_kind text,
  p_object_key text,
  p_mime_type text,
  p_byte_size bigint,
  p_alt_text text,
  p_title text,
  p_rights_note text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  if auth.uid() is null or not (coalesce(public.staff_full_admin(), false) or coalesce(public.has_capability('site.content'), false)) then
    raise exception using errcode = '42501', message = 'not_allowed';
  end if;
  if p_kind not in ('video', 'animation') then raise exception using errcode = '22023', message = 'kind_invalid'; end if;
  if p_object_key is null or p_object_key !~ '^media/managed-content/[A-Za-z0-9/_.-]+$' or p_object_key like '%..%' then
    raise exception using errcode = '22023', message = 'object_key_invalid';
  end if;
  if p_kind = 'video' and (p_mime_type not in ('video/mp4', 'video/webm') or p_object_key !~ '\.(mp4|webm)$') then
    raise exception using errcode = '22023', message = 'video_invalid';
  end if;
  if p_kind = 'animation' and (p_mime_type not in ('image/gif', 'image/webp', 'image/apng') or p_object_key !~ '\.(gif|webp|apng)$') then
    raise exception using errcode = '22023', message = 'animation_invalid';
  end if;
  if p_byte_size is null or p_byte_size <= 0 or p_byte_size > 26214400 then raise exception using errcode = '22023', message = 'size_invalid'; end if;
  if p_kind = 'animation' and (p_alt_text is null or char_length(btrim(p_alt_text)) not between 1 and 300) then
    raise exception using errcode = '22023', message = 'alt_required';
  end if;
  insert into public.media_assets (
    kind, title, rights_note, provider, bucket, object_key, mime_type, byte_size,
    alt_text, uploaded_by, is_public, expires_at, unused_since
  ) values (
    p_kind, nullif(btrim(coalesce(p_title, '')), ''), nullif(btrim(coalesce(p_rights_note, '')), ''),
    'r2', 'public', p_object_key, p_mime_type, p_byte_size, nullif(btrim(coalesce(p_alt_text, '')), ''),
    auth.uid(), true, case when p_kind = 'video' then now() + interval '7 days' else null end, now()
  ) returning id into v_id;
  perform public.audit_event('staff', 'managed_media.register', 'media_asset', v_id, 'success',
    jsonb_build_object('kind', p_kind, 'object_key', p_object_key, 'mime_type', p_mime_type, 'byte_size', p_byte_size));
  return v_id;
end;
$$;

create or replace function public.managed_media_sync_references()
returns void language plpgsql security definer set search_path = '' as $$
declare
  r record;
begin
  for r in select object_key, kind from public.media_assets where object_key like 'media/managed-content/%' loop
    update public.media_assets m set unused_since = case
      when exists (
        select 1 from public.managed_content c
        where c.media ->> 'video_key' = r.object_key
           or c.media ->> 'animation_key' = r.object_key
           or c.media ->> 'image_key' = r.object_key
      ) then null
      else coalesce(m.unused_since, now())
    end
    where m.object_key = r.object_key;
  end loop;
end;
$$;

create or replace function public.managed_content_media_expiry_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_expiry timestamptz;
begin
  if coalesce(new.media ->> 'video_key', '') <> '' then
    select expires_at into v_expiry from public.media_assets
    where object_key = new.media ->> 'video_key' and kind = 'video' and bucket = 'public';
    if not found then raise exception using errcode = '22023', message = 'video_not_registered'; end if;
    new.media_expires_at := v_expiry;
  elsif coalesce(new.media ->> 'animation_key', '') <> '' then
    if not exists (select 1 from public.media_assets where object_key = new.media ->> 'animation_key' and kind = 'animation' and bucket = 'public') then
      raise exception using errcode = '22023', message = 'animation_not_registered';
    end if;
    new.media_expires_at := null;
  else
    new.media_expires_at := null;
  end if;
  return new;
end;
$$;

create or replace function public.managed_content_media_sync()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform public.managed_media_sync_references();
  return new;
end;
$$;

create trigger managed_content_media_expiry_guard before insert or update on public.managed_content
  for each row execute function public.managed_content_media_expiry_guard();
create trigger managed_content_media_sync after insert or update on public.managed_content
  for each row execute function public.managed_content_media_sync();

create or replace function public.managed_media_expire_due()
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_count integer;
begin
  update public.media_assets m set expired_at = now(), is_public = false
  where m.object_key like 'media/managed-content/%' and m.expired_at is null and (
    (m.kind = 'video' and m.expires_at is not null and m.expires_at <= now())
    or (
      m.unused_since is not null and m.unused_since <= now() - interval '2 days'
      and not exists (
        select 1 from public.managed_content c
        where c.media ->> 'video_key' = m.object_key
           or c.media ->> 'animation_key' = m.object_key
           or c.media ->> 'image_key' = m.object_key
      )
    )
  );
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

drop policy if exists managed_content_read_anon on public.managed_content;
create policy managed_content_read_anon on public.managed_content
  for select to anon using (
    status = 'published' and visibility = 'public'
    and publish_at <= now() and (expires_at is null or expires_at > now())
    and (media_expires_at is null or media_expires_at > now())
    and audience @> array['everyone']::text[]
  );

drop policy if exists managed_content_read_member on public.managed_content;
create policy managed_content_read_member on public.managed_content
  for select to authenticated using (
    status = 'published' and visibility in ('public', 'members')
    and publish_at <= now() and (expires_at is null or expires_at > now())
    and (media_expires_at is null or media_expires_at > now())
    and (audience @> array['everyone']::text[] or audience @> array['members']::text[])
    and not (audience @> array['staff']::text[])
  );

drop policy if exists managed_content_read_staff on public.managed_content;
create policy managed_content_read_staff on public.managed_content
  for select to authenticated using (
    coalesce(public.staff_full_admin(), false) or coalesce(public.has_capability('site.content'), false)
  );

revoke all on function public.managed_media_register(text, text, text, bigint, text, text, text) from public, anon;
revoke all on function public.managed_media_sync_references() from public, anon, authenticated;
revoke all on function public.managed_media_expire_due() from public, anon, authenticated;
revoke all on function public.managed_content_media_expiry_guard() from public, anon, authenticated;
revoke all on function public.managed_content_media_sync() from public, anon, authenticated;
grant execute on function public.managed_media_register(text, text, text, bigint, text, text, text) to authenticated;
grant execute on function public.managed_media_sync_references() to service_role;
grant execute on function public.managed_media_expire_due() to service_role;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    if not exists (select 1 from cron.job where jobname = 'managed-media-expiry') then
      perform cron.schedule('managed-media-expiry', '*/15 * * * *', 'select public.managed_media_expire_due()');
    end if;
  end if;
end;
$$;
