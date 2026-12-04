-- Past shows for offline listening.
--
-- Staff choose which ended Live News broadcasts (recorded with "Keep recording")
-- are offered as downloads. Cloudflare Stream makes an audio-only M4A of the
-- recording; the app downloads it once and plays it with no data. Cloudflare
-- deletes recordings 30 days after they are made (INPUT_POLICY), so a row is
-- public only until expires_at. Phones that already downloaded keep their copy.

create table if not exists public.live_recordings (
  id uuid primary key default gen_random_uuid(),
  broadcast_id uuid not null references public.live_broadcasts(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 160),
  summary text check (summary is null or char_length(summary) <= 600),
  video_uid text not null unique check (video_uid ~ '^[0-9a-f]{32}$'),
  audio_url text check (audio_url is null or audio_url ~ '^https://[a-z0-9.-]+\.cloudflarestream\.com/[0-9a-f]{32}/downloads/audio\.m4a$'),
  status text not null default 'processing' check (status in ('processing', 'ready', 'error')),
  duration_seconds integer check (duration_seconds is null or duration_seconds between 0 and 86400),
  recorded_at timestamptz not null,
  expires_at timestamptz not null,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);

create index if not exists live_recordings_public_idx on public.live_recordings (recorded_at desc) where status = 'ready';

alter table public.live_recordings enable row level security;
revoke all on public.live_recordings from public, anon, authenticated;
grant select (id, broadcast_id, title, summary, audio_url, status, duration_seconds, recorded_at, expires_at)
  on public.live_recordings to anon, authenticated;
grant all on public.live_recordings to service_role;

drop policy if exists live_recordings_public_read on public.live_recordings;
create policy live_recordings_public_read on public.live_recordings for select to anon, authenticated
  using (status = 'ready' and expires_at > now());

drop policy if exists live_recordings_staff on public.live_recordings;
create policy live_recordings_staff on public.live_recordings for all to authenticated
  using (public.has_capability('article.publish')) with check (public.has_capability('article.publish'));
grant select, insert, update, delete on public.live_recordings to authenticated;

comment on table public.live_recordings is
  'Recorded Live News broadcasts offered as audio downloads in the app (public while ready and before expires_at).';
