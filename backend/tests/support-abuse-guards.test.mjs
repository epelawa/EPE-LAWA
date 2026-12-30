import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
const migration = await readFile(new URL('../supabase/migrations/20270207090000_support_abuse_guards.sql', import.meta.url), 'utf8');
const member = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const other = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
async function setup() {
  const db = new PGlite();
  await db.exec(`create role anon; create role authenticated;
    create schema auth;
    create function auth.uid() returns uuid language sql as $$ select nullif(current_setting('test.uid', true),'')::uuid $$;
    create function public.is_member_banned() returns boolean language sql as $$ select coalesce(current_setting('test.banned',true),'no')='yes' $$;
    create function public.listing_new_code(text) returns text language sql as $$ select $1 || upper(left(replace(gen_random_uuid()::text,'-',''),6)) $$;
    create function public.staff_notify(text,text,text,text,text,text,uuid) returns void language plpgsql as $$ begin end $$;
    create table auth.users(id uuid primary key,email text);
    create table profiles(user_id uuid,display_name text);
    create table support_tickets(id uuid primary key default gen_random_uuid(), reference text unique, access_hash text, requester_name text, requester_email text, requester_user_id uuid, category text, subject text, status text, priority text, last_message_at timestamptz, created_at timestamptz default now(), needs_human boolean default false, assigned_to uuid, resolved_at timestamptz);
    create table support_ticket_messages(id uuid default gen_random_uuid(),ticket_id uuid references support_tickets(id), author_kind text, author_user_id uuid, body text, attachments jsonb, created_at timestamptz default now());
    insert into auth.users values('${member}','reader@example.invalid'),('${other}','other@example.invalid');
    select set_config('test.uid','${member}',false);
  `);
  await db.exec(migration);
  return db;
}
const open = (db) => db.query("select public.member_support_open('technical','Synthetic issue','A synthetic support message') as ticket");
test('member ticket creation is limited and anonymous calls remain denied', async () => {
  const db = await setup();
  try {
    for (let i = 0; i < 5; i++) assert.ok((await open(db)).rows[0].ticket.id);
    await assert.rejects(open(db), /too_many_tickets/);
    assert.equal((await db.query('select count(*)::int as n from support_tickets')).rows[0].n, 5);
    await db.exec(`select set_config('test.uid','${other}',false)`); assert.ok((await open(db)).rows[0].ticket.id);
    await db.exec("select set_config('test.banned','yes',false)"); await assert.rejects(open(db), /member_not_active/);
    await db.exec('set role anon'); await assert.rejects(open(db), /permission denied/);
    // Check serialization is part of the forward definition, not just the old count-only check.
    assert.match(migration, /pg_advisory_xact_lock[\s\S]*count\(\*\) from public.support_tickets/);
  } finally { await db.close(); }
});
test('owned member replies are bounded, preserve ownership and refuse banned members', async () => {
  const db = await setup();
  try {
    const id = (await open(db)).rows[0].ticket.id;
    const reply = () => db.query('select public.member_support_reply($1,$2)', [id, 'Synthetic reply']);
    await db.exec(`select set_config('test.uid','${other}',false)`); await assert.rejects(reply(), /not_ticket_owner/);
    await db.exec(`select set_config('test.uid','${member}',false)`);
    for (let i = 0; i < 29; i++) await reply(); // opening message also counts toward 30/hour
    await assert.rejects(reply(), /too_many_replies/);
    await db.exec("select set_config('test.banned','yes',false)"); await assert.rejects(reply(), /member_not_active/);
    assert.equal((await db.query('select count(*)::int as n from support_ticket_messages')).rows[0].n, 30);
  } finally { await db.close(); }
});
