// Item 9: the desk's ad line-up stays gapless (0, 1, 2, …) after every placement
// or removal, a swap or rotation lands where intended, paid listing slots keep
// their place, and the live 0/1/1 duplicate is repaired by the migration.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

const db = new PGlite();
const staff = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const ids = Array.from({ length: 6 }, (_, i) => `0000000${i}-0000-4000-8000-00000000000${i}`);
const [A, B, C, D, L, X] = ids;

await db.exec(`
  create role anon; create role authenticated;
  create schema auth;
  create table auth.users(id uuid primary key);
  create function auth.uid() returns uuid language sql as $$select nullif(current_setting('test.uid',true),'')::uuid$$;
  grant usage on schema public, auth to anon, authenticated;
  grant execute on function auth.uid() to anon, authenticated;
  create function public.require_capability(text) returns void language plpgsql as $$
    begin if auth.uid() is distinct from '${staff}'::uuid then raise exception using errcode='42501', message='forbidden'; end if; end $$;
  create table public.audit_events(action text, resource_id uuid, meta jsonb);
  create function public.audit_event(text,text,text,uuid,text,jsonb) returns void language sql as $$ insert into public.audit_events values ($2,$4,$6) $$;
  create function public.set_updated_at() returns trigger language plpgsql as $$ begin new.updated_at = now(); return new; end $$;
  create table public.businesses(id uuid primary key, name text, status text not null default 'published', deleted_at timestamptz);
  insert into auth.users values ('${staff}');
  insert into public.businesses (id, name) values ${ids.map((id, i) => `('${id}', 'Biz ${i}')`).join(",")};
  create table public.business_ad_slots (
    id uuid primary key default gen_random_uuid(),
    business_id uuid not null unique references public.businesses(id) on delete cascade,
    position integer not null default 0,
    is_active boolean not null default true,
    created_by uuid references auth.users(id) on delete set null,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    source text not null default 'staff' check (source in ('staff', 'listing')),
    auto_until timestamptz
  );
  create trigger business_ad_slots_set_updated_at before update on public.business_ad_slots for each row execute function public.set_updated_at();
  grant select on public.business_ad_slots to authenticated;
  -- The live state before the fix: 0 / 1 / 1, plus a paid listing parked at 500.
  insert into public.business_ad_slots (business_id, position, created_at) values
    ('${A}', 0, '2026-12-07'), ('${B}', 1, '2026-11-29'), ('${C}', 1, '2026-12-06');
  insert into public.business_ad_slots (business_id, position, source, auto_until) values ('${L}', 500, 'listing', now() + interval '30 days');
`);
await db.exec(await readFile(new URL("../supabase/migrations/20270117090000_ad_slot_positions.sql", import.meta.url), "utf8"));

async function as(id) {
  await db.exec("reset role");
  await db.query("select set_config('test.uid', $1, false)", [id ?? ""]);
  await db.exec("set role authenticated");
}
async function lineup() {
  await db.exec("reset role");
  const rows = (await db.query("select business_id, position, source from public.business_ad_slots order by position, created_at")).rows;
  return rows.map((row) => [row.business_id, row.position]);
}
const assign = (business, position, active = true) => db.query("select public.business_ad_assign($1, $2, $3)", [business, position, active]);

test("the migration repairs the live duplicate (oldest first among equals) and leaves the paid listing alone", async () => {
  assert.deepEqual(await lineup(), [[A, 0], [B, 1], [C, 2], [L, 500]]);
});

test("moving down goes after the slot already there, moving up before it", async () => {
  await as(staff);
  await assign(A, 1); // down one
  assert.deepEqual(await lineup(), [[B, 0], [A, 1], [C, 2], [L, 500]]);
  await as(staff);
  await assign(C, 0); // up to the front
  assert.deepEqual(await lineup(), [[C, 0], [B, 1], [A, 2], [L, 500]]);
  await as(staff);
  await assign(B, 1, false); // pause in place: nothing moves
  assert.deepEqual(await lineup(), [[C, 0], [B, 1], [A, 2], [L, 500]]);
  assert.equal((await db.query("select is_active from public.business_ad_slots where business_id = $1", [B])).rows[0].is_active, false);
});

test("the AI daily rotation (front to back, one call per slot) lands exactly", async () => {
  // C0 B1 A2 → rotate: B→0, A→1, C→2
  await as(staff);
  for (const [business, position] of [[B, 0], [A, 1], [C, 2]]) await assign(business, position);
  assert.deepEqual(await lineup(), [[B, 0], [A, 1], [C, 2], [L, 500]]);
});

test("new picks join at the end, removals close the gap, and numbers never repeat", async () => {
  await as(staff);
  await assign(D, 3);
  await as(staff);
  await assign(X, 40); // a far number still ends up next in line
  assert.deepEqual(await lineup(), [[B, 0], [A, 1], [C, 2], [D, 3], [X, 4], [L, 500]]);
  await as(staff);
  const slot = (await db.query("select id from public.business_ad_slots where business_id = $1", [A])).rows[0].id;
  await db.query("select public.business_ad_remove($1)", [slot]);
  assert.deepEqual(await lineup(), [[B, 0], [C, 1], [D, 2], [X, 3], [L, 500]]);
  const dupes = (await db.query("select position, count(*)::int n from public.business_ad_slots where source = 'staff' group by position having count(*) > 1")).rows;
  assert.deepEqual(dupes, []);
});

test("a paid listing slot keeps its place when the desk pauses or 'moves' it", async () => {
  await as(staff);
  await assign(L, 0, false);
  const row = (await db.query("select position, is_active, source from public.business_ad_slots where business_id = $1", [L])).rows[0];
  assert.deepEqual(row, { position: 500, is_active: false, source: "listing" });
  assert.deepEqual((await lineup()).slice(0, 4), [[B, 0], [C, 1], [D, 2], [X, 3]]);
});

test("only the desk can place ads, and the renumber helper is internal", async () => {
  await as(null);
  await assert.rejects(assign(B, 2), (error) => error.code === "42501");
  await as("cccccccc-cccc-4ccc-8ccc-cccccccccccc");
  await assert.rejects(assign(B, 2), (error) => error.code === "42501");
  await as(staff);
  await assert.rejects(db.query("select public.business_ad_renumber()"), (error) => error.code === "42501");
  await assert.rejects(assign(B, 1000), (error) => error.code === "22023");
  await db.exec("reset role");
  const audit = (await db.query("select count(*)::int n from public.audit_events where action in ('ads.assign', 'ads.remove')")).rows[0].n;
  assert.ok(audit >= 9);
});

after(() => db.close());
