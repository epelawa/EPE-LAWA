-- Live News audit is now durable: the audit row commits in the same
-- transaction as the on-air change or ticker edit, or neither commits.
-- (20261216091000 swallowed audit errors; migrations are forward-only, so the
-- function is redefined here without the exception handler.) Every value the
-- trigger writes satisfies the audit_events checks, so this cannot block
-- normal use; the admin actions turn a failed write into "could not be saved"
-- and staff simply retry.
create or replace function public.live_news_audit()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_action text;
  v_meta jsonb;
  v_id uuid;
begin
  if auth.uid() is null then
    return coalesce(new, old);
  end if;
  if tg_table_name = 'live_broadcasts' then
    if tg_op = 'INSERT' then
      v_action := 'live.create';
    elsif tg_op = 'DELETE' then
      v_action := 'live.delete';
    elsif new.status is distinct from old.status then
      v_action := 'live.' || new.status;
    else
      return new;
    end if;
    v_id := coalesce(new.id, old.id);
    v_meta := jsonb_build_object('title', left(coalesce(new.title, old.title), 140));
  else
    v_action := case tg_op when 'INSERT' then 'ticker.create' when 'DELETE' then 'ticker.delete' else 'ticker.update' end;
    v_id := coalesce(new.id, old.id);
    v_meta := jsonb_build_object('text', left(coalesce(new.text, old.text), 200), 'active', coalesce(new.active, false));
  end if;
  insert into public.audit_events (actor_id, actor_kind, action, resource_type, resource_id, outcome, metadata)
  values (auth.uid(), 'staff', v_action, tg_table_name, v_id, 'success', v_meta);
  return coalesce(new, old);
end;
$$;
revoke all on function public.live_news_audit() from public, anon, authenticated;
