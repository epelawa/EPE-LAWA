alter table public.media_assets add column if not exists object_deleted_at timestamptz;
create index if not exists media_assets_cleanup_idx on public.media_assets (expired_at, object_deleted_at) where object_deleted_at is null;

create or replace function public.managed_media_cleanup_due(p_limit integer default 50)
returns table(asset_id uuid, object_key text) language sql security definer set search_path = '' as $$
  select m.id, m.object_key from public.media_assets m
  where m.bucket = 'public' and m.object_key like 'media/managed-content/%'
    and m.object_deleted_at is null
    and not exists (
      select 1 from public.managed_content c
      where c.media ->> 'video_key' = m.object_key
         or c.media ->> 'animation_key' = m.object_key
         or c.media ->> 'image_key' = m.object_key
    )
    and (
      (m.kind = 'video' and m.expires_at is not null and m.expires_at <= now())
      or (m.unused_since is not null and m.unused_since <= now() - interval '2 days')
    )
  order by m.unused_since nulls last, m.expires_at nulls last, m.id
  limit greatest(1, least(coalesce(p_limit, 50), 100));
$$;

create or replace function public.managed_media_claim_cleanup(p_id uuid, p_claim uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_row public.media_assets%rowtype;
begin
  if p_id is null or p_claim is null then return false; end if;
  select * into v_row from public.media_assets where id = p_id for update;
  if not found or v_row.object_deleted_at is not null then return false; end if;
  if v_row.expiry_claim_id is not null and v_row.expiry_claimed_at > now() - interval '15 minutes'
     and v_row.expiry_claim_id <> p_claim then return false; end if;
  if v_row.bucket <> 'public' or v_row.object_key not like 'media/managed-content/%' then return false; end if;
  if exists (
    select 1 from public.managed_content c
    where c.media ->> 'video_key' = v_row.object_key
       or c.media ->> 'animation_key' = v_row.object_key
       or c.media ->> 'image_key' = v_row.object_key
  ) then return false; end if;
  if not (
    (v_row.kind = 'video' and v_row.expires_at is not null and v_row.expires_at <= now())
    or (v_row.unused_since is not null and v_row.unused_since <= now() - interval '2 days')
  ) then return false; end if;
  update public.media_assets set expiry_claim_id = p_claim, expiry_claimed_at = now() where id = p_id;
  return found;
end;
$$;

create or replace function public.managed_media_finish_cleanup(p_id uuid, p_claim uuid, p_deleted boolean)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_count integer;
begin
  update public.media_assets set
    object_deleted_at = case when p_deleted then now() else object_deleted_at end,
    expiry_claim_id = null, expiry_claimed_at = null
  where id = p_id and expiry_claim_id = p_claim and object_deleted_at is null;
  get diagnostics v_count = row_count;
  return v_count = 1;
end;
$$;

create or replace function public.managed_media_cleanup_audit(p_state text, p_stats jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_state not in ('started', 'completed', 'partial', 'failed') or p_stats is null then raise exception 'audit_state_invalid'; end if;
  perform public.audit_event('system', 'managed_media.cleanup', 'storage', null,
    case when p_state in ('failed', 'partial') then 'error' else 'success' end,
    coalesce(p_stats, '{}'::jsonb) || jsonb_build_object('phase', p_state));
end;
$$;

revoke all on function public.managed_media_cleanup_due(integer) from public, anon, authenticated;
revoke all on function public.managed_media_claim_cleanup(uuid, uuid) from public, anon, authenticated;
revoke all on function public.managed_media_finish_cleanup(uuid, uuid, boolean) from public, anon, authenticated;
revoke all on function public.managed_media_cleanup_audit(text, jsonb) from public, anon, authenticated;
grant execute on function public.managed_media_cleanup_due(integer) to service_role;
grant execute on function public.managed_media_claim_cleanup(uuid, uuid) to service_role;
grant execute on function public.managed_media_finish_cleanup(uuid, uuid, boolean) to service_role;
grant execute on function public.managed_media_cleanup_audit(text, jsonb) to service_role;
