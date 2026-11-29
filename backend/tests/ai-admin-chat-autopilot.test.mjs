import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

const db = new PGlite();
const admin = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
await db.exec(`create role anon; create role authenticated; create role service_role; create schema auth;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid',true),'')::uuid $$;
create function public.set_updated_at() returns trigger language plpgsql as $$ begin new.updated_at := now(); return new; end $$;
create table auth.users (id uuid primary key);`);
await db.exec(await readFile(new URL("../supabase/migrations/20261204100000_ai_admin_chat_autopilot.sql", import.meta.url), "utf8"));

test("each administrator stores their own auto-run preference", async () => {
  await db.query("insert into auth.users values ($1)", [admin]);
  await db.query("insert into public.ai_admin_chat_prefs (admin_id, auto_confirm) values ($1, true)", [admin]);
  const { rows: [pref] } = await db.query("select auto_confirm from public.ai_admin_chat_prefs where admin_id = $1", [admin]);
  assert.equal(pref.auto_confirm, true);
  await db.query("update public.ai_admin_chat_prefs set auto_confirm = false where admin_id = $1", [admin]);
  const { rows: [off] } = await db.query("select auto_confirm from public.ai_admin_chat_prefs where admin_id = $1", [admin]);
  assert.equal(off.auto_confirm, false);
  const { rows: [stamp] } = await db.query("select updated_at from public.ai_admin_chat_prefs where admin_id = $1", [admin]);
  await db.query("select pg_sleep(0.01)");
  await db.query("update public.ai_admin_chat_prefs set auto_confirm = true where admin_id = $1", [admin]);
  const { rows: [touched] } = await db.query("select updated_at from public.ai_admin_chat_prefs where admin_id = $1", [admin]);
  assert.ok(touched.updated_at > stamp.updated_at, "updated_at advances through the trigger");
});

test("the preference table is locked down: no anon or authenticated access", async () => {
  await db.exec("set role anon");
  await assert.rejects(db.query("select * from public.ai_admin_chat_prefs"), (e) => e.code === "42501");
  await db.exec("set role authenticated");
  await assert.rejects(db.query("select * from public.ai_admin_chat_prefs"), (e) => e.code === "42501");
  await db.exec("reset role");
  const { rows: [acl] } = await db.query(`select
    has_table_privilege('anon','public.ai_admin_chat_prefs','select') anon_select,
    has_table_privilege('authenticated','public.ai_admin_chat_prefs','select') auth_select,
    has_table_privilege('service_role','public.ai_admin_chat_prefs','select, insert, update, delete') svc_all`);
  assert.equal(acl.anon_select, false);
  assert.equal(acl.auth_select, false);
  assert.equal(acl.svc_all, true);
});
