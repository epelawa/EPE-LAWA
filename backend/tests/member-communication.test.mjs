import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const OWNER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const MEMBER = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const OTHER = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const db = new PGlite();

async function act(role, uid, fn) {
  await db.exec('reset role');
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [uid ?? '']);
  await db.query("select set_config('request.jwt.claim.role', $1, false)", [role]);
  await db.exec(`set role ${role}`);
  try { return await fn(); } finally { await db.exec('reset role'); }
}
const rows = async (sql, params) => (await db.query(sql, params)).rows;

test('private communication preferences, bounded delivery and suppression', async () => {
  try {
    await db.exec(`
      create role anon nologin; create role authenticated nologin; create role service_role nologin;
      create schema auth;
      create table auth.users (
        id uuid primary key, email text, email_confirmed_at timestamptz, deleted_at timestamptz
      );
      create function auth.uid() returns uuid language sql stable as $$
        select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
      $$;
      create function auth.role() returns text language sql stable as $$
        select coalesce(nullif(current_setting('request.jwt.claim.role', true), ''), 'none')
      $$;
      grant usage on schema public, auth to anon, authenticated, service_role;
      grant execute on function auth.uid() to anon, authenticated, service_role;
      grant execute on function auth.role() to anon, authenticated, service_role;
      create table public.profiles (
        user_id uuid primary key references auth.users(id) on delete cascade,
        deleted_at timestamptz, display_name text, message_policy text not null default 'everyone'
      );
      create table public.member_privacy (
        user_id uuid primary key references public.profiles(user_id) on delete cascade,
        updated_at timestamptz not null default now()
      );
      create table public.member_phone_discovery (user_id uuid primary key, phone_hash text);
      grant select, insert, update, delete on public.profiles, auth.users to service_role;
      create function public.set_updated_at() returns trigger language plpgsql as $$
      begin new.updated_at = now(); return new; end $$;
      create function public.chat_actor(p_writing boolean default true) returns uuid
        language plpgsql stable security definer set search_path = '' as $$
      begin
        if auth.uid() is null or not exists (select 1 from public.profiles p where p.user_id = auth.uid() and p.deleted_at is null) then
          raise exception 'profile_required';
        end if;
        return auth.uid();
      end $$;
      create function public.staff_full_admin() returns boolean language sql stable as $$
        select auth.uid() = '${OWNER}'::uuid
      $$;
      alter table public.member_privacy enable row level security;
      revoke all on public.member_privacy from public, anon, authenticated;
      grant select, insert, update, delete on public.member_privacy to service_role;
      insert into auth.users (id, email, email_confirmed_at) values
        ('${OWNER}', 'owner@example.invalid', now()),
        ('${MEMBER}', 'member@example.invalid', now()),
        ('${OTHER}', 'other@example.invalid', now());
      insert into public.profiles (user_id, display_name) values
        ('${OWNER}', 'Owner'), ('${MEMBER}', 'Member'), ('${OTHER}', 'Other');
    `);
    await db.exec(await readFile(new URL('../supabase/migrations/20270211090000_member_communication.sql', import.meta.url), 'utf8'));
    await db.exec(`
      create policy member_privacy_service on public.member_privacy for all to service_role using (true) with check (true);
      create policy communication_deliveries_service on public.member_communication_deliveries for all to service_role using (true) with check (true);
      create policy communication_tokens_service on public.member_communication_tokens for all to service_role using (true) with check (true);
      create policy communication_suppressions_service on public.member_communication_suppressions for all to service_role using (true) with check (true);
    `);

    await act('authenticated', MEMBER, () => db.query('select public.member_communication_preferences_set(2, 29, true, true)'));
    const saved = await act('service_role', null, () => rows('select birth_month, birth_day, birthday_emails, checkin_emails from public.member_privacy where user_id=$1', [MEMBER]));
    assert.deepEqual(saved, [{ birth_month: 2, birth_day: 29, birthday_emails: true, checkin_emails: true }]);
    await assert.rejects(act('authenticated', MEMBER, () => db.query('select public.member_communication_preferences_set(2, 30, true, false)')), /invalid_birthday/);
    await assert.rejects(act('authenticated', MEMBER, () => db.query('select public.member_communication_preferences_set(null, null, true, false)')), /birthday_date_required/);
    await db.query('update auth.users set email_confirmed_at=null where id=$1', [OTHER]);
    await assert.rejects(act('authenticated', OTHER, () => db.query('select public.member_communication_preferences_set(null, null, false, true)')), /email_confirmation_required/);
    await assert.rejects(act('anon', null, () => db.query('select public.member_communication_preferences_set(null, null, false, false)')), /permission denied|profile_required/);

    const token = 'a'.repeat(64);
    await act('service_role', null, () => db.query('insert into public.member_communication_tokens (token_hash,user_id,kind) values ($1,$2,$3)', [token, MEMBER, 'checkin']));
    assert.equal((await act('anon', null, () => rows('select public.member_communication_unsubscribe($1,$2) ok', [token, 'checkin'])))[0].ok, true);
    assert.equal((await act('service_role', null, () => rows('select checkin_emails, checkin_unsubscribed_at is not null as unsubscribed from public.member_privacy where user_id=$1', [MEMBER])))[0].checkin_emails, false);
    assert.equal((await act('anon', null, () => rows('select public.member_communication_unsubscribe($1,$2) ok', [token, 'checkin'])))[0].ok, false);

    assert.equal((await rows("select public.member_birthday_matches(2,29,'2027-02-28') ok"))[0].ok, true);
    assert.equal((await rows("select public.member_birthday_matches(2,29,'2028-02-29') ok"))[0].ok, true);
    assert.equal((await rows("select public.member_birthday_matches(2,29,'2028-02-28') ok"))[0].ok, false);

    await act('authenticated', OWNER, () => db.query("select public.member_communication_admin_update(true,true,1,'Africa/Lagos', '[\"Happy birthday\"]'::jsonb, '[\"Checking in\"]'::jsonb)"));
    await act('authenticated', MEMBER, () => db.query('select public.member_communication_preferences_set(2, 29, true, true)'));
    await db.query('update auth.users set email_confirmed_at=now() where id=$1', [OTHER]);
    await act('authenticated', OTHER, () => db.query('select public.member_communication_preferences_set(null, null, false, true)'));
    const birthdayClaim = await act('service_role', null, () => rows("select * from public.member_communication_claim('birthday','2027-02-28',50)"));
    assert.equal(birthdayClaim.length, 1, 'the birthday channel uses the shared daily limit');
    assert.equal((await act('service_role', null, () => rows("select * from public.member_communication_claim('checkin','2027-02-28',50)"))).length, 0, 'check-in cannot exceed the birthday recipient cap');
    const claimed = await act('service_role', null, () => rows("select * from public.member_communication_claim('checkin','2027-03-01',50)"));
    assert.equal(claimed.length, 1, 'the global daily limit is one recipient');
    assert.equal(claimed[0].recipient_email, 'member@example.invalid');
    assert.equal((await act('service_role', null, () => rows("select * from public.member_communication_claim('checkin','2027-03-01',50)"))).length, 0);
    const delivery = claimed[0];
    await act('service_role', null, () => db.query("select public.member_communication_token_ensure($1,'checkin',$2)", [delivery.delivery_id, 'c'.repeat(64)]));
    assert.equal((await act('service_role', null, () => rows('select count(*)::int n from public.member_communication_tokens where delivery_id=$1', [delivery.delivery_id])))[0].n, 1);
    await act('service_role', null, () => db.query("select public.member_communication_finish($1,'sent','provider-test',null)", [delivery.delivery_id]));
    assert.equal((await act('service_role', null, () => rows('select status, attempts from public.member_communication_deliveries where id=$1', [delivery.delivery_id])))[0].status, 'sent');
    assert.equal((await act('service_role', null, () => rows('select public.member_communication_suppress($1,$2) ok', ['provider-test', 'mail_bounced'])))[0].ok, true);
    assert.equal((await act('service_role', null, () => rows('select checkin_emails from public.member_privacy where user_id=$1', [MEMBER])))[0].checkin_emails, false);
    const nextDay = await act('service_role', null, () => rows("select * from public.member_communication_claim('checkin','2027-03-02',50)"));
    assert.equal(nextDay.length, 1);
    assert.equal(nextDay[0].member_id, OTHER, 'a bounced member is suppressed without blocking other eligible recipients');

    await act('service_role', null, () => db.query('insert into public.member_communication_tokens (token_hash,user_id,kind) values ($1,$2,$3)', ['b'.repeat(64), MEMBER, 'birthday']));
    await act('service_role', null, () => db.query('update public.profiles set deleted_at=now() where user_id=$1', [MEMBER]));
    const cleaned = await act('service_role', null, () => rows('select birth_month, birthday_emails, checkin_emails from public.member_privacy where user_id=$1', [MEMBER]));
    assert.deepEqual(cleaned, [{ birth_month: null, birthday_emails: false, checkin_emails: false }]);
    assert.equal((await act('service_role', null, () => rows('select count(*)::int n from public.member_communication_deliveries where user_id=$1', [MEMBER])))[0].n, 0);
    assert.equal((await act('service_role', null, () => rows('select count(*)::int n from public.member_communication_tokens where user_id=$1', [MEMBER])))[0].n, 0);
    assert.equal((await act('service_role', null, () => rows('select count(*)::int n from public.member_communication_suppressions where user_id=$1', [MEMBER])))[0].n, 0);
  } finally {
    await db.close();
  }
});
