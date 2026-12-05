-- Members may remove only their own forum messages. Ownership is derived from
-- auth.uid() inside this security-definer function; no caller-supplied author id
-- is accepted. Keep a tombstone so replies and thread history remain coherent.
begin;

create or replace function public.forum_member_post_delete(p_post_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
begin
  if v_actor is null then
    raise exception using errcode = '42501', message = 'not_authenticated';
  end if;

  update public.forum_posts p
  set body = '',
      state = 'deleted',
      hidden_reason = null,
      hidden_by = null,
      hidden_at = null,
      deleted_at = now(),
      updated_at = now()
  where p.id = p_post_id
    and p.author_id = v_actor
    and p.state <> 'deleted';

  if not found then
    raise exception using errcode = 'P0002', message = 'own_post_not_found';
  end if;
end;
$$;

revoke all on function public.forum_member_post_delete(uuid) from public, anon;
grant execute on function public.forum_member_post_delete(uuid) to authenticated;

commit;
