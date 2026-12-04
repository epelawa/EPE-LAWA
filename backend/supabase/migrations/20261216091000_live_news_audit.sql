-- Audit trail for Live News: every on-air state change and ticker edit made by
-- staff lands in audit_events (shown in the admin Logs desk). Best effort: an
-- audit failure never blocks the newsroom.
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
exception when others then
  return coalesce(new, old);
end;
$$;
revoke all on function public.live_news_audit() from public, anon, authenticated;

drop trigger if exists live_broadcasts_audit on public.live_broadcasts;
create trigger live_broadcasts_audit after insert or update or delete on public.live_broadcasts
  for each row execute function public.live_news_audit();
drop trigger if exists news_ticker_audit on public.news_ticker;
create trigger news_ticker_audit after insert or update or delete on public.news_ticker
  for each row execute function public.live_news_audit();
