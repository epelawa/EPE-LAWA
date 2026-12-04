-- App maintenance mode in real time.
-- Whenever the website's maintenance switch changes, broadcast the new state on
-- the public Realtime topic "site-status" (event "maintenance"). The mobile app
-- listens on that topic instead of polling, so it pauses and reopens within a
-- second of the switch, with no repeated requests to the database.
-- Only the boolean state is sent; nothing private is exposed.

create or replace function public.site_maintenance_broadcast()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' or new.enabled is distinct from old.enabled or new.revision is distinct from old.revision then
    perform realtime.send(
      jsonb_build_object('enabled', new.enabled, 'revision', new.revision),
      'maintenance',
      'site-status',
      false
    );
  end if;
  return new;
exception when others then
  -- Realtime being unavailable must never block the maintenance switch itself.
  return new;
end;
$$;

revoke all on function public.site_maintenance_broadcast() from public, anon, authenticated;

drop trigger if exists site_maintenance_broadcast on public.site_maintenance;
create trigger site_maintenance_broadcast
  after insert or update on public.site_maintenance
  for each row execute function public.site_maintenance_broadcast();
