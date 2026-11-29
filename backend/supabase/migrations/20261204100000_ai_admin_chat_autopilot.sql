-- Admin AI chat auto-run preference. One row per primary administrator:
-- when auto_confirm is true the chat runs every checked plan immediately
-- (no Confirm button); when false the owner's manual rules apply.
create table if not exists public.ai_admin_chat_prefs (
  admin_id uuid primary key references auth.users (id) on delete cascade,
  auto_confirm boolean not null default false,
  updated_at timestamptz not null default now()
);

create trigger ai_admin_chat_prefs_touch_updated_at
  before update on public.ai_admin_chat_prefs
  for each row execute function public.set_updated_at();

alter table public.ai_admin_chat_prefs enable row level security;
revoke all on public.ai_admin_chat_prefs from public, anon, authenticated;
grant select, insert, update, delete on public.ai_admin_chat_prefs to service_role;
