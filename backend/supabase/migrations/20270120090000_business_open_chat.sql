-- "Message" on a business page (owner brief, turn 114: business page → Message
-- → Directions). Opens the Square chat with the listing's owner without ever
-- handing the owner's account id to the app. The usual chat rules apply
-- (chat_open_dm: blocks, the owner's message setting, bans).

create or replace function public.business_open_chat(p_slug text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner uuid;
begin
  if auth.uid() is null then
    raise exception using errcode = '42501', message = 'sign_in_required';
  end if;
  select b.owner_user_id into v_owner
  from public.businesses b
  join public.profiles p on p.user_id = b.owner_user_id and p.deleted_at is null
  where b.slug = left(btrim(coalesce(p_slug, '')), 120) and b.status = 'published' and b.deleted_at is null
  limit 1;
  if v_owner is null then
    raise exception using errcode = 'P0002', message = 'business_owner_unavailable';
  end if;
  if v_owner = auth.uid() then
    raise exception using errcode = '22023', message = 'business_own_listing';
  end if;
  return public.chat_open_dm(v_owner);
end;
$$;

revoke all on function public.business_open_chat(text) from public, anon;
grant execute on function public.business_open_chat(text) to authenticated;
