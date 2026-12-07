-- Staff step-up sessions for admin mode in the app (release audit).
--
-- Before: any staff member's ordinary app session (refresh tokens live for weeks)
-- unlocked every admin tool on the website's /api/mobile/admin route, with no
-- re-check of who is holding the phone.
--
-- Now admin mode needs a short-lived step-up: the staff member confirms their
-- password (or has signed in within the last 10 minutes, for Google accounts) and
-- the server issues a random token, stored here only as a SHA-256 hash, bound to
-- that member and that sign-in session (auth session id), valid for 12 hours.
-- Danger-zone actions need a step-up confirmed within the last 15 minutes.
-- Signing out ends the auth session, so the token stops working with it.
-- Service role only: members and staff can never read or write these rows.

create table if not exists public.staff_step_up_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  auth_session_id text not null check (char_length(auth_session_id) between 1 and 80),
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  method text not null check (method in ('password', 'fresh_sign_in')),
  device text check (device is null or char_length(device) <= 120),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  last_used_at timestamptz,
  revoked_at timestamptz,
  check (expires_at > created_at and expires_at <= created_at + interval '12 hours')
);

create index if not exists staff_step_up_sessions_user_idx on public.staff_step_up_sessions (user_id, created_at desc);

create table if not exists public.staff_step_up_attempts (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  ok boolean not null,
  created_at timestamptz not null default now()
);

create index if not exists staff_step_up_attempts_user_idx on public.staff_step_up_attempts (user_id, created_at desc);

alter table public.staff_step_up_sessions enable row level security;
alter table public.staff_step_up_attempts enable row level security;
revoke all on public.staff_step_up_sessions from public, anon, authenticated;
revoke all on public.staff_step_up_attempts from public, anon, authenticated;
grant select, insert, update, delete on public.staff_step_up_sessions to service_role;
grant select, insert, delete on public.staff_step_up_attempts to service_role;
