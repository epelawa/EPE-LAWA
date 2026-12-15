-- New members could not sign in with the password they chose (2026-12-15).
--
-- The sign-up flow (20270114093000_signup_attempt_binding) stores the bcrypt hash of
-- the chosen password on the sign-up challenge and, once the code or link is used,
-- the server confirmed the email with auth.admin.updateUserById({ email_confirm,
-- password_hash }). Supabase Auth's admin *update* endpoint silently ignores
-- `password_hash` (only admin *create* accepts it), and admin create without a
-- password gives the account a random 64-character one. So every member who joined
-- with email ended up with an unknown password and saw "That email or password is
-- not right" on their first sign-in.
--
-- auth_signup_password_apply() sets the account's password hash to the hash bound to
-- a sign-up challenge of that same account that has just been used. It never takes a
-- hash from anywhere else: the value must match a consumed challenge (used within
-- the last hour) of that account, and it is the bcrypt hash Postgres made itself in
-- auth_signup_attempt_stage. Service role only, like the rest of the token tables.

create or replace function public.auth_signup_password_apply(p_user_id uuid, p_password_hash text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_user_id is null or p_password_hash is null
     or p_password_hash !~ '^\$2[aby]\$[0-9]{2}\$[./A-Za-z0-9]{53}$' then
    return false;
  end if;
  if not exists (
    select 1 from public.auth_email_tokens t
     where t.user_id = p_user_id and t.purpose = 'signup'
       and t.consumed_at is not null and t.consumed_at > now() - interval '1 hour'
       and t.attempt_password_hash = p_password_hash
  ) then
    return false;
  end if;
  update auth.users
     set encrypted_password = p_password_hash, updated_at = now()
   where id = p_user_id;
  return found;
end;
$$;

revoke all on function public.auth_signup_password_apply(uuid, text) from public, anon, authenticated;
grant execute on function public.auth_signup_password_apply(uuid, text) to service_role;

-- Repair the members who already joined this way: apply the password they chose on
-- their latest used sign-up challenge, but only while they have never signed in and
-- have not changed their password since (no reset code or link used afterwards).
update auth.users u
   set encrypted_password = s.attempt_password_hash, updated_at = now()
  from (
    select distinct on (t.user_id) t.user_id, t.attempt_password_hash, t.consumed_at
      from public.auth_email_tokens t
     where t.purpose = 'signup' and t.consumed_at is not null and t.attempt_password_hash is not null
     order by t.user_id, t.consumed_at desc
  ) s
 where u.id = s.user_id
   and u.last_sign_in_at is null
   and u.encrypted_password is distinct from s.attempt_password_hash
   and not exists (
     select 1 from public.auth_email_tokens r
      where r.user_id = u.id and r.purpose = 'reset' and r.consumed_at > s.consumed_at
   );
