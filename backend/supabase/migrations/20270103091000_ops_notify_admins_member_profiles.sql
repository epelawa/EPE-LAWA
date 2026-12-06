-- Notifications belong to member profiles (notifications.user_id references
-- profiles.user_id), and some staff accounts have no member profile. Notify
-- only admins who have one; the others see every alert on the Backups desk.
-- One failed insert must never stop the caller (a restore-test record or the
-- hourly check), so each insert is guarded.
create or replace function public.ops_notify_admins(p_title text, p_body text, p_url text)
returns integer
language plpgsql
security definer
set search_path to ''
as $$
declare
  sent integer := 0;
  recipient uuid;
begin
  for recipient in
    select r.user_id from public.ops_alert_recipients() r
    where exists (select 1 from public.profiles p where p.user_id = r.user_id)
  loop
    begin
      insert into public.notifications (user_id, kind, title, body, url)
      values (recipient, 'admin_message', left(p_title, 140), left(p_body, 1000), p_url);
      sent := sent + 1;
    exception when others then
      null;
    end;
  end loop;
  return sent;
end;
$$;
revoke all on function public.ops_notify_admins(text, text, text) from public, anon, authenticated;
