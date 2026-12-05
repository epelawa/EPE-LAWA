-- Live News: go live from the browser camera, and video replays.
--
-- 1. live_broadcasts.source says how a broadcast reaches Cloudflare:
--      'encoder' — RTMPS/SRT from an encoder app (OBS, Larix…): HLS playback + Cloudflare recording.
--      'camera'  — WebRTC (WHIP) straight from the admin page: Cloudflare plays it to viewers
--                  over WHEP (its Stream Player switches automatically) and does NOT record it,
--                  so the admin page records a copy in the browser and uploads it afterwards.
--    Clients use it to pick a player (the app plays camera broadcasts in the Stream Player frame).
--
-- 2. live_recordings gains video replays ("Watch again" on /live). A row can offer
--    the audio download (status processing/ready/error, as before), the video replay,
--    or both. status 'none' means "no audio offered", so the app's Past shows list
--    (status = 'ready') never shows a video-only row. Public read: ready audio OR a
--    published replay, and never past expires_at (Cloudflare deletes the video then).

alter table public.live_broadcasts add column if not exists source text not null default 'encoder';
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'live_broadcasts_source_check') then
    alter table public.live_broadcasts add constraint live_broadcasts_source_check check (source in ('encoder', 'camera'));
  end if;
end $$;
grant select (source) on public.live_broadcasts to anon, authenticated;

alter table public.live_recordings add column if not exists replay boolean not null default false;
alter table public.live_recordings add column if not exists replay_iframe text;
alter table public.live_recordings add column if not exists replay_hls text;
alter table public.live_recordings drop constraint if exists live_recordings_status_check;
alter table public.live_recordings add constraint live_recordings_status_check check (status in ('processing', 'ready', 'error', 'none'));
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'live_recordings_replay_iframe_check') then
    alter table public.live_recordings add constraint live_recordings_replay_iframe_check
      check (replay_iframe is null or replay_iframe ~ '^https://[a-z0-9.-]+\.cloudflarestream\.com/[0-9a-f]{32}/iframe$');
  end if;
  if not exists (select 1 from pg_constraint where conname = 'live_recordings_replay_hls_check') then
    alter table public.live_recordings add constraint live_recordings_replay_hls_check
      check (replay_hls is null or replay_hls ~ '^https://[a-z0-9.-]+\.cloudflarestream\.com/[0-9a-f]{32}/manifest/video\.m3u8$');
  end if;
  if not exists (select 1 from pg_constraint where conname = 'live_recordings_replay_needs_player') then
    alter table public.live_recordings add constraint live_recordings_replay_needs_player check (not replay or replay_iframe is not null);
  end if;
end $$;

grant select (replay, replay_iframe, replay_hls) on public.live_recordings to anon, authenticated;

drop policy if exists live_recordings_public_read on public.live_recordings;
create policy live_recordings_public_read on public.live_recordings for select to anon, authenticated
  using ((status = 'ready' or replay) and expires_at > now());

create index if not exists live_recordings_replay_idx on public.live_recordings (recorded_at desc) where replay;

comment on column public.live_broadcasts.source is
  'encoder = RTMPS/SRT (HLS + Cloudflare recording); camera = WebRTC/WHIP from the admin page (WHEP playback, browser-made recording).';
comment on column public.live_recordings.replay is
  'Published as a video replay ("Watch again" on /live). Independent of the audio download (status).';
