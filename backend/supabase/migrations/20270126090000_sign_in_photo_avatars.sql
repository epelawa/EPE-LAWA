-- Members who signed in with Google show their Google photo to everyone (turn 131).
--
-- Before: a Google member's own phone showed their Google photo (read from the
-- session), but profiles.avatar_key stayed empty, so in chats, member lists and
-- profile cards everyone else only saw their initials.
--
-- Now a profile with no uploaded photo uses the photo from the member's own
-- Google sign-in: filled in when the profile is created and once for existing
-- members. It is only ever a Google profile-photo URL taken from that same
-- member's auth record (never typed by anyone), so the avatar ownership rule
-- still holds; R2 clean-up ignores it because it is not a stored object.
-- Uploading a photo replaces it; "Remove photo" clears it and it does not come back.

create or replace function public.member_sign_in_photo(p_user uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when length(photo) <= 1000 and photo ~ '^https://lh[3-6]\.googleusercontent\.com/[A-Za-z0-9_./=-]{10,}$'
      -- Google's default is a 96px square; ask for 256px so it stays sharp in big avatars.
      then regexp_replace(photo, '=s[0-9]{2,4}-c$', '=s256-c')
  end
  from (
    select coalesce(u.raw_user_meta_data ->> 'avatar_url', u.raw_user_meta_data ->> 'picture') as photo
    from auth.users u
    where u.id = p_user
  ) s;
$$;

revoke all on function public.member_sign_in_photo(uuid) from public, anon, authenticated;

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
    -- The member's own Google sign-in photo (not a stored object, nothing to own or delete).
    if new.avatar_key like 'https://%' then
      if new.avatar_key is distinct from public.member_sign_in_photo(new.user_id) then
        raise exception using errcode = '42501', message = 'avatar_not_owned';
      end if;
      return new;
    end if;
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

-- New profiles start with the sign-in photo. Named so it runs before profiles_avatar_owned.
create or replace function public.profiles_avatar_from_sign_in()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.avatar_key is null then
    new.avatar_key := public.member_sign_in_photo(new.user_id);
  end if;
  return new;
end;
$$;

revoke all on function public.profiles_avatar_from_sign_in() from public, anon, authenticated;

drop trigger if exists profiles_avatar_from_sign_in on public.profiles;
create trigger profiles_avatar_from_sign_in
  before insert on public.profiles
  for each row execute function public.profiles_avatar_from_sign_in();

-- Existing members with no uploaded photo.
update public.profiles p
set avatar_key = public.member_sign_in_photo(p.user_id)
where p.avatar_key is null
  and p.deleted_at is null
  and public.member_sign_in_photo(p.user_id) is not null;
