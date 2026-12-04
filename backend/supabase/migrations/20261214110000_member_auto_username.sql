-- Automatic usernames.
-- Every confirmed member gets a profile with a generated handle straight away
-- (from their name, else their email), so Google sign-ups and app sign-ups
-- never stall on "Finish your member profile". Members can change the handle
-- and name later (website Dashboard or the app's Edit profile).

create or replace function public.member_handle_suggestion(p_seed text)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_base text;
  v_candidate text;
  v_try integer := 0;
begin
  v_base := lower(coalesce(p_seed, ''));
  -- Strip combining accents first (Yoruba tone marks are separate combining characters).
  v_base := regexp_replace(v_base, '[' || chr(768) || '-' || chr(879) || ']', '', 'g');
  v_base := translate(v_base, 'àáâãäåèéêëìíîïòóôõöùúûüñçẹọṣ', 'aaaaaaeeeeiiiiooooouuuunceos');
  v_base := regexp_replace(v_base, '[^a-z0-9]+', '_', 'g');
  v_base := regexp_replace(v_base, '^_+|_+$', '', 'g');
  v_base := left(v_base, 18);
  v_base := regexp_replace(v_base, '_+$', '', 'g');
  -- Never derive look-official handles such as admin_1234 from reserved words.
  if char_length(v_base) < 3 or public.handle_is_reserved(v_base) or public.handle_is_reserved(split_part(v_base, '_', 1)) then v_base := 'member'; end if;

  v_candidate := v_base;
  loop
    if v_candidate ~ '^[a-z0-9_]{3,24}$'
       and not public.handle_is_reserved(v_candidate)
       and not exists (select 1 from public.profiles p where p.handle::text = v_candidate) then
      return v_candidate;
    end if;
    v_try := v_try + 1;
    v_candidate := v_base || '_' || (floor(random() * (case when v_try < 10 then 9000 else 900000 end)) + (case when v_try < 10 then 1000 else 100000 end))::int::text;
    if v_try > 40 then
      return 'member_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 12);
    end if;
  end loop;
end;
$$;

create or replace function public.member_profile_autocreate(p_user_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user record;
  v_meta jsonb;
  v_name text;
  v_handle text;
begin
  select id, email, email_confirmed_at, raw_user_meta_data into v_user from auth.users where id = p_user_id;
  if not found or v_user.email_confirmed_at is null then return null; end if;
  select p.handle::text into v_handle from public.profiles p where p.user_id = p_user_id;
  if found then return v_handle; end if;

  v_meta := coalesce(v_user.raw_user_meta_data, '{}'::jsonb);
  v_name := btrim(coalesce(nullif(v_meta ->> 'display_name', ''), nullif(v_meta ->> 'full_name', ''), nullif(v_meta ->> 'name', ''), split_part(coalesce(v_user.email, ''), '@', 1), 'Member'));
  v_name := left(v_name, 60);
  if char_length(v_name) < 1 then v_name := 'Member'; end if;

  -- A handle chosen at sign-up wins when it is still free.
  v_handle := lower(btrim(coalesce(v_meta ->> 'handle', '')));
  if v_handle !~ '^[a-z0-9_]{3,24}$' or public.handle_is_reserved(v_handle)
     or exists (select 1 from public.profiles p where p.handle::text = v_handle) then
    v_handle := public.member_handle_suggestion(coalesce(nullif(v_meta ->> 'handle', ''), v_name));
  end if;

  begin
    insert into public.profiles (user_id, handle, display_name) values (p_user_id, v_handle, v_name)
    on conflict (user_id) do nothing;
  exception when unique_violation then
    v_handle := public.member_handle_suggestion(v_handle || '_x');
    insert into public.profiles (user_id, handle, display_name) values (p_user_id, v_handle, v_name)
    on conflict (user_id) do nothing;
  end;
  perform public.audit_event('member', 'member.profile_autocreate', 'profile', p_user_id, 'success', jsonb_build_object('source', 'auto_username'));
  select p.handle::text into v_handle from public.profiles p where p.user_id = p_user_id;
  return v_handle;
end;
$$;

revoke all on function public.member_handle_suggestion(text) from public, anon, authenticated;
revoke all on function public.member_profile_autocreate(uuid) from public, anon, authenticated;

-- Signed-in members can ask for their own profile (used by the app right after Google sign-in).
create or replace function public.ensure_my_profile()
returns text
language sql
security definer
set search_path = ''
as $$
  select case when auth.uid() is null then null else public.member_profile_autocreate(auth.uid()) end;
$$;
revoke all on function public.ensure_my_profile() from public, anon;
grant execute on function public.ensure_my_profile() to authenticated;

-- Create the profile the moment an account is confirmed (email code or Google).
create or replace function public.auth_user_autoprofile()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.email_confirmed_at is not null and (tg_op = 'INSERT' or old.email_confirmed_at is null) then
    begin
      perform public.member_profile_autocreate(new.id);
    exception when others then
      null; -- never block sign-up; the app/website retry via ensure_my_profile()
    end;
  end if;
  return new;
end;
$$;
revoke all on function public.auth_user_autoprofile() from public, anon, authenticated;

drop trigger if exists auth_user_autoprofile on auth.users;
create trigger auth_user_autoprofile
  after insert or update of email_confirmed_at on auth.users
  for each row execute function public.auth_user_autoprofile();

-- Backfill: confirmed members who never finished their profile.
do $$
declare r record;
begin
  for r in select u.id from auth.users u left join public.profiles p on p.user_id = u.id
           where p.user_id is null and u.email_confirmed_at is not null and u.deleted_at is null
             and not exists (select 1 from public.staff_profiles s where s.user_id = u.id) loop
    begin
      perform public.member_profile_autocreate(r.id);
    exception when others then null;
    end;
  end loop;
end $$;
