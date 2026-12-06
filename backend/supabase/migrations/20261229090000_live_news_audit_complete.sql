-- Live News review leftover: every Live News change is audited, strictly.
--
-- The audit trigger runs inside the same transaction as the change and has no
-- exception handler, so if the audit row cannot be written the change itself
-- fails and the desk reports an error, never a false "saved". Until now two
-- kinds of change were not covered:
--   * live_recordings (Watch-again replays, past-show audio, deletions) had no
--     audit trigger at all;
--   * changes without a signed-in user (the automatic cut-off run by pg_cron)
--     were skipped instead of being recorded as the system.

create or replace function public.live_news_audit()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_action text;
  v_meta jsonb;
  v_id uuid;
  v_actor uuid := auth.uid();
begin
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
    if tg_op = 'UPDATE' and v_actor is null and new.auto_ended_at is not null and old.auto_ended_at is null then
      v_meta := v_meta || jsonb_build_object('reason', 'time_limit');
    end if;
  elsif tg_table_name = 'live_recordings' then
    if tg_op = 'INSERT' then
      v_action := 'recording.create';
    elsif tg_op = 'DELETE' then
      v_action := 'recording.delete';
    elsif new.replay is distinct from old.replay then
      v_action := case when new.replay then 'recording.replay_publish' else 'recording.replay_remove' end;
    elsif new.status is distinct from old.status then
      v_action := 'recording.audio_' || new.status;
    else
      return new;
    end if;
    v_id := coalesce(new.id, old.id);
    v_meta := jsonb_build_object(
      'title', left(coalesce(new.title, old.title), 160),
      'broadcast_id', coalesce(new.broadcast_id, old.broadcast_id),
      'replay', coalesce(new.replay, false),
      'status', coalesce(new.status, old.status)
    );
  else
    v_action := case tg_op when 'INSERT' then 'ticker.create' when 'DELETE' then 'ticker.delete' else 'ticker.update' end;
    v_id := coalesce(new.id, old.id);
    v_meta := jsonb_build_object('text', left(coalesce(new.text, old.text), 200), 'active', coalesce(new.active, false));
  end if;

  insert into public.audit_events (actor_id, actor_kind, action, resource_type, resource_id, outcome, metadata)
  values (v_actor, case when v_actor is null then 'system' else 'staff' end, v_action, tg_table_name, v_id, 'success', v_meta);
  return coalesce(new, old);
end;
$function$;

revoke all on function public.live_news_audit() from public, anon, authenticated;

drop trigger if exists live_recordings_audit on public.live_recordings;
create trigger live_recordings_audit
  after insert or update or delete on public.live_recordings
  for each row execute function public.live_news_audit();
