-- live_recordings.broadcast_id is a foreign key (on delete cascade). Index it so
-- deleting a broadcast and the admin "Recent broadcasts" lookup stay cheap.
create index if not exists live_recordings_broadcast_idx on public.live_recordings (broadcast_id);
