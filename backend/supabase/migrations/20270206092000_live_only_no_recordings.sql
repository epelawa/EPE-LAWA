-- Owner decision: Live is live-only; remove published recordings and past shows.
-- Rollout is separate from repository delivery. This does NOT delete provider
-- objects or previously downloaded device files. Inventory/approve provider purge
-- separately; do not discard video_uid before that cleanup has been reconciled.
begin;

alter table public.live_broadcasts alter column record set default false;
update public.live_broadcasts set record = false where record;

-- Remove legacy media from old clients as well as the new, live-only UI.
-- Retain private identifiers so an approved provider cleanup can be verified.
update public.live_recordings
set replay = false, status = 'none', audio_url = null,
    replay_iframe = null, replay_hls = null
where replay or status <> 'none' or audio_url is not null
   or replay_iframe is not null or replay_hls is not null;

drop policy if exists live_recordings_public_read on public.live_recordings;
-- A permissive public policy must not accidentally be reintroduced to this table.
-- Staff-only existing policy remains available for inventory and authorized purge.
create policy live_recordings_no_public_media on public.live_recordings
  as restrictive for select to anon, authenticated
  using (public.has_capability('article.publish'));

comment on table public.live_recordings is
  'Retired Live recordings. Private cleanup inventory only; no replays or past shows are offered.';
commit;
