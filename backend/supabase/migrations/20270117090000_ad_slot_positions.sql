-- Item 9 (live ads): two desk ads could share a carousel number (live: 0/1/1).
-- The desk's "Save row" sent a row's place in the *displayed* list as its new
-- position, and that list skipped unpublished businesses and included paid
-- listing slots; the app's Up/Down swap and the AI daily rotation also wrote
-- positions one row at a time. Now the database keeps the desk's line-up
-- gapless (0, 1, 2, …) after every placement or removal:
--
-- - business_ad_assign places the slot at the asked number. A slot moving up
--   goes before the slot already there; moving down, after it. So a swap done
--   as two calls, and the AI rotation, land exactly where intended.
-- - Paid listing slots (source = 'listing', parked at 500) follow their order;
--   the desk's numbering never moves them and they are never renumbered.
-- - business_ad_remove closes the gap.
-- - The live line-up is renumbered once here.

create or replace function public.business_ad_renumber(p_slot uuid default null, p_after boolean default false)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- One renumber at a time: concurrent desk edits must not interleave.
  perform pg_advisory_xact_lock(hashtext('public.business_ad_slots.position'));
  with ordered as (
    select s.id,
           (row_number() over (
              order by s.position,
                       case when s.id = p_slot then (case when p_after then 1 else -1 end) else 0 end,
                       s.created_at,
                       s.id
            ) - 1)::integer as n
    from public.business_ad_slots s
    where s.source = 'staff'
  )
  update public.business_ad_slots s
     set position = o.n
    from ordered o
   where s.id = o.id
     and s.position is distinct from o.n;
end;
$$;

revoke all on function public.business_ad_renumber(uuid, boolean) from public, anon, authenticated;

create or replace function public.business_ad_assign(p_business_id uuid, p_position integer default 0, p_active boolean default true)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_actor uuid := auth.uid(); v_slot uuid; v_old integer; v_source text;
begin
  if v_actor is null then raise exception using errcode='42501',message='not_authenticated'; end if;
  perform public.require_capability('advertising.manage');
  if not exists (select 1 from public.businesses b where b.id = p_business_id and b.status='published' and b.deleted_at is null) then
    raise exception using errcode='22023',message='business_not_published';
  end if;
  if p_position is null or p_position < 0 or p_position > 999 then
    raise exception using errcode='22023',message='ad_position_invalid';
  end if;
  select s.position, s.source into v_old, v_source from public.business_ad_slots s where s.business_id = p_business_id;
  insert into public.business_ad_slots (business_id, position, is_active, created_by)
  values (p_business_id, p_position, coalesce(p_active, true), v_actor)
  on conflict (business_id) do update set
    -- A paid listing keeps its place at the end; the desk can still pause or show it.
    position = case when public.business_ad_slots.source = 'listing' then public.business_ad_slots.position else excluded.position end,
    is_active = excluded.is_active,
    updated_at = now()
  returning id into v_slot;
  if coalesce(v_source, 'staff') = 'staff' then
    perform public.business_ad_renumber(v_slot, v_old is not null and v_old < p_position);
  end if;
  perform public.audit_event('staff','ads.assign','business',p_business_id,'success',
    jsonb_build_object('slot',v_slot,'position',p_position,'active',coalesce(p_active,true)));
  return v_slot;
end;
$$;

create or replace function public.business_ad_remove(p_slot_id uuid)
returns void language plpgsql security definer set search_path='' as $$
declare v_actor uuid := auth.uid();
begin
  if v_actor is null then raise exception using errcode='42501',message='not_authenticated'; end if;
  perform public.require_capability('advertising.manage');
  if p_slot_id is null then raise exception using errcode='22023',message='ad_slot_invalid'; end if;
  delete from public.business_ad_slots where id = p_slot_id;
  if not found then raise exception using errcode='22023',message='ad_slot_missing'; end if;
  perform public.business_ad_renumber();
  perform public.audit_event('staff','ads.remove','ad_slot',p_slot_id,'success','{}'::jsonb);
end;
$$;

revoke all on function public.business_ad_assign(uuid, integer, boolean) from public, anon;
revoke all on function public.business_ad_remove(uuid) from public, anon;
grant execute on function public.business_ad_assign(uuid, integer, boolean) to authenticated;
grant execute on function public.business_ad_remove(uuid) to authenticated;

-- Fix the live line-up once (0/1/1 → 0/1/2, oldest first among equals).
select public.business_ad_renumber();
