-- Village Square: members can block another member.
--
-- Google Play's user-generated-content policy requires an in-app way to block
-- abusive users. A block is private to the person who made it: the blocked
-- member is never told, and their posts are hidden only for the blocker
-- (Village Square feed, discussion messages). Reports stay the route to
-- moderators; a block is the instant, personal remedy.

create table if not exists public.member_blocks (
  blocker_id uuid not null references auth.users(id) on delete cascade,
  blocked_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  constraint member_blocks_not_self check (blocker_id <> blocked_id)
);

-- Every FK is indexed (blocker_id is covered by the primary key).
create index if not exists member_blocks_blocked_id_idx on public.member_blocks (blocked_id);

alter table public.member_blocks enable row level security;

drop policy if exists member_blocks_select_own on public.member_blocks;
create policy member_blocks_select_own on public.member_blocks
  for select to authenticated using (blocker_id = (select auth.uid()));

drop policy if exists member_blocks_insert_own on public.member_blocks;
create policy member_blocks_insert_own on public.member_blocks
  for insert to authenticated with check (blocker_id = (select auth.uid()) and blocked_id <> (select auth.uid()));

drop policy if exists member_blocks_delete_own on public.member_blocks;
create policy member_blocks_delete_own on public.member_blocks
  for delete to authenticated using (blocker_id = (select auth.uid()));

revoke all on table public.member_blocks from public, anon;
grant select, insert, delete on table public.member_blocks to authenticated;

-- A member may hold at most 500 blocks (keeps the client filter small).
create or replace function public.member_blocks_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Re-blocking someone already blocked is not a new block (the insert then hits the primary key).
  if exists (select 1 from public.member_blocks where blocker_id = new.blocker_id and blocked_id = new.blocked_id) then
    return new;
  end if;
  if (select count(*) from public.member_blocks where blocker_id = new.blocker_id) >= 500 then
    raise exception 'block_limit' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke all on function public.member_blocks_limit() from public, anon, authenticated;

drop trigger if exists member_blocks_limit on public.member_blocks;
create trigger member_blocks_limit before insert on public.member_blocks
  for each row execute function public.member_blocks_limit();
