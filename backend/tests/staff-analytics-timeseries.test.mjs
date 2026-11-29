import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

const db = new PGlite();
const staff = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
await db.exec(`create role anon; create role authenticated; create schema auth;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid',true),'')::uuid $$;
create function public.has_capability(text) returns boolean language sql stable as $$ select true $$;
create table public.article_views(article_id uuid, viewed_on date);
create table public.business_contact_clicks("day" date, clicks integer);
create table public.profiles(created_at timestamptz);`);
await db.exec(await readFile(new URL("../supabase/migrations/20261203230000_staff_analytics_timeseries_alias_fix.sql", import.meta.url), "utf8"));
const login = (id) => db.query("select set_config('test.uid',$1,false)", [id]);

test("staff_analytics_timeseries runs with a staff session and returns every metric for every day", async () => {
  await db.query("insert into public.article_views values (gen_random_uuid(), current_date)");
  await db.query("insert into public.business_contact_clicks values (current_date, 3)");
  await db.query("insert into public.profiles values (now())");
  await login(staff);
  const { rows } = await db.query("select * from public.staff_analytics_timeseries(3)");
  assert.equal(rows.length, 9);
  const views = rows.filter((r) => r.metric === "article_views");
  assert.equal(views.length, 3);
  assert.equal(views.at(-1).total, 1);
  const clicks = rows.filter((r) => r.metric === "business_clicks");
  assert.equal(clicks.at(-1).total, 3);
  const members = rows.filter((r) => r.metric === "new_members");
  assert.equal(members.at(-1).total, 1);
});

test("only authenticated staff may call the aggregate", async () => {
  await db.exec("set role anon");
  await assert.rejects(db.query("select * from public.staff_analytics_timeseries(3)"), (e) => e.code === "42501");
  await db.exec("reset role");
  await login(staff);
  const { rows: [acl] } = await db.query(`select
    has_function_privilege('anon','public.staff_analytics_timeseries(integer)','execute') anon_exec,
    has_function_privilege('authenticated','public.staff_analytics_timeseries(integer)','execute') auth_exec`);
  assert.deepEqual(acl, { anon_exec: false, auth_exec: true });
});
