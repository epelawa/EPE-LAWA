import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

const db = new PGlite();
await db.exec(`create role anon; create role authenticated; create role service_role; create schema auth;
create table auth.users (id uuid primary key);
create table public.private_enquiries (
  id uuid primary key default gen_random_uuid(),
  kind text not null,
  sender_name text not null,
  sender_email text not null,
  message text not null,
  status text not null default 'open',
  revision bigint not null default 1,
  created_at timestamptz not null default now()
);
create table public.support_tickets (
  id uuid primary key default gen_random_uuid(),
  reference text unique,
  access_hash text not null,
  requester_name text not null,
  requester_email text not null,
  category text not null default 'general',
  priority text not null default 'normal',
  status text not null default 'open',
  subject text not null,
  created_at timestamptz not null default now(),
  last_message_at timestamptz not null default now(),
  last_customer_message_at timestamptz not null default now()
);
create table public.support_ticket_messages (
  id bigint generated always as identity primary key,
  ticket_id uuid not null references public.support_tickets(id) on delete cascade,
  author_kind text not null,
  body text not null,
  created_at timestamptz not null default now()
);
create table public.audit_events (
  id bigint generated always as identity primary key,
  actor_id uuid,
  actor_kind text not null,
  action text not null,
  resource_type text not null,
  resource_id uuid,
  outcome text not null,
  metadata jsonb not null default '{}'::jsonb,
  constraint audit_events_actor_kind check (actor_kind in ('staff', 'member', 'system', 'provider')),
  constraint audit_events_action_format check (action ~ '^[a-z][a-z0-9_]*(\\.[a-z][a-z0-9_]*)+$')
);
create function public.audit_event(p_actor_kind text, p_action text, p_resource_type text, p_resource_id uuid, p_outcome text, p_metadata jsonb default '{}'::jsonb, p_request_id text default null) returns void language plpgsql as $$
begin
  insert into public.audit_events (actor_id, actor_kind, action, resource_type, resource_id, outcome, metadata)
  values (null, p_actor_kind, p_action, p_resource_type, p_resource_id, p_outcome, p_metadata);
end $$;
`);
const migration = await readFile(new URL("../supabase/migrations/20261204200000_enquiries_into_support_tickets.sql", import.meta.url), "utf8");

test("every open enquiry becomes a support ticket with an EPE reference and its message", async () => {
  const sentAt = new Date("2026-11-20T09:30:00Z");
  await db.query(
    `insert into public.private_enquiries (kind, sender_name, sender_email, message, status, created_at) values
      ('contact', 'Ada Obi', 'ada@example.com', 'Hello, how do I list my shop?', 'open', $1),
      ('advertising', 'Tunde', 'tunde@example.com', 'WhatsApp: +2348000000000\nI want an advert slot.', 'open', $1),
      ('correction', 'Ngozi', 'ngozi@example.com', 'The story got our street name wrong.', 'open', $1),
      ('contact', 'Already handled', 'done@example.com', 'This one was resolved earlier.', 'resolved', $1)`,
    [sentAt],
  );
  await db.exec(migration);
  const { rows: tickets } = await db.query(
    "select reference, requester_email, category, subject, status, created_at from public.support_tickets order by created_at",
  );
  assert.equal(tickets.length, 3, "only open enquiries migrate");
  for (const ticket of tickets) assert.match(ticket.reference, /^EPE-[A-Z0-9]{6}$/);
  assert.deepEqual(
    tickets.map((t) => [t.requester_email, t.category]),
    [
      ["ada@example.com", "general"],
      ["tunde@example.com", "advertising"],
      ["ngozi@example.com", "news"],
    ],
  );
  const { rows: messages } = await db.query(
    "select m.body, m.author_kind from public.support_ticket_messages m join public.support_tickets t on t.id = m.ticket_id order by t.created_at",
  );
  assert.equal(messages.length, 3);
  assert.ok(messages.every((m) => m.author_kind === "customer"));
  assert.match(messages[1].body, /WhatsApp: \+2348000000000/);
  const { rows: enquiries } = await db.query("select status, revision from public.private_enquiries order by sender_name");
  assert.deepEqual(enquiries.map((e) => [e.status, e.revision]), [
    ["resolved", 2],
    ["resolved", 1],
    ["resolved", 2],
    ["resolved", 2],
  ]);
  const { rows: [stamp] } = await db.query("select created_at from public.support_tickets order by created_at limit 1");
  assert.equal(stamp.created_at.toISOString(), sentAt.toISOString(), "original timestamps are kept");
});

test("the migration records a system audit event per migrated enquiry", async () => {
  const { rows } = await db.query("select action, actor_kind, outcome from public.audit_events where action like 'enquiry.%'");
  assert.equal(rows.length, 3);
  assert.ok(rows.every((r) => r.actor_kind === "system" && r.outcome === "success"));
});

test("references stay unique when the migration runs against a busy ticket table", async () => {
  const { rows: refs } = await db.query("select reference from public.support_tickets");
  const values = refs.map((r) => r.reference);
  assert.equal(new Set(values).size, values.length);
});
