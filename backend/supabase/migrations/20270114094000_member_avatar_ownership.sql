-- Profile photos are server-owned objects (release audit, high).
--
-- Before: a member could point profiles.avatar_key at any storage key (their own
-- column grant), and deleting the account, or replacing the photo, then deleted
-- that object from R2 without checking who uploaded it: one member could erase
-- another member's photo or any public image under media/.
--
-- Now the server records who uploaded each avatar object (service role only).
-- A profile can only point at an avatar registered to that same member, enforced
-- by a trigger for every writer (member session or not), and the server deletes an
-- R2 object only when this record says the member owns it. The record has no
-- foreign key on purpose: it must outlive the account so deletion can clean up.

create table if not exists public.member_avatar_objects (
  key text primary key check (key ~ '^media/[a-z0-9/_.-]{1,240}$' and key !~ '\.\.'),
  user_id uuid not null,
  created_at timestamptz not null default now()
);

create index if not exists member_avatar_objects_user_idx on public.member_avatar_objects (user_id);

alter table public.member_avatar_objects enable row level security;
revoke all on public.member_avatar_objects from public, anon, authenticated;
grant select, insert, delete on public.member_avatar_objects to service_role;

-- Photos already in use belong to the member whose profile shows them.
insert into public.member_avatar_objects (key, user_id)
select p.avatar_key, p.user_id
from public.profiles p
where p.avatar_key is not null and p.avatar_key ~ '^media/[a-z0-9/_.-]{1,240}$' and p.avatar_key !~ '\.\.'
on conflict (key) do nothing;

create or replace function public.profiles_avatar_owned()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner uuid;
begin
  if new.avatar_key is not null and (tg_op = 'INSERT' or new.avatar_key is distinct from old.avatar_key) then
    select o.user_id into v_owner from public.member_avatar_objects o where o.key = new.avatar_key;
    if v_owner is null and new.avatar_key ~ '^media/avatars/[0-9]{4}/[a-z0-9]{8,}-[a-z0-9_-]{1,40}\.(webp|jpg|jpeg|png)$' then
      -- A fresh upload not yet registered (random server-made name, never shown before
      -- a profile uses it): the first profile to use it claims it. Keeps uploads working
      -- while older server code that does not register is still deployed.
      insert into public.member_avatar_objects (key, user_id) values (new.avatar_key, new.user_id)
      on conflict (key) do nothing;
      select o.user_id into v_owner from public.member_avatar_objects o where o.key = new.avatar_key;
    end if;
    if v_owner is distinct from new.user_id then
      raise exception using errcode = '42501', message = 'avatar_not_owned';
    end if;
  end if;
  return new;
end;
$$;

revoke all on function public.profiles_avatar_owned() from public, anon, authenticated;

drop trigger if exists profiles_avatar_owned on public.profiles;
create trigger profiles_avatar_owned
  before insert or update of avatar_key on public.profiles
  for each row execute function public.profiles_avatar_owned();
