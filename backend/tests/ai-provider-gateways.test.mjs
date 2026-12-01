import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

const db = new PGlite();
const admin = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
await db.exec(`create role anon; create role authenticated; create role service_role; create schema auth;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid',true),'')::uuid $$;
create function public.set_updated_at() returns trigger language plpgsql as $$ begin new.updated_at := now(); return new; end $$;
create table auth.users (id uuid primary key, email text);
create table public.ai_settings (
  id int primary key,
  updated_by uuid,
  updated_at timestamptz not null default now(),
  disabled_providers jsonb not null default '[]'::jsonb
);
create table public.ai_activity (
  id bigint generated always as identity primary key,
  job text, action text, outcome text, title text, details jsonb, actor_id uuid,
  created_at timestamptz not null default now()
);
create table public.audit_events (
  id bigint generated always as identity primary key,
  actor_id uuid, actor_kind text, action text, resource_type text, resource_id text, outcome text, metadata jsonb not null default '{}'::jsonb
);
create function public.audit_event(p_actor_kind text, p_action text, p_resource_type text, p_resource_id uuid, p_outcome text, p_metadata jsonb default '{}'::jsonb, p_request_id text default null) returns void language plpgsql as $$
begin
  if p_actor_kind in ('staff','member') and auth.uid() is null then
    raise exception using errcode = '42501', message = 'audit_actor_required';
  end if;
  insert into public.audit_events (actor_id, actor_kind, action, resource_type, resource_id, outcome, metadata)
  values (auth.uid(), p_actor_kind, p_action, p_resource_type, p_resource_id::text, p_outcome, p_metadata);
end $$;
create function public.staff_roles_authorized() returns boolean language sql stable as
$$ select nullif(current_setting('test.authorized',true),'') = 'yes' $$;
`);
await db.exec(await readFile(new URL("../supabase/migrations/20261209100000_ai_provider_gateways.sql", import.meta.url), "utf8"));
await db.query("insert into auth.users values ($1)", [admin]);
await db.query("insert into public.ai_settings (id) values (1)");

test("the disabled-provider list defaults to empty and stores a saved switch", async () => {
  const { rows: [row] } = await db.query("select disabled_providers from public.ai_settings where id = 1");
  assert.deepEqual(row.disabled_providers, []);
  await db.query("select set_config('test.uid', $1, false), set_config('test.authorized', 'yes', false)", [admin]);
  await db.query("select public.ai_providers_save($1::jsonb)", [JSON.stringify(["openrouter"])]);
  const { rows: [saved] } = await db.query("select disabled_providers, updated_by from public.ai_settings where id = 1");
  assert.deepEqual(saved.disabled_providers, ["openrouter"]);
  assert.equal(saved.updated_by, admin);
  const { rows: [activity] } = await db.query("select action, details from public.ai_activity order by id desc limit 1");
  assert.equal(activity.action, "settings.providers");
  assert.deepEqual(activity.details.disabled_providers, ["openrouter"]);
  const { rows: [audit] } = await db.query("select action, outcome from public.audit_events order by id desc limit 1");
  assert.equal(audit.action, "ai.providers");
  assert.equal(audit.outcome, "success");
});

test("the switch refuses unknown providers, duplicates, non-arrays and more than seven entries", async () => {
  await db.query("select set_config('test.uid', $1, false), set_config('test.authorized', 'yes', false)", [admin]);
  for (const bad of ['["not-a-gateway"]', '["openrouter","openrouter"]', '"openrouter"', JSON.stringify(["openrouter","kilo","gemini","groq","cerebras","mistral","nvidia","extra"]), "null"]) {
    await assert.rejects(db.query("select public.ai_providers_save($1::jsonb)", [bad === "null" ? null : bad]), (e) => e.code === "22023", bad);
  }
});

test("only the primary administrators may switch gateways", async () => {
  await db.query("select set_config('test.uid', $1, false), set_config('test.authorized', '', false)", [admin]);
  await assert.rejects(db.query("select public.ai_providers_save('[]'::jsonb)"), (e) => e.code === "42501");
  await db.exec("set role authenticated");
  const { rows: [acl] } = await db.query(`select
    has_function_privilege('anon','public.ai_providers_save(jsonb)','execute') anon_exec,
    has_function_privilege('authenticated','public.ai_providers_save(jsonb)','execute') auth_exec`);
  assert.equal(acl.anon_exec, false);
  assert.equal(acl.auth_exec, true);
  await db.exec("reset role");
});
