/**
 * Schema and RLS verification for backend/supabase/migrations.
 *
 * Runs the real migration files, in filename order, against an embedded Postgres (PGlite), then
 * asserts two things:
 *
 *   1. Structural rules that hold for every table — RLS on, primary key, foreign keys indexed,
 *      updated_at maintained by trigger, money tables with no writable privilege.
 *   2. Behavioural rules — a member cannot read another member's draft, a banned member cannot
 *      write, an order cannot be created or paid from the client, a badge cannot exist without a
 *      recorded source.
 *
 * WHAT THIS DOES NOT PROVE
 * ------------------------
 * PGlite is Postgres compiled to WebAssembly, not Supabase. Three shims are applied below and
 * they are listed in SHIMMED at runtime. In particular the two GiST exclusion constraints
 * (radio_schedule_no_overlap, business_featured_no_overlap) are NOT exercised, because btree_gist
 * is unavailable here. Before release, run this same file against a Supabase preview branch or a
 * local `supabase db reset` and drop the shims — see the migration reconciliation history (docs/00-master-plan.md).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';

const MIGRATIONS = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  'supabase',
  'migrations',
);

const SHIMMED = [];

/**
 * The Supabase surface the migrations legitimately depend on: the request roles, auth.users,
 * auth.uid() reading the JWT subject claim, auth.jwt() and auth.sessions. Recreated here exactly as Supabase defines them.
 */
const SUPABASE_SURFACE = `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin;
  create schema auth;
  create table auth.users (id uuid primary key, email text, email_confirmed_at timestamptz, raw_user_meta_data jsonb, raw_app_meta_data jsonb,
    phone text, phone_confirmed_at timestamptz, deleted_at timestamptz, encrypted_password text, last_sign_in_at timestamptz, updated_at timestamptz);
  create table auth.identities (id text primary key, user_id uuid references auth.users(id) on delete cascade, provider text, provider_id text, identity_data jsonb);
  create function auth.uid() returns uuid language sql stable
    as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create function auth.jwt() returns jsonb language sql stable
    as $$ select coalesce(nullif(current_setting('request.jwt.claim', true), ''), nullif(current_setting('request.jwt.claims', true), ''))::jsonb $$;
  create table auth.sessions (id uuid primary key, user_id uuid references auth.users(id) on delete cascade, created_at timestamptz default now());
  grant usage on schema public, auth to anon, authenticated, service_role;
  grant execute on function auth.uid() to anon, authenticated, service_role;
  grant execute on function auth.jwt() to anon, authenticated, service_role;
  -- Every Supabase project ships with this (initially empty) publication for Realtime.
  create publication supabase_realtime;
`;

/**
 * citext gives us case-insensitive handle and slug uniqueness. PGlite has no citext, so a plain
 * text domain stands in: every format check in the schema already lowercases or regexes the value,
 * so uniqueness behaviour is equivalent for the values these tests use.
 */
const CITEXT_SHIM = `create domain citext as text;`;

function shim(sql) {
  const out = sql
    .replace(/create extension if not exists citext;\n?/g, () => {
      SHIMMED.push('citext replaced by a text domain');
      return '';
    })
    .replace(/create extension if not exists btree_gist;\n?/g, () => {
      SHIMMED.push('btree_gist not installed');
      return '';
    })
    .replace(
      /alter table public\.radio_schedule\s+add constraint radio_schedule_no_overlap[^;]*;/s,
      () => {
        SHIMMED.push('radio_schedule_no_overlap exclusion constraint NOT exercised');
        return '-- shim: exclusion constraint omitted';
      },
    )
    .replace(
      /alter table public\.business_featured\s+add constraint business_featured_no_overlap[^;]*;/s,
      () => {
        SHIMMED.push('business_featured_no_overlap exclusion constraint NOT exercised');
        return '-- shim: exclusion constraint omitted';
      },
    )
    .replace(
      /drop trigger if exists article_versions_guard on public\.article_versions;\s*create trigger article_versions_guard\s+before update or delete on public\.article_versions\s+for each row execute function public\.guard_article_version\(\);/i,
      () => {
        SHIMMED.push('article_versions_guard trigger omitted because it is absent in Production');
        return '-- shim: Production catalog has no article_versions_guard trigger';
      },
    );
  return out;
}

const db = new PGlite();
await db.exec(SUPABASE_SURFACE);
await db.exec(CITEXT_SHIM);

const files = (await readdir(MIGRATIONS)).filter((f) => f.endsWith('.sql')).sort();
for (const file of files) {
  const sql = shim(await readFile(path.join(MIGRATIONS, file), 'utf8'));
  try {
    await db.exec(sql);
  } catch (error) {
    throw new Error(`migration ${file} failed: ${error.message}`);
  }
}

// --------------------------------------------------------------------------- helpers

/** Run fn as a given member (authenticated + jwt sub), or as anon when uid is null. */
async function as(uid, fn) {
  await db.exec('reset role');
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [uid ?? '']);
  if (uid) {
    // The JWT subject was set above; clear it explicitly for anonymous assertions.
  }
  await db.exec(uid ? 'set role authenticated' : 'set role anon');
  try {
    return await fn();
  } finally {
    await db.exec('reset role');
  }
}

const rows = async (sql, params) => (await db.query(sql, params)).rows;

/** Return the error message a statement raises, or null when it succeeds. */
async function fails(sql) {
  try {
    await db.query(sql);
    return null;
  } catch (error) {
    return error.message;
  }
}

const asFails = (uid, sql) => as(uid, () => fails(sql));



// --------------------------------------------------------------------------- fixtures

const U = {
  admin: '77777777-7777-4777-8777-777777777777',
  editor: '11111111-1111-4111-8111-111111111111',
  journalist2: '22222222-2222-4222-8222-222222222222',
  publisher: '33333333-3333-4333-8333-333333333333',
  m1: '44444444-4444-4444-8444-444444444444',
  m2: '55555555-5555-4555-8555-555555555555',
  unverified: '66666666-6666-4666-8666-666666666666',
};

for (const [name, id] of Object.entries(U)) {
  await db.query('insert into auth.users (id, email_confirmed_at) values ($1, $2)', [
    id,
    name === 'unverified' ? null : new Date().toISOString(),
  ]);
}

await db.query("update auth.users set email=$2 where id=$1", [U.admin, 'info.epelawa@gmail.com']);
// Staff accounts are provisioned out of band in production. The test creates them directly as the
// table owner, which is the only role with insert rights on staff_profiles and the grants table.
await db.exec(`
  insert into public.staff_profiles (user_id, is_active) values
    ('${U.admin}', true),
    ('${U.editor}', true),
    ('${U.journalist2}', true),
    ('${U.publisher}', true),
    ('${U.unverified}', true);

  insert into public.staff_capability_grants (user_id, capability) values
    ('${U.admin}', 'admin.access'),
    ('${U.editor}', 'article.create'),
    ('${U.editor}', 'people.manage'),
    ('${U.journalist2}', 'article.create'),
    ('${U.publisher}', 'article.review'),
    ('${U.publisher}', 'article.publish'),
    ('${U.unverified}', 'article.publish'),
    ('${U.publisher}', 'business.review'),
    ('${U.publisher}', 'audit.read'),
    ('${U.publisher}', 'moderation.review'),
    ('${U.publisher}', 'order.manage');

  insert into public.staff_capability_grants (user_id, capability) values
    ('${U.publisher}', 'history.review');

  insert into public.profiles (user_id, handle, display_name) values
    ('${U.m1}', 'member_one', 'Member One'),
    ('${U.m2}', 'member_two', 'Member Two');

  insert into public.authors (display_name, slug) values
    ('Test Byline', 'test-byline')
  on conflict (slug) do nothing;
`);

/**
 * Create and publish a fresh article through the real transition functions.
 * Each test that needs a commentable article calls this, so no test depends on another test
 * having left the database in a particular state.
 */
async function newPublishedArticle(title) {
  const categoryId = (await rows("select id from public.categories where slug = 'epe-division'"))[0].id;
  const authorId = (await rows("select id from public.authors where slug = 'test-byline'"))[0].id;

  const id = await as(U.editor, async () => (await rows(
    `select public.article_create($1, 's', '{"type":"doc"}'::jsonb, $2, $3, null, null) as id`,
    [title, authorId, categoryId],
  ))[0].id);

  const revision = async () =>
    (await rows('select revision from public.articles where id = $1', [id]))[0].revision;

  const r = await revision();
  await as(U.publisher, () => db.query('select public.article_publish($1, $2)', [id, r]));
  return id;
}

test('History publishing requires approved copy, preserves private evidence, and rejects stale decisions', async () => {
  const privateAccount = 'Private family account containing details not approved for publication.';
  const sourceText = 'Private interview transcript held with the contributor only.';
  const consentText = 'I consent to review but sensitive family details must remain private.';
  const rightsText = 'Permission is limited to staff review and must not be published.';
  const inserted = await rows(`
    insert into public.history_contributions
      (contributor_id,title,account,source_description,source_url,consent_version,consent_text,
       community,category,family_name,lineage_description,rights_description)
    values ($1,'Family account',$2,$3,'https://example.org/private-source','history-intake-v2',$4,
       'Community','family-lineage','Private Family','Private lineage context',$5)
    returning id
  `, [U.m1, privateAccount, sourceText, consentText, rightsText]);
  const id = inserted[0].id;
  const missingText = await asFails(U.publisher, `select public.history_contribution_decide('${id}','published',null,null,null,null,null)`);
  assert.match(missingText ?? '', /approved_public_account_required/);
  assert.equal((await rows('select id from public.history_records')).length, 0);

  const approvedText = 'Edited and redacted account with all sensitive family details removed.';
  const approvedCitation = 'Approved public citation, distinct from the private submitted source.';
  const approvedUrl = 'https://public.example.org/archive/item-7';
  await as(U.publisher, () => db.query('select public.history_contribution_decide($1,$2,$3,$4,$5,$6,$7)', [id, 'published', approvedText, null, '   ', approvedCitation, approvedUrl]));
  const publicRows = await as(null, () => rows('select id,title,account,category,family_name,lineage_description,community from public.history_records'));
  assert.equal(publicRows.length, 1);
  assert.equal(publicRows[0].account, approvedText);
  assert.notEqual(publicRows[0].account, privateAccount);
  assert.equal(publicRows[0].category, 'family-lineage');
  assert.equal(publicRows[0].family_name, null);
  assert.equal(publicRows[0].lineage_description, null);
  assert.equal(publicRows[0].community, 'Community');
  const sources = await as(null, () => rows('select citation,source_url from public.history_record_sources'));
  assert.equal(sources.length, 1);
  assert.equal(sources[0].citation, approvedCitation);
  assert.equal(sources[0].source_url, approvedUrl);
  assert.notEqual(sources[0].citation, sourceText);
  assert.notEqual(sources[0].source_url, 'https://example.org/private-source');
  assert.doesNotMatch(JSON.stringify([...publicRows, ...sources]), /Private interview transcript|private-source|sensitive family details must remain private|Permission is limited/i);
  const decisionAudit = (await rows("select action,metadata->>'decision' as decision,metadata->>'record_id' as record_id from public.audit_events where action='history.contribution_decide' and resource_id=$1", [id]))[0];
  assert.equal(decisionAudit.action, 'history.contribution_decide');
  assert.equal(decisionAudit.decision, 'published');
  assert.equal(decisionAudit.record_id, publicRows[0].id);
  const anonymousPrivateRead = await as(null, () => fails('select id from public.history_contributions'));
  assert.match(anonymousPrivateRead ?? '', /permission denied/);
  const privateRow = (await as(U.publisher, () => rows(
    'select account,source_description,consent_text,rights_description from public.history_contributions where id=$1', [id],
  )))[0];
  assert.equal(privateRow.account, privateAccount);
  assert.equal(privateRow.source_description, sourceText);
  assert.equal(privateRow.consent_text, consentText);
  assert.equal(privateRow.rights_description, rightsText);

  const repeated = await asFails(U.publisher, `select public.history_contribution_decide('${id}','published','${approvedText}',null,null,'Approved citation',null)`);
  assert.match(repeated ?? '', /history_contribution_already_reviewed/);
  const revision = await rows(`
    insert into public.history_contributions
      (contributor_id,title,account,source_description,consent_version,consent_text,rights_description)
    values ($1,'Revision request','A private account with sufficient words for review.',
      'Private source details','history-intake-v2','Contributor consent text long enough for validation.',
      'Rights restricted to staff review.') returning id
  `, [U.m2]);
  await as(U.publisher, () => db.query("select public.history_contribution_decide($1,'needs_revision',null,null,null,null,null)", [revision[0].id]));
  assert.equal((await rows("select count(*)::int as n from public.history_records where title='Revision request'"))[0].n, 0);
  const explicitlyApproved = await rows(`
    insert into public.history_contributions
      (contributor_id,title,account,source_description,consent_version,consent_text,community,category,family_name,lineage_description,rights_description)
    values ($1,'Approved family account','Private account that is not public by default.','Private source','history-intake-v2','Consent text for staff review.','Community','family-lineage','Private House','Private lineage details','Rights reviewed by staff.') returning id
  `, [U.m2]);
  await as(U.publisher, () => db.query('select public.history_contribution_decide($1,$2,$3,$4,$5,$6,$7)', [explicitlyApproved[0].id, 'published', approvedText, 'Approved House', 'Approved lineage text', approvedCitation, null]));
  const approvedFields = (await as(null, () => rows("select family_name,lineage_description from public.history_records where title='Approved family account'")))[0];
  assert.equal(approvedFields.family_name, 'Approved House');
  assert.equal(approvedFields.lineage_description, 'Approved lineage text');
  // Turn 4 (20261128000000): one optional p_publish_image flag was added (default false), so the
  // seven-argument calls above still resolve to the single definition and no overload exists.
  assert.equal((await rows("select count(*)::int as n from pg_proc where proname='history_contribution_decide' and pg_get_function_identity_arguments(oid)='p_contribution_id uuid, p_decision text, p_public_account text, p_public_family_name text, p_public_lineage_description text, p_public_citation text, p_public_source_url text, p_publish_image boolean'"))[0].n, 1);
  assert.equal((await rows("select count(*)::int as n from pg_proc where proname='history_contribution_decide' and pronargs <> 8"))[0].n, 0);
});

test('map_correction_decide keeps one callable nine-argument definition; the grant-compatibility stub is gone', async () => {
  assert.equal((await rows("select count(*)::int as n from pg_proc where proname='map_correction_decide' and pg_get_function_identity_arguments(oid)='p_submission_id uuid, p_decision text, p_place_name text, p_details text, p_directions_query text, p_latitude numeric, p_longitude numeric, p_source_note text, p_source_url text'"))[0].n, 1);
  assert.equal((await rows("select count(*)::int as n from pg_proc where proname='map_correction_decide'"))[0].n, 1);
  const decideAcl = (await rows("select has_function_privilege('anon','public.map_correction_decide(uuid,text,text,text,text,numeric,numeric,text,text)','execute') anon_exec, has_function_privilege('authenticated','public.map_correction_decide(uuid,text,text,text,text,numeric,numeric,text,text)','execute') auth_exec, has_function_privilege('service_role','public.map_correction_decide(uuid,text,text,text,text,numeric,numeric,text,text)','execute') service_exec"))[0];
  assert.deepEqual(decideAcl, { anon_exec: false, auth_exec: true, service_exec: false });
});

test('staff_analytics_engagement keeps one definition and stays authenticated-only', async () => {
  assert.equal((await rows("select count(*)::int as n from pg_proc where proname='staff_analytics_engagement' and pg_get_function_identity_arguments(oid)='p_days integer'"))[0].n, 1);
  const engagementAcl = (await rows("select has_function_privilege('anon','public.staff_analytics_engagement(integer)','execute') anon_exec, has_function_privilege('authenticated','public.staff_analytics_engagement(integer)','execute') auth_exec, has_function_privilege('service_role','public.staff_analytics_engagement(integer)','execute') service_exec"))[0];
  assert.deepEqual(engagementAcl, { anon_exec: false, auth_exec: true, service_exec: false });
});

test('the analytics window stays capped no matter what the caller passes', async () => {
  const body = (await rows("select prosrc from pg_proc where proname in ('staff_analytics_timeseries','staff_analytics_top_articles','staff_analytics_engagement')"));
  assert.equal(body.length, 3);
  for (const row of body) assert.match(row.prosrc, /least\(greatest\(p_days, 1\), 365\)/, 'every analytics function clamps p_days to a year');
  const capped = await as(U.admin, () => rows('select count(*)::int as n from public.staff_analytics_engagement(100000)'));
  assert.equal(capped[0].n, 365 * 4, 'a huge window still returns exactly one year of days per metric');
});

test('the security definer form_rate_limit stays callable by service_role only across the full chain', async () => {
  const acl = (await rows("select has_function_privilege('anon','public.form_rate_limit(text,text,integer,integer)','execute') anon_exec, has_function_privilege('authenticated','public.form_rate_limit(text,text,integer,integer)','execute') auth_exec, has_function_privilege('service_role','public.form_rate_limit(text,text,integer,integer)','execute') service_exec"))[0];
  assert.deepEqual(acl, { anon_exec: false, auth_exec: false, service_exec: true });
});

test('configurable roles allow delegated admin entry and granular access while management stays primary-only', async () => {
  // The six standard roles plus Super admin are seeded; nobody is assigned to them.
  assert.deepEqual((await rows("select name from public.staff_roles order by name")).map((r) => r.name), ['Admin', 'Business admin', 'Community manager', 'Editor', 'Finance', 'Moderator', 'News reviewer', 'Radio manager', 'Super admin', 'Support']);
  assert.equal((await rows("select count(*)::int n from public.staff_role_assignments"))[0].n, 0, 'no assignment seeds');
  assert.equal((await as(U.editor, () => rows('select public.staff_roles_authorized() as ok')))[0].ok, false);
  const adminAuthorized=await as(U.admin,()=>rows('select public.staff_roles_authorized() as ok'));
  assert.equal(adminAuthorized[0].ok,true);
  assert.equal((await as(U.admin,()=>rows("select public.has_capability('admin.access') ok")))[0].ok,true,'primary owner can enter');
  const roleId=await as(U.admin,async()=> (await rows("select public.staff_role_save(null,'Test role','',array['admin.access','article.create']) id"))[0].id);
  await db.query('insert into public.staff_role_assignments(user_id,role_id,assigned_by) values($1,$2,$3)',[U.editor,roleId,U.admin]);
  assert.equal((await as(U.editor,()=>rows("select public.has_capability('article.create') ok")))[0].ok,true);
  assert.equal((await as(U.editor,()=>rows("select public.has_capability('admin.access') ok")))[0].ok,true,'owner-assigned role can grant admin entry');
  assert.equal((await as(U.editor,()=>rows("select public.has_capability('staff.roles.manage') ok")))[0].ok,false,'delegated staff cannot manage roles');
  assert.equal((await as(U.m1,()=>rows("select public.has_capability('admin.access') ok")))[0].ok,false,'ordinary member cannot enter');
  assert.equal((await as(U.m1,()=>rows("select public.has_capability('article.create') ok")))[0].ok,false,'ordinary member has no staff capability');
  assert.equal((await as(U.unverified,()=>rows("select public.has_capability('article.publish') ok")))[0].ok,false);
  const escalated=await asFails(U.admin,`select public.staff_role_save(null,'Bad','','{staff.roles.manage}')`);
  assert.match(escalated??'',/privileged_capability_forbidden|staff_role_capabilities_capability_check/);
  const selfAssign=await asFails(U.admin,`select public.staff_role_assign('${U.admin}','${roleId}',true)`);
  assert.match(selfAssign??'',/self_assignment_forbidden/);
  assert.equal((await as(U.admin,()=>rows("select count(*)::int n from public.staff_role_staff_directory('',50)")))[0].n,5);
  assert.match(await asFails(U.editor,"select * from public.staff_role_staff_directory('',50)")??'',/role_management_forbidden/);
  assert.ok((await rows("select count(*)::int n from public.audit_events where action like 'staff.role_%'"))[0].n>=1);
  // admin.access is the Super admin capability: it counts as every desk capability (never staff.roles.manage).
  assert.equal((await as(U.editor,()=>rows("select public.has_capability('article.publish') ok")))[0].ok,true,'admin.access covers every desk');
  assert.equal((await as(U.editor,()=>rows("select public.staff_full_admin() ok")))[0].ok,true);
  // Back to a plain article.create editor for the tests below.
  await db.query('delete from public.staff_role_assignments where user_id=$1 and role_id=$2',[U.editor,roleId]);
  assert.equal((await as(U.editor,()=>rows("select public.has_capability('article.publish') ok")))[0].ok,false);
  assert.equal((await as(U.editor,()=>rows("select public.staff_full_admin() ok")))[0].ok,false);
});
// --------------------------------------------------------------------------- structure
test('every public table has row level security enabled', async () => {
  const unprotected = await rows(`
    select c.relname
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity
    order by 1
  `);
  assert.deepEqual(unprotected.map((r) => r.relname), [], 'tables without RLS');
});

test('every public table has a primary key', async () => {
  const missing = await rows(`
    select c.relname
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r'
      and not exists (
        select 1 from pg_constraint p where p.conrelid = c.oid and p.contype = 'p'
      )
    order by 1
  `);
  assert.deepEqual(missing.map((r) => r.relname), [], 'tables without a primary key');
});

test('every foreign key is indexed, except the documented singleton', async () => {
  const unindexed = await rows(`
    select con.conrelid::regclass::text as tbl, a.attname as col
    from pg_constraint con
    join unnest(con.conkey) k(attnum) on true
    join pg_attribute a on a.attrelid = con.conrelid and a.attnum = k.attnum
    where con.contype = 'f'
      and con.connamespace = 'public'::regnamespace
      and not exists (
        select 1 from pg_index i
        where i.indrelid = con.conrelid and i.indkey[0] = k.attnum
      )
    order by 1, 2
  `);
  // stream_config and ai_settings are singletons (check id = 1); an index over a one-row table is pure overhead.
  const allowed = new Set([
    'stream_config.embedding_permitted_by',
    'stream_config.updated_by',
    // ai_settings is also a singleton (check id = 1).
    'ai_settings.actor_user_id',
    'ai_settings.updated_by',
  ]);
  const offenders = unindexed
    .map((r) => `${r.tbl}.${r.col}`)
    .filter((name) => !allowed.has(name));
  assert.deepEqual(offenders, [], 'foreign keys with no index');
});

test('every table with updated_at maintains it through the trigger', async () => {
  const stale = await rows(`
    select c.relname
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r'
      and exists (
        select 1 from pg_attribute a
        where a.attrelid = c.oid and a.attname = 'updated_at' and a.attnum > 0
      )
      and not exists (
        select 1 from pg_trigger tg
        where tg.tgrelid = c.oid
          and not tg.tgisinternal
          and tg.tgfoid = 'public.set_updated_at'::regproc
      )
    order by 1
  `);
  assert.deepEqual(stale.map((r) => r.relname), [], 'updated_at never updates');
});

test('the webhook ledger and stream config deny everyone by default', async () => {
  const tables = ['payment_events', 'stream_config', 'stream_status_checks'];
  for (const table of tables) {
    const policies = await rows(
      `select policyname from pg_policies where schemaname = 'public' and tablename = $1`,
      [table],
    );
    assert.deepEqual(policies, [], `${table} should have no policy (service role only)`);
  }
});

test('the money tables grant no write privilege to a client role', async () => {
  const writable = await rows(`
    select table_name, privilege_type
    from information_schema.role_table_grants
    where table_schema = 'public'
      and grantee in ('anon', 'authenticated')
      and privilege_type in ('INSERT', 'UPDATE', 'DELETE')
      and table_name in ('orders', 'order_items', 'order_status_history', 'payments',
                         'payment_events', 'delivery_requests')
    order by 1, 2
  `);
  assert.deepEqual(writable, [], 'money tables must not be client-writable');
});

// --------------------------------------------------------------------------- editorial

test('a draft article is invisible to anon and to other journalists, but visible to the owner and a reviewer', async () => {
  const categoryId = (await rows("select id from public.categories where slug = 'epe-division'"))[0].id;
  const authorId = (await rows("select id from public.authors where slug = 'test-byline'"))[0].id;

  const articleId = await as(U.editor, async () => {
    const result = await rows(
      `select public.article_create(
         'A draft that must stay private', 's', '{"type":"doc"}'::jsonb, $1, $2, null, null
       ) as id`,
      [authorId, categoryId],
    );
    return result[0].id;
  });
  assert.ok(articleId, 'article_create returned no id');

  assert.equal((await as(null, () => rows('select id from public.articles'))).length, 0,
    'anon must not see a draft');
  assert.equal((await as(U.journalist2, () => rows('select id from public.articles'))).length, 0,
    'another journalist must not see the draft (IDOR)');
  assert.equal((await as(U.editor, () => rows('select id from public.articles'))).length, 1,
    'the owner must see their own draft');
  assert.equal((await as(U.publisher, () => rows('select id from public.articles'))).length, 1,
    'a reviewer must see the draft');

  const revision = async () =>
    (await rows('select revision from public.articles where id = $1', [articleId]))[0].revision;

  const rPublish = await revision();
  await as(U.publisher, () =>
    db.query('select public.article_publish($1, $2)', [articleId, rPublish]),
  );
  assert.equal((await as(null, () => rows('select slug from public.published_articles'))).length, 1,
    'an authorized publisher may publish the private draft directly');

  // Capability is checked before the revision, so grant it first, then prove the conflict path.
  await db.query(
    "insert into public.staff_capability_grants (user_id, capability) values ($1, 'article.unpublish')",
    [U.publisher],
  );
  const stale = await asFails(U.publisher, `select public.article_unpublish('${articleId}', 999)`);
  assert.match(stale ?? '', /revision_conflict/, 'a stale revision must conflict');

  const rFinal = await revision();
  await as(U.publisher, () =>
    db.query('select public.article_unpublish($1, $2)', [articleId, rFinal]),
  );
  assert.equal((await as(null, () => rows('select id from public.articles'))).length, 0,
    'unpublish must take effect immediately');
});

test('a verified publisher can publish a private draft directly and corrections stay versioned', async () => {
  const categoryId = (await rows("select id from public.categories where slug = 'epe-division'"))[0].id;
  const authorId = (await rows("select id from public.authors where slug = 'test-byline'"))[0].id;
  const firstBody = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Private test-only article body.' }] }] };
  const articleId = await as(U.editor, async () => (await rows(
    'select public.article_create($1, null, $2::jsonb, $3, $4, null, null) as id',
    ['Private direct-publish regression', JSON.stringify(firstBody), authorId, categoryId],
  ))[0].id);

  const currentRevision = async () =>
    (await rows('select revision from public.articles where id = $1', [articleId]))[0].revision;
  const initialRevision = await currentRevision();
  const unprivileged = await asFails(U.editor, `select public.article_publish('${articleId}', ${initialRevision})`);
  assert.match(unprivileged ?? '', /capability_required/, 'article.create alone cannot publish');
  const unverified = await asFails(U.unverified, `select public.article_publish('${articleId}', ${initialRevision})`);
  assert.match(unverified ?? '', /capability_required/, 'an unverified staff email cannot publish');
  assert.equal((await as(U.unverified, () => rows("select public.has_capability('article.publish') as allowed")))[0].allowed, false);

  await as(U.publisher, () => db.query('select public.article_publish($1, $2)', [articleId, initialRevision]));
  const firstVersion = (await rows(
    'select v.id, v.state, v.title from public.articles a join public.article_versions v on v.id = a.published_version_id where a.id = $1',
    [articleId],
  ))[0];
  assert.equal(firstVersion.state, 'approved', 'Production keeps published versions in the approved state');
  assert.equal((await as(null, () => rows('select title from public.published_articles where id = $1', [articleId])))[0].title,
    'Private direct-publish regression', 'only the explicit publish transition makes the article public');

  const frozen = await asFails(U.publisher, `update public.article_versions set title = 'Silently changed' where id = '${firstVersion.id}'`);
  assert.match(frozen ?? '', /permission denied/, 'API publishers cannot edit a published snapshot through table writes');

  const correctionBody = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Private corrected test-only body.' }] }] };
  const revisionBeforeCorrection = await currentRevision();
  await as(U.editor, () => db.query(
    'select public.article_revise($1, $2, $3, null, $4::jsonb, $5, $6, null, null)',
    [articleId, revisionBeforeCorrection, 'Private correction draft', JSON.stringify(correctionBody), authorId, categoryId],
  ));
  assert.equal((await as(null, () => rows('select title from public.published_articles where id = $1', [articleId])))[0].title,
    'Private direct-publish regression', 'the original published version remains public until correction is published');

  const revisionBeforeCorrectionPublish = await currentRevision();
  await as(U.publisher, () => db.query('select public.article_publish($1, $2)', [articleId, revisionBeforeCorrectionPublish]));
  assert.equal((await as(null, () => rows('select title from public.published_articles where id = $1', [articleId])))[0].title,
    'Private correction draft', 'the direct correction publish atomically changes the public pointer');
  const publishAudit = await rows(
    "select metadata->>'publication_mode' as mode from public.audit_events where action = 'article.publish' and resource_id = $1 order by id",
    [articleId],
  );
  assert.deepEqual(publishAudit.map(({ mode }) => mode), ['direct', 'direct'], 'both direct publication actions are audited');

  await db.query(
    "insert into public.staff_capability_grants (user_id, capability) values ($1, 'article.unpublish') on conflict (user_id, capability) do nothing",
    [U.publisher],
  );
  const finalRevision = await currentRevision();
  await as(U.publisher, () => db.query('select public.article_unpublish($1, $2)', [articleId, finalRevision]));
  assert.equal((await as(null, () => rows('select id from public.published_articles where id = $1', [articleId]))).length, 0,
    'the private test article is removed from the public read model after the isolated workflow');
});

test('a private draft update saves submitted values, uses revision CAS, and reopens review as a private draft', async () => {
  const categoryId = (await rows("select id from public.categories where slug = 'epe-division'"))[0].id;
  const authorId = (await rows("select id from public.authors where slug = 'test-byline'"))[0].id;
  const articleId = await as(U.editor, async () => (await rows(
    `select public.article_create($1, null, '{"type":"doc","content":[]}'::jsonb, $2, $3, null, null) as id`,
    ['Private draft before update', authorId, categoryId],
  ))[0].id);

  const denied = await asFails(U.journalist2, `select public.article_draft_update(
    '${articleId}', 1, 'Not my draft', null, '{"type":"doc"}'::jsonb,
    '${authorId}', '${categoryId}', null, null
  )`);
  assert.match(denied ?? '', /not_article_owner/, 'another writer cannot edit a private draft');

  const updatedRevision = await as(U.editor, async () => (await rows(
    `select public.article_draft_update($1, 1, $2, $3, $4::jsonb, $5, $6, null, null) as revision`,
    [articleId, 'Private draft after update', 'A saved summary', JSON.stringify({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Saved private body' }] }] }), authorId, categoryId],
  ))[0].revision);
  assert.equal(updatedRevision, 2, 'saving updates the revision atomically');

  const content = (await rows(
    `select v.title, v.summary, v.body->'content'->0->'content'->0->>'text' as body_text
     from public.articles a join public.article_versions v on v.id = a.current_version_id where a.id = $1`,
    [articleId],
  ))[0];
  assert.deepEqual(content, {
    title: 'Private draft after update',
    summary: 'A saved summary',
    body_text: 'Saved private body',
  }, 'the editor must persist the values the user submitted');

  const stale = await asFails(U.editor, `select public.article_draft_update(
    '${articleId}', 1, 'Stale overwrite', null, '{"type":"doc"}'::jsonb,
    '${authorId}', '${categoryId}', null, null
  )`);
  assert.match(stale ?? '', /revision_conflict/, 'a stale editor cannot overwrite a newer save');

  await as(U.editor, () => db.query('select public.article_submit($1, $2)', [articleId, updatedRevision]));
  const submitted = (await rows(
    `select a.revision, v.state from public.articles a join public.article_versions v on v.id = a.current_version_id where a.id = $1`,
    [articleId],
  ))[0];
  assert.deepEqual(submitted, { revision: 3, state: 'review' }, 'the updated draft is submitted for review');
  assert.equal((await as(null, () => rows('select id from public.published_articles'))).length, 0,
    'submission remains private until the separate review and publish transitions');

  const reopenedRevision = await as(U.editor, async () => (await rows(
    `select public.article_draft_update($1, 3, $2, null, '{"type":"doc"}'::jsonb, $3, $4, null, null) as revision`,
    [articleId, 'Reopened private draft', authorId, categoryId],
  ))[0].revision);
  assert.equal(reopenedRevision, 4, 'editing an unapproved submission advances the revision');
  assert.deepEqual((await rows(
    `select a.revision, v.state from public.articles a join public.article_versions v on v.id = a.current_version_id where a.id = $1`,
    [articleId],
  ))[0], { revision: 4, state: 'draft' }, 'an edited submission returns to a private draft without requiring a reviewer');
  assert.equal((await as(null, () => rows('select id from public.published_articles'))).length, 0,
    'reopened draft remains private');

  const audit = await rows("select action from public.audit_events where resource_id = $1 order by id", [articleId]);
  assert.ok(audit.some((event) => event.action === 'article.draft_update'), 'draft updates are recorded in the audit ledger');
});

test('external News covers are safe, attributed, published by version, and can be cleared and replaced atomically', async () => {
  const categoryId = (await rows("select id from public.categories where slug = 'epe-division'"))[0].id;
  const authorId = (await rows("select id from public.authors where slug = 'test-byline'"))[0].id;
  const body = JSON.stringify({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Cover workflow body remains unchanged.' }] }] });
  const sourceUrl = 'https://commons.wikimedia.org/wiki/File:Test_cover.jpg';
  const licenseUrl = 'https://creativecommons.org/licenses/by/4.0/';
  const createWithCover = async (title, url) => as(U.editor, async () => (await rows(
    `select public.article_create_with_cover($1, null, $2::jsonb, $3, $4, null, null,
      $5, 'A description of the cover image', 'Example photographer', $6, $7, 'News cover') as id`,
    [title, body, authorId, categoryId, url, sourceUrl, licenseUrl],
  ))[0].id);

  const invalid = await asFails(U.editor, `select public.article_create_with_cover(
    'Rejected external cover', null, '{"type":"doc"}'::jsonb, '${authorId}', '${categoryId}',
    null, null, 'http://images.unsplash.com/cover.jpg', 'Alt text', 'Photographer',
    '${sourceUrl}', '${licenseUrl}', null
  )`);
  assert.match(invalid ?? '', /invalid_news_cover_metadata/, 'insecure image links must fail before article creation');

  const articleId = await createWithCover('External cover article', 'https://images.unsplash.com/photo-1234567890?auto=format');
  const original = (await rows(
    `select cover_url, cover_alt, cover_credit, cover_source_url, cover_license_url, cover_caption,
       body->'content'->0->'content'->0->>'text' as body_text
     from public.article_versions where article_id = $1 and version_number = 1`,
    [articleId],
  ))[0];
  assert.deepEqual(original, {
    cover_url: 'https://images.unsplash.com/photo-1234567890?auto=format',
    cover_alt: 'A description of the cover image',
    cover_credit: 'Example photographer',
    cover_source_url: sourceUrl,
    cover_license_url: licenseUrl,
    cover_caption: 'News cover',
    body_text: 'Cover workflow body remains unchanged.',
  });

  const firstRevision = (await rows('select revision from public.articles where id = $1', [articleId]))[0].revision;
  await as(U.publisher, () => db.query('select public.article_publish($1, $2)', [articleId, firstRevision]));
  const firstPublic = (await as(null, () => rows(
    'select cover_url, cover_alt, cover_credit, cover_source_url, cover_license_url from public.published_articles where id = $1',
    [articleId],
  )))[0];
  assert.deepEqual(firstPublic, {
    cover_url: 'https://images.unsplash.com/photo-1234567890?auto=format',
    cover_alt: 'A description of the cover image',
    cover_credit: 'Example photographer',
    cover_source_url: sourceUrl,
    cover_license_url: licenseUrl,
  }, 'the public view returns attribution only from the published version');

  const beforeCorrection = (await rows('select revision from public.articles where id = $1', [articleId]))[0].revision;
  await as(U.editor, () => db.query(
    `select public.article_revise_with_cover($1, $2, 'Private cover correction', null, $3::jsonb, $4, $5,
       null, null, $6, 'Updated alt text', 'Second photographer', $7, $8, 'Updated credit')`,
    [articleId, beforeCorrection, body, authorId, categoryId, 'https://images.unsplash.com/photo-9876543210?auto=format', sourceUrl, licenseUrl],
  ));
  assert.equal((await as(null, () => rows('select cover_url from public.published_articles where id = $1', [articleId])))[0].cover_url,
    'https://images.unsplash.com/photo-1234567890?auto=format', 'a private correction cannot change the live cover');
  const secondRevision = (await rows('select revision from public.articles where id = $1', [articleId]))[0].revision;
  await as(U.publisher, () => db.query('select public.article_publish($1, $2)', [articleId, secondRevision]));
  const versions = await rows(
    'select cover_url, cover_credit from public.article_versions where article_id = $1 order by version_number',
    [articleId],
  );
  assert.deepEqual(versions, [
    { cover_url: 'https://images.unsplash.com/photo-1234567890?auto=format', cover_credit: 'Example photographer' },
    { cover_url: 'https://images.unsplash.com/photo-9876543210?auto=format', cover_credit: 'Second photographer' },
  ], 'a correction appends cover metadata and preserves the prior credited version');
  assert.equal((await as(null, () => rows('select cover_url from public.published_articles where id = $1', [articleId])))[0].cover_url,
    'https://images.unsplash.com/photo-9876543210?auto=format');

  const draftId = await createWithCover('Draft cover switching', 'https://images.unsplash.com/photo-1122334455?auto=format');
  const clearedRevision = (await as(U.editor, () => rows(
    `select public.article_draft_update_with_cover($1, 1, 'Clear the cover', null, $2::jsonb,
      $3, $4, null, null, null, null, null, null, null, null) as revision`,
    [draftId, body, authorId, categoryId],
  )))[0].revision;
  assert.equal(clearedRevision, 2);
  assert.deepEqual((await rows(
    'select cover_url, cover_alt, cover_credit from public.article_versions where article_id = $1 and state = $2',
    [draftId, 'draft'],
  ))[0], { cover_url: null, cover_alt: null, cover_credit: null },
  'clearing the cover wipes the linked image and its metadata in the same version update');
  const remoteRevision = (await as(U.editor, () => rows(
    `select public.article_draft_update_with_cover($1, $2, 'Switch back to URL cover', null, $3::jsonb,
      $4, $5, null, null, $6, 'Alt text', 'Photographer', $7, $8, null) as revision`,
    [draftId, clearedRevision, body, authorId, categoryId, 'https://images.unsplash.com/photo-5566778899?auto=format', sourceUrl, licenseUrl],
  )))[0].revision;
  assert.equal(remoteRevision, 3);
  assert.equal((await rows(
    'select cover_url from public.article_versions where article_id = $1 and state = $2',
    [draftId, 'draft'],
  ))[0].cover_url, 'https://images.unsplash.com/photo-5566778899?auto=format');

  await db.exec('set role service_role');
  assert.equal((await rows('select public.news_cover_url_is_safe($1) as valid', [sourceUrl]))[0].valid, true,
    'the read-only constraint helper remains executable by Supabase service_role');
  await db.exec('reset role');
  assert.match(await asFails(U.editor, `select public.news_cover_url_is_safe('${sourceUrl}')`) ?? '', /permission denied/,
    'ordinary authenticated users cannot call the internal URL helper directly');
});

test('an API client cannot edit or delete a published article version', async () => {
  const version = (await rows("select id from public.article_versions limit 1"))[0].id;
  const edited = await asFails(U.publisher, `update public.article_versions set title = 'changed' where id = '${version}'`);
  assert.match(edited ?? '', /permission denied/, 'article versions are not client-writable');

  const deleted = await asFails(U.publisher, `delete from public.article_versions where id = '${version}'`);
  assert.match(deleted ?? '', /permission denied/, 'version history is not client-deletable');
});

// --------------------------------------------------------------------------- who is who

test('a person cannot be published without a source, and a badge cannot cite another person source', async () => {
  const personId = await as(U.editor, async () => {
    const result = await rows(
      `select public.people_create(
         'Ade Example', 'Ade', 'eko_epe', '', 'Biography text that is long enough to be plausible.',
         false, null, null, null
       ) as id`,
    );
    return result[0].id;
  });

  assert.equal((await as(null, () => rows('select id from public.people'))).length, 0,
    'anon must not see a draft person');

  const noSource = await asFails(U.editor, `select public.people_set_status('${personId}', 'published', 1)`);
  assert.match(noSource ?? '', /person_publish_requires_source/,
    'a published claim without evidence is a defect');

  await db.query(
    "insert into public.people_sources (person_id, kind, citation) values ($1, 'interview', 'Family interview, recorded in January')",
    [personId],
  );
  await as(U.editor, () => db.query('select public.people_set_status($1, $2, 1)', [personId, 'published']));

  const published = (await as(null, () =>
    rows('select slug, is_verified from public.published_people')))[0];
  assert.ok(published, 'a published person must be readable by anon');
  assert.equal(published.is_verified, false, 'an unverified person must not show a badge');

  const otherPerson = await as(U.editor, async () => {
    const result = await rows(
      `select public.people_create(
         'Other Person', 'Other', 'ijebu_epe', '', 'Another biography that is long enough.',
         false, null, null, null
       ) as id`,
    );
    return result[0].id;
  });
  const foreignSource = (await rows(
    "insert into public.people_sources (person_id, kind, citation) values ($1, 'document', 'Source about somebody else') returning id",
    [otherPerson],
  ))[0].id;

  const crossSource = await asFails(
    U.editor,
    `select public.people_verify('${personId}', '${foreignSource}', 'Checked against a source')`,
  );
  assert.match(crossSource ?? '', /source_not_for_person/,
    'evidence about one person cannot verify another');

  const ownSource = (await rows('select id from public.people_sources where person_id = $1 limit 1', [personId]))[0].id;
  await as(U.editor, () =>
    db.query('select public.people_verify($1, $2, $3)', [personId, ownSource, 'Checked against the family interview']),
  );

  const verified = (await as(null, () => rows('select is_verified from public.published_people')))[0];
  assert.equal(verified.is_verified, true, 'a verified person must show the badge');

  // The badge is public. The person behind it is not.
  const reviewer = await asFails(U.m1, 'select verified_by from public.people_verifications');
  assert.match(reviewer ?? '', /permission denied/, 'the reviewer identity must stay private');
  const note = await asFails(null, 'select note from public.people_verifications');
  assert.match(note ?? '', /permission denied/, 'the verification note must stay private');
});

test('achievements persist through profile creation, staff reload, and public publication', async () => {
  const achievement = 'Documented local history and community contributions.';
  const personId = await as(U.editor, async () => {
    const result = await rows(
      `select public.people_create_with_achievements(
         $1, $2, $3, null, $4, false, null, null, null, $5
       ) as id`,
      ['Achievement Keeper', 'Keeper', 'eko_epe', 'A sourced biography is pending review.', achievement],
    );
    return result[0].id;
  });

  const reloaded = (await as(U.editor, () =>
    rows('select full_name, achievements, revision, status from public.people where id = $1', [personId]),
  ))[0];
  assert.equal(reloaded.full_name, 'Achievement Keeper');
  assert.equal(reloaded.achievements, achievement, 'staff reload must retain the submitted achievements');
  assert.equal(reloaded.revision, 1, 'creation stores the profile and achievements in one initial revision');
  assert.equal(reloaded.status, 'draft', 'a new profile remains private until sourced and reviewed');

  await db.query(
    "insert into public.people_sources (person_id, kind, citation) values ($1, 'publication', 'Local history publication, 2025')",
    [personId],
  );
  await as(U.editor, () => db.query(
    'select public.people_set_status($1, $2, $3)', [personId, 'published', reloaded.revision],
  ));

  const publicProfile = (await as(null, () =>
    rows('select full_name, achievements from public.published_people where id = $1', [personId]),
  ))[0];
  assert.equal(publicProfile.achievements, achievement, 'the published read model must retain the same value');
});

// --------------------------------------------------------------------------- members

test('comment threading is one level deep and cannot cross articles', async () => {
  const articleId = await newPublishedArticle('Threading rules');

  const parent = await as(U.m1, async () => (await rows(
    'insert into public.comments (article_id, author_id, body) values ($1, $2, $3) returning id',
    [articleId, U.m1, 'A first comment'],
  ))[0].id);

  const reply = await as(U.m2, async () => (await rows(
    'insert into public.comments (article_id, parent_id, author_id, body) values ($1, $2, $3, $4) returning id',
    [articleId, parent, U.m2, 'A reply at depth one'],
  ))[0].id);

  const tooDeep = await asFails(
    U.m1,
    `insert into public.comments (article_id, parent_id, author_id, body)
     values ('${articleId}', '${reply}', '${U.m1}', 'Reply to a reply')`,
  );
  assert.match(tooDeep ?? '', /comment_thread_depth/, 'replies are one level only');

  // Two layers of defence: the column grant stops a member, the trigger stops the service role.
  const memberMove = await asFails(U.m2, `update public.comments set parent_id = null where id = '${reply}'`);
  assert.match(memberMove ?? '', /permission denied/, 'parent_id is not in the member update grant');
  const serviceMove = await fails(`update public.comments set parent_id = null where id = '${reply}'`);
  assert.match(serviceMove ?? '', /immutable_parent/, 'the trigger must block re-parenting');
});

test('a comment cannot be posted on an unpublished article', async () => {
  const categoryId = (await rows("select id from public.categories where slug = 'epe-division'"))[0].id;
  const authorId = (await rows("select id from public.authors where slug = 'test-byline'"))[0].id;

  const draftId = await as(U.editor, async () => (await rows(
    `select public.article_create('Draft for comment block', 's', '{"type":"doc"}'::jsonb, $1, $2, null, null) as id`,
    [authorId, categoryId],
  ))[0].id);

  const attempt = await asFails(
    U.m1,
    `insert into public.comments (article_id, author_id, body)
     values ('${draftId}', '${U.m1}', 'Comment on a draft')`,
  );
  assert.match(attempt ?? '', /row-level security|violates/, 'draft articles accept no comments');
});

test('a banned member can read but cannot write, and unbanning restores writing', async () => {
  const articleId = await newPublishedArticle('Ban behaviour');

  // Seed a hidden own comment to exercise the own-history RLS policy without requiring
  // members to select the restricted author_id column.
  const priorCommentId = (await rows(
    `insert into public.comments
       (article_id, author_id, body, state, hidden_reason, hidden_by, hidden_at)
     values ($1, $2, $3, 'hidden', $4, $5, now()) returning id`,
    [articleId, U.m1, 'A prior hidden comment', 'Synthetic moderation fixture', U.publisher],
  ))[0].id;

  await db.query(
    'insert into public.member_bans (user_id, reason, issued_by) values ($1, $2, $3)',
    [U.m1, 'Repeated abuse of the comment section', U.publisher],
  );

  const comment = await asFails(
    U.m1,
    `insert into public.comments (article_id, author_id, body)
     values ('${articleId}', '${U.m1}', 'Banned comment')`,
  );
  assert.match(comment ?? '', /row-level security|violates/, 'a ban must block commenting');

  const general = (await rows("select id from public.chat_conversations where kind = 'general'"))[0].id;
  const chat = await asFails(
    U.m1,
    `select public.chat_send('${general}', 'text', 'A banned message', null, null, null, false, null, null)`,
  );
  assert.match(chat ?? '', /restricted/, 'a ban must block posting in Square chats');

  // A ban is not a deletion. The member keeps their own history.
  const own = await as(U.m1, () => rows('select id from public.comments where id = $1', [priorCommentId]));
  assert.equal(own.length, 1, 'a banned member keeps read access to their own hidden comment');
  const otherMember = await as(U.m2, () => rows('select id from public.comments where id = $1', [priorCommentId]));
  assert.equal(otherMember.length, 0, 'another member cannot read the hidden comment');

  await db.query(
    'update public.member_bans set revoked_at = now(), revoked_by = $2 where user_id = $1 and revoked_at is null',
    [U.m1, U.publisher],
  );
  const restored = await as(U.m1, async () => (await rows(
    'insert into public.comments (article_id, author_id, body) values ($1, $2, $3) returning id',
    [articleId, U.m1, 'After the ban was lifted'],
  )).length);
  assert.equal(restored, 1, 'revoking the ban restores writing');
});

test('a chat poll takes one ballot per member (a new choice replaces the old) and ballots stay private', async () => {
  await db.query('delete from public.member_bans where user_id = any($1::uuid[])', [[U.m1, U.m2]]);
  await db.query("update public.profiles set created_at = now() - interval '30 days' where user_id = any($1::uuid[])", [[U.m1, U.m2]]);
  const general = (await rows("select id from public.chat_conversations where kind = 'general'"))[0].id;
  const sent = await as(U.m2, async () => (await rows(
    `select public.chat_send($1, 'poll', null, null, '{"question":"What time should the market close?","options":["6pm","8pm","10pm"]}'::jsonb, null, false, null, null) as j`,
    [general],
  ))[0].j);
  const pollId = sent.id;
  assert.equal(await asFails(U.m1, `select public.chat_poll_vote('${pollId}', '{0}')`), null, 'the first vote is accepted');
  assert.equal(await asFails(U.m1, `select public.chat_poll_vote('${pollId}', '{2}')`), null, 'a new choice replaces the old one');
  assert.deepEqual((await rows('select option_index from public.chat_poll_votes where message_id = $1 and user_id = $2', [pollId, U.m1])).map((r) => r.option_index), [2]);
  assert.match(await asFails(U.m1, `select public.chat_poll_vote('${pollId}', '{0,1}')`) ?? '', /invalid/, 'single-choice polls take one option');
  assert.match(await asFails(U.m1, `select public.chat_poll_vote('${pollId}', '{7}')`) ?? '', /invalid/, 'options must exist');
  assert.match(await asFails(U.m2, `select user_id from public.chat_poll_votes where message_id = '${pollId}'`) ?? '', /permission denied/,
    'members never read other ballots directly');
  const page = await as(U.m2, async () => (await rows('select public.chat_messages_page($1, null, null, 10) as j', [general]))[0].j);
  const poll = page.find((m) => m.id === pollId).poll;
  assert.deepEqual(poll.counts, [0, 0, 1], 'only totals are shown');
  assert.equal(poll.voters, 1);
});

// --------------------------------------------------------------------------- directory

test('a member can submit a listing but cannot publish or verify it themselves', async () => {
  const categoryId = (await rows("select id from public.business_categories where slug = 'food-drink'"))[0].id;

  const businessId = await as(U.m2, async () => (await rows(
    `select public.business_submit(
       'Example Kitchen', $1, 'A description of the business.', 'Epe', '1 Test Road',
       null::text, '08000000000', null::text, null::text, null::text, null::jsonb
     ) as id`,
    [categoryId],
  ))[0].id);

  assert.equal(
    (await rows('select status from public.businesses where id = $1', [businessId]))[0].status,
    'submitted',
    'a submission is never born published',
  );
  assert.equal((await as(null, () => rows('select id from public.published_businesses'))).length, 0,
    'a submitted listing is invisible to anon');

  const selfPublish = await asFails(
    U.m2,
    `select public.business_set_status('${businessId}', 'published', 'Self publish attempt')`,
  );
  assert.match(selfPublish ?? '', /capability_required/, 'an owner cannot publish their own listing');

  await as(U.publisher, () =>
    db.query('select public.business_set_status($1, $2, $3)', [
      businessId,
      'published',
      'Checked the listing by phone',
    ]),
  );
  const live = await as(null, () => rows('select name, is_verified from public.published_businesses'));
  assert.equal(live.length, 1, 'a published listing reaches anon');
  assert.equal(live[0].is_verified, false, 'a published listing is not automatically verified');

  await as(U.publisher, () =>
    db.query('select public.business_verify($1, $2)', [businessId, 'Confirmed by phone and a visit']),
  );
  const verified = await as(null, () => rows('select is_verified from public.published_businesses'));
  assert.equal(verified[0].is_verified, true, 'a verified listing shows the badge');

  const owner = await asFails(U.m2, 'select owner_user_id from public.businesses');
  assert.match(owner ?? '', /permission denied/, 'who owns a listing is not directory content');
});

// --------------------------------------------------------------------------- money

test('a client cannot create an order, mark it paid, or read the webhook ledger', async () => {
  const insertOrder = await asFails(
    U.m1,
    `insert into public.orders (buyer_id, subtotal_kobo, total_kobo, contact_name, contact_phone)
     values ('${U.m1}', 1000, 1000, 'Member One', '08000000000')`,
  );
  assert.match(insertOrder ?? '', /permission denied/, 'orders have no client insert grant');

  const pay = await asFails(
    U.m1,
    "update public.payments set status = 'succeeded', verified_at = now() where false",
  );
  assert.match(pay ?? '', /permission denied/, 'a client must not be able to mark a payment succeeded');

  const ledger = await asFails(U.publisher, 'select * from public.payment_events');
  assert.match(ledger ?? '', /permission denied/,
    'the webhook ledger is service-role only, even with order.manage');

  assert.deepEqual(await as(U.m1, () => rows('select id from public.orders')), [],
    'a buyer sees no orders they do not own');
});

// --------------------------------------------------------------------------- audit and radio

test('the audit trail is readable only with audit.read and cannot be deleted', async () => {
  const withoutCapability = await as(U.editor, () => rows('select id from public.audit_events'));
  assert.deepEqual(withoutCapability, [], 'audit rows are gated, not merely unlisted');

  const withCapability = await as(U.publisher, () => rows('select id from public.audit_events'));
  assert.ok(withCapability.length > 0, 'audit.read exposes the trail');

  const deleted = await asFails(U.publisher, 'delete from public.audit_events');
  assert.match(deleted ?? '', /permission denied/, 'the audit trail is append-only');
});

test('radio status never claims live and never exposes the stream URL', async () => {
  const before = await as(null, () => rows('select status from public.radio_status'));
  assert.equal(before.length, 0, 'no stream configured means no status row at all');

  await db.exec('insert into public.stream_config (id) values (1)');
  const unconfigured = await as(null, () =>
    rows('select status, stream_configured, embedding_permitted from public.radio_status'));
  assert.equal(unconfigured[0].status, 'not_configured',
    'a stream without a URL or embedding permission must not report live');

  const url = await asFails(null, 'select stream_url_encrypted from public.radio_status');
  assert.match(url ?? '', /does not exist|permission denied/, 'the public view cannot express the URL');
});

test('the two exclusion constraints are not exercised under PGlite', { skip: SHIMMED.join('; ') }, () => {
  // Placeholder so the shims appear in the test output instead of being silently skipped.
  // Run this file against a real Postgres or a Supabase preview branch to exercise them.
});

test('record which shims were applied', () => {
  assert.ok(SHIMMED.length > 0, 'the shim list must be discoverable at runtime');
});

test('newsroom RPCs use the live schema, publish directly from a private draft, and unpublish safely', async () => {
  const categoryId = (await rows("select id from public.categories where slug = 'epe-division'"))[0].id;
  const authorId = (await rows("select id from public.authors where slug = 'test-byline'"))[0].id;
  const id = (await as(U.editor, () => rows(
    `select public.article_create($1, null, '{"type":"doc","content":[]}'::jsonb, $2, $3, null, null) as id`,
    ['Live schema direct publish fixture', authorId, categoryId],
  )))[0].id;

  let revision = (await rows('select revision from public.articles where id = $1', [id]))[0].revision;
  await as(U.editor, () => db.query(
    'select public.article_draft_update($1, $2, $3, $4, $5::jsonb, $6, $7, $8, $9)',
    [id, revision, 'Updated private fixture', 'Private summary', '{"type":"doc","content":[]}', authorId, categoryId, null, null],
  ));
  revision = (await rows('select revision from public.articles where id = $1', [id]))[0].revision;
  assert.equal((await as(null, () => rows('select id from public.published_articles where id = $1', [id]))).length, 0,
    'a saved private draft is not visible in the public view');

  await as(U.publisher, () => db.query('select public.article_publish($1, $2)', [id, revision]));
  const published = await as(null, () => rows(
    'select a.current_version_id, a.published_version_id, v.state, v.title from public.articles a join public.article_versions v on v.id = a.published_version_id where a.id = $1',
    [id],
  ));
  assert.equal(published[0].published_version_id, published[0].current_version_id);
  assert.equal(published[0].state, 'approved', 'Production publication uses its existing approved state');
  assert.equal(published[0].title, 'Updated private fixture');
  assert.equal((await as(null, () => rows('select id from public.published_articles where id = $1', [id]))).length, 1,
    'the pointer makes the approved version public');

  await db.query("insert into public.staff_capability_grants (user_id, capability) values ($1, 'article.unpublish') on conflict do nothing", [U.publisher]);
  revision = (await rows('select revision from public.articles where id = $1', [id]))[0].revision;
  await as(U.publisher, () => db.query('select public.article_unpublish($1, $2)', [id, revision]));
  assert.equal((await as(null, () => rows('select id from public.published_articles where id = $1', [id]))).length, 0,
    'unpublishing clears the public pointer');

  revision = (await rows('select revision from public.articles where id = $1', [id]))[0].revision;
  await as(U.publisher, () => db.query('select public.article_publish($1, $2)', [id, revision]));
  const priorPublicVersion = (await rows('select published_version_id from public.articles where id = $1', [id]))[0].published_version_id;
  revision = (await rows('select revision from public.articles where id = $1', [id]))[0].revision;
  const newVersion = (await as(U.editor, () => rows(
    'select public.article_revise($1, $2, $3, $4, $5::jsonb, $6, $7, $8, $9) as id',
    [id, revision, 'Private correction fixture', null, '{"type":"doc","content":[]}', authorId, categoryId, null, null],
  )))[0].id;
  const article = (await rows('select current_version_id, published_version_id from public.articles where id = $1', [id]))[0];
  assert.equal(article.current_version_id, newVersion, 'correction starts as a new private version');
  assert.equal(article.published_version_id, priorPublicVersion, 'the old approved version remains live until the correction is published');

  const privateCurrent = (await rows(
    `select a.current_version_id, a.published_version_id, a.revision, v.state as current_state
     from public.articles a join public.article_versions v on v.id = a.current_version_id
     where a.id = $1`,
    [id],
  ))[0];
  assert.equal(privateCurrent.current_version_id, newVersion);
  assert.equal(privateCurrent.published_version_id, priorPublicVersion);
  assert.equal(privateCurrent.current_state, 'draft', 'the current version is private while the older version remains public');
  const unpublishEventsBefore = (await rows(
    "select count(*)::int as count from public.audit_events where resource_id = $1 and action = 'article.unpublish'",
    [id],
  ))[0].count;

  await as(U.publisher, () => db.query('select public.article_unpublish($1, $2)', [id, privateCurrent.revision]));

  const afterOlderVersionUnpublish = (await rows(
    'select current_version_id, published_version_id, revision from public.articles where id = $1',
    [id],
  ))[0];
  assert.equal(afterOlderVersionUnpublish.current_version_id, newVersion, 'unpublish leaves the private current version untouched');
  assert.equal(afterOlderVersionUnpublish.published_version_id, null, 'unpublish clears the older public pointer');
  assert.equal(afterOlderVersionUnpublish.revision, privateCurrent.revision + 1, 'unpublish advances the article revision');

  const unpublishEventsAfter = (await rows(
    "select count(*)::int as count from public.audit_events where resource_id = $1 and action = 'article.unpublish'",
    [id],
  ))[0].count;
  assert.equal(unpublishEventsAfter, unpublishEventsBefore + 1, 'unpublish emits exactly one new audit event');
  const auditEvent = (await rows(
    "select metadata from public.audit_events where resource_id = $1 and action = 'article.unpublish' order by id desc limit 1",
    [id],
  ))[0];
  assert.equal(auditEvent.metadata.version_id, priorPublicVersion, 'the audit event references the old published version');
});

test('Newsroom RLS grants eligible staff private reads but exposes only the current published snapshot', async () => {
  const categoryId = (await rows("select id from public.categories where slug = 'epe-division'"))[0].id;
  const authorId = (await rows("select id from public.authors where slug = 'test-byline'"))[0].id;
  const id = (await as(U.editor, () => rows(
    `select public.article_create($1, null, '{"type":"doc","content":[]}'::jsonb, $2, $3, null, null) as id`,
    ['RLS private draft fixture', authorId, categoryId],
  )))[0].id;
  const currentVersion = (await rows('select current_version_id from public.articles where id = $1', [id]))[0].current_version_id;

  assert.equal((await as(U.editor, () => rows('select id from public.articles where id = $1', [id]))).length, 1,
    'an article.create owner can read the private article');
  assert.equal((await as(U.editor, () => rows('select id from public.article_versions where id = $1', [currentVersion]))).length, 1,
    'an article.create owner can read their private draft version');
  assert.equal((await as(U.journalist2, () => rows('select id from public.articles where id = $1', [id]))).length, 0,
    'another creating journalist cannot read the private article');
  assert.equal((await as(U.journalist2, () => rows('select id from public.article_versions where id = $1', [currentVersion]))).length, 0,
    'another creating journalist cannot read its private version');
  assert.equal((await as(U.publisher, () => rows('select id from public.articles where id = $1', [id]))).length, 1,
    'review/publish staff can read private articles');
  assert.equal((await as(U.publisher, () => rows('select id from public.article_versions where id = $1', [currentVersion]))).length, 1,
    'review/publish staff can read private versions');
  assert.equal((await as(U.m1, () => rows('select id from public.articles where id = $1', [id]))).length, 0,
    'regular members cannot read private articles');
  assert.equal((await as(U.m1, () => rows('select id from public.article_versions where id = $1', [currentVersion]))).length, 0,
    'regular members cannot read private versions');
  assert.equal((await as(null, () => rows('select id from public.articles where id = $1', [id]))).length, 0,
    'anonymous readers cannot read private articles');
  assert.equal((await as(null, () => rows('select id from public.article_versions where id = $1', [currentVersion]))).length, 0,
    'anonymous readers cannot read private versions');

  let revision = (await rows('select revision from public.articles where id = $1', [id]))[0].revision;
  await as(U.publisher, () => db.query('select public.article_publish($1, $2)', [id, revision]));
  const firstPublished = (await rows('select published_version_id from public.articles where id = $1', [id]))[0].published_version_id;
  assert.equal((await as(null, () => rows('select id from public.article_versions where id = $1', [firstPublished]))).length, 1,
    'the exact approved pointer-selected snapshot remains public');

  revision = (await rows('select revision from public.articles where id = $1', [id]))[0].revision;
  await as(U.editor, () => db.query(
    'select public.article_revise($1, $2, $3, $4, $5::jsonb, $6, $7, $8, $9)',
    [id, revision, 'RLS correction fixture', null, '{"type":"doc","content":[]}', authorId, categoryId, null, null],
  ));
  revision = (await rows('select revision from public.articles where id = $1', [id]))[0].revision;
  await as(U.publisher, () => db.query('select public.article_publish($1, $2)', [id, revision]));
  const secondPublished = (await rows('select published_version_id from public.articles where id = $1', [id]))[0].published_version_id;
  assert.notEqual(secondPublished, firstPublished);
  assert.equal((await as(null, () => rows('select id from public.article_versions where id = $1', [firstPublished]))).length, 0,
    'the formerly approved version is hidden after the publication pointer advances');
  assert.equal((await as(null, () => rows('select id from public.article_versions where id = $1', [secondPublished]))).length, 1,
    'the newly selected approved version is public');

  revision = (await rows('select revision from public.articles where id = $1', [id]))[0].revision;
  await db.query("insert into public.staff_capability_grants (user_id, capability) values ($1, 'article.unpublish') on conflict do nothing", [U.publisher]);
  await as(U.publisher, () => db.query('select public.article_unpublish($1, $2)', [id, revision]));
  assert.equal((await as(null, () => rows('select id from public.article_versions where id = $1', [secondPublished]))).length, 0,
    'the approved version is hidden after unpublish clears its article pointer');
  assert.equal((await as(U.publisher, () => rows('select id from public.article_versions where id = $1', [secondPublished]))).length, 1,
    'authorized staff retain read access to the private approved history');
});

test('draft-save rejects an article without a current version and does not record success', async () => {
  const categoryId = (await rows("select id from public.categories where slug = 'epe-division'"))[0].id;
  const authorId = (await rows("select id from public.authors where slug = 'test-byline'"))[0].id;
  const id = (await as(U.editor, () => rows(
    `select public.article_create($1, null, '{"type":"doc","content":[]}'::jsonb, $2, $3, null, null) as id`,
    ['Missing current-version fixture', authorId, categoryId],
  )))[0].id;

  await db.query('update public.articles set current_version_id = null where id = $1', [id]);
  const revision = (await rows('select revision from public.articles where id = $1', [id]))[0].revision;
  const failure = await asFails(U.editor,
    `select public.article_draft_update('${id}', ${revision}, 'Must not save', null, '{"type":"doc","content":[]}'::jsonb, '${authorId}', '${categoryId}', null, null)`);
  assert.match(failure ?? '', /invalid_transition/);
  assert.equal((await rows('select revision from public.articles where id = $1', [id]))[0].revision, revision,
    'a rejected transition does not bump the article revision');
  assert.equal((await rows("select count(*)::int as count from public.audit_events where resource_id = $1 and action = 'article.draft_update'", [id]))[0].count, 0,
    'a rejected transition does not record a success audit event');
});

test('Newsroom RPC privileges are restricted to verified authenticated staff actions', async () => {
  const procedures = await rows(`
    select p.proname, p.prosecdef, p.proconfig,
           has_function_privilege('anon', p.oid, 'EXECUTE') as anon_execute,
           has_function_privilege('authenticated', p.oid, 'EXECUTE') as authenticated_execute
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in ('article_create','article_draft_update','article_revise','article_submit','article_publish','article_unpublish')
    order by p.proname
    limit 20
  `);
  assert.equal(procedures.length, 6);
  for (const procedure of procedures) {
    assert.equal(procedure.prosecdef, true, `${procedure.proname} runs with its constrained owner privileges`);
    assert.ok((procedure.proconfig ?? []).some((setting) => setting.includes('search_path=""')),
      `${procedure.proname} pins search_path`);
    assert.equal(procedure.anon_execute, false, `${procedure.proname} is not executable by anon`);
    assert.equal(procedure.authenticated_execute, true, `${procedure.proname} is executable by authenticated`);
  }
  const legacyReview = (await rows(`
    select has_function_privilege('anon', p.oid, 'EXECUTE') as anon_execute,
           has_function_privilege('authenticated', p.oid, 'EXECUTE') as authenticated_execute
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'article_review'
    limit 1
  `))[0];
  assert.equal(legacyReview.anon_execute, false);
  assert.equal(legacyReview.authenticated_execute, false,
    'the stale, incompatible review RPC is disabled until a versioned review flow exists');
  const anonymousCreate = await asFails(null,
    `select public.article_create('Anon fixture', null, '{"type":"doc"}'::jsonb, '${U.editor}', '${U.editor}', null, null)`);
  assert.match(anonymousCreate ?? '', /permission denied/i);
});

// --------------------------------------------------------------------------- live time limit
test('live shows past their time limit are ended by the server; others are left alone', async () => {
  // Only one show can be on air at once, so the fixtures take turns.
  await db.query(`insert into public.live_broadcasts (id, title, status, max_minutes, started_at, cf_input_uid) values
    ('77777777-7777-4777-8777-777777777771', 'Overdue fixture', 'live', 5, now() - interval '6 minutes', '${'a'.repeat(32)}')`);
  assert.equal((await rows('select public.live_end_overdue() n'))[0].n, 1);
  await db.query(`insert into public.live_broadcasts (id, title, status, max_minutes, started_at) values
    ('77777777-7777-4777-8777-777777777772', 'Paused overdue fixture', 'paused', 5, now() - interval '10 minutes')`);
  assert.equal((await rows('select public.live_end_overdue() n'))[0].n, 1);
  await db.query(`insert into public.live_broadcasts (id, title, status, max_minutes, started_at) values
    ('77777777-7777-4777-8777-777777777773', 'On time fixture', 'live', 90, now() - interval '6 minutes')`);
  const states = Object.fromEntries((await rows("select title, status, auto_ended_at is not null auto, ingest_off_at from public.live_broadcasts where title like '%fixture'")).map((r) => [r.title, r]));
  assert.equal(states['Overdue fixture'].status, 'ended');
  assert.equal(states['Overdue fixture'].auto, true);
  assert.equal(states['Overdue fixture'].ingest_off_at, null, 'the website still has to switch its input off');
  assert.equal(states['Paused overdue fixture'].status, 'ended');
  assert.equal(states['On time fixture'].status, 'live');
  assert.equal((await rows('select public.live_end_overdue() n'))[0].n, 0, 'running again changes nothing');
  assert.match(await asFails(U.admin, "select public.live_sweep_consume('" + 'b'.repeat(64) + "')") ?? '', /permission denied|service_role_required/);
  assert.match(await asFails(U.admin, 'select public.live_end_overdue()') ?? '', /permission denied/);
  await db.query("delete from public.live_broadcasts where title like '%fixture'");
});

// --------------------------------------------------------------------------- crash reports
test('crash reports: only the website server writes, the same error is counted, staff with audit access read and clear', async () => {
  assert.match(await asFails(U.m1, "select public.app_error_record('android', '1.0.0', 'app', 'TypeError: x', null, '/news')") ?? '', /permission denied/);
  // The website server (service role) writes; here the test owner stands in for it.
  for (let i = 0; i < 3; i += 1) await db.query("select public.app_error_record('android', '1.0.0', 'app', 'TypeError: fixture', 'at x', '/news')");
  await db.query("select public.app_error_record('web', 'abc1234', 'page', 'Error: other fixture', null, '/')");
  const grouped = await rows("select occurrences from public.app_error_reports where message = 'TypeError: fixture'");
  assert.deepEqual(grouped.map((r) => r.occurrences), [3], 'one row, counted three times');
  assert.match(await asFails(U.m1, 'select * from public.app_error_list()') ?? '', /forbidden/);
  const listed = await as(U.admin, () => rows('select message, occurrences from public.app_error_list()'));
  assert.ok(listed.some((r) => r.message === 'Error: other fixture'));
  assert.match(await asFails(U.m1, 'select public.app_error_clear(null)') ?? '', /forbidden/);
  assert.equal((await as(U.admin, () => rows('select public.app_error_clear(null) n')))[0].n, 2);
  // The daily purge is independent of delivery/clearing. Seed its two rows
  // directly: PGlite clock_timestamp() can share the clear's millisecond, so a
  // legacy writer invoked in that same tick is correctly refused by the <=
  // clear boundary. Do not weaken that boundary or sleep to make this test pass.
  await db.query(`insert into public.app_error_reports
    (fingerprint, day, platform, app_version, place, message, first_seen, last_seen)
    values
    (md5('purge-old-fixture'), (now() - interval '61 days')::date, 'web', 'v', 'page', 'Error: old fixture', now() - interval '61 days', now() - interval '61 days'),
    (md5('purge-new-fixture'), now()::date, 'web', 'v', 'page', 'Error: new fixture', now(), now())`);
  assert.match(await asFails(U.admin, 'select public.app_error_purge()') ?? '', /permission denied/);
  assert.equal((await rows('select public.app_error_purge() n'))[0].n, 1);
  assert.deepEqual((await rows("select message from public.app_error_reports where message like 'Error: % fixture'")).map((r) => r.message), ['Error: new fixture']);
  await db.query("delete from public.app_error_reports");
});

test('live sweep retries: failed shutdowns stay eligible after a day, with a back-off time', async () => {
  const cols = await rows("select column_name from information_schema.columns where table_schema = 'public' and table_name = 'live_broadcasts' and column_name in ('ingest_off_attempts', 'ingest_off_next_at') order by 1");
  assert.deepEqual(cols.map((r) => r.column_name), ['ingest_off_attempts', 'ingest_off_next_at']);
  const src = (await rows("select prosrc from pg_proc where proname = 'live_sweep_dispatch'"))[0].prosrc;
  assert.doesNotMatch(src, /interval '1 day'\s*\)/, 'no 24-hour cutoff on pending shutdowns');
  assert.match(src, /ingest_off_next_at is null or ingest_off_next_at <= now\(\)/);
});

// --------------------------------------------------------------------------- staff roles and danger zone
// These run last: the final test empties all content on purpose.

test('the owner makes a member staff with one preset role, changes it, and makes them a member again', async () => {
  const person = '88888888-8888-4888-8888-888888888881';
  await db.query("insert into auth.users (id, email, email_confirmed_at) values ($1, 'helper@example.invalid', now())", [person]);
  const support = (await rows("select id from public.staff_roles where name = 'Support'"))[0].id;
  const editorRole = (await rows("select id from public.staff_roles where name = 'Editor'"))[0].id;
  assert.match(await asFails(U.editor, `select public.staff_member_elevate('${person}', '${support}')`) ?? '', /role_management_forbidden/);
  assert.match(await asFails(U.admin, `select public.staff_member_elevate('${U.unverified}', '${support}')`) ?? '', /member_not_verified/);
  assert.match(await asFails(U.admin, `select public.staff_member_elevate('${U.admin}', '${support}')`) ?? '', /self_assignment_forbidden/);
  assert.equal(await asFails(U.admin, `select public.staff_member_elevate('${person}', '${support}')`), null);
  const caps = async () => (await as(person, () => rows('select public.staff_my_capabilities() c')))[0].c;
  assert.deepEqual(await caps(), ['moderation.review'], 'Support sees only support tools');
  assert.equal((await as(person, () => rows("select public.has_capability('admin.access') ok")))[0].ok, false);
  assert.equal(await asFails(U.admin, `select public.staff_member_elevate('${person}', '${editorRole}')`), null);
  assert.deepEqual([...(await caps())].sort(), ['article.create', 'article.publish', 'article.review', 'article.unpublish', 'site.content'], 'a new role replaces the old one');
  assert.ok((await as(U.admin, () => rows('select public.staff_my_capabilities() c')))[0].c.includes('staff.roles.manage'), 'the owner can manage roles');
  assert.match(await asFails(U.editor, `select public.staff_member_demote('${person}')`) ?? '', /role_management_forbidden/);
  assert.equal(await asFails(U.admin, `select public.staff_member_demote('${person}')`), null);
  assert.deepEqual(await caps(), []);
  assert.equal((await rows('select count(*)::int n from public.staff_profiles where user_id = $1', [person]))[0].n, 0);
});

test('the owner deletes any account except their own; records the person made stay with the owner', async () => {
  const leaver = '88888888-8888-4888-8888-888888888882';
  await db.query("insert into auth.users (id, email, email_confirmed_at) values ($1, 'leaver@example.invalid', now())", [leaver]);
  // A ban the leaver issued would block the delete without the hand-over to the owner.
  await db.query("insert into public.member_bans (user_id, issued_by, reason, expires_at) values ($1, $2, 'fixture', now() + interval '1 minute')", [U.m2, leaver]);
  assert.match(await asFails(U.editor, `select public.admin_member_delete('${leaver}', 'leaver@example.invalid')`) ?? '', /forbidden/);
  assert.match(await asFails(U.admin, `select public.admin_member_delete('${leaver}', 'wrong@example.invalid')`) ?? '', /member_delete_forbidden/);
  assert.match(await asFails(U.admin, `select public.admin_member_delete('${U.admin}', 'info.epelawa@gmail.com')`) ?? '', /member_delete_forbidden/);
  assert.equal(await asFails(U.admin, `select public.admin_member_delete('${leaver}', 'LEAVER@example.invalid')`), null);
  assert.equal((await rows('select count(*)::int n from auth.users where id = $1', [leaver]))[0].n, 0);
  assert.equal((await rows('select count(*)::int n from public.member_bans where issued_by = $1', [leaver]))[0].n, 0, 'nothing points at the deleted account');
  assert.equal((await rows("select count(*)::int n from public.member_bans where issued_by = $1 and reason = 'fixture'", [U.admin]))[0].n, 1, 'the record stays, handed to the owner');
});

test('Square chats: General Group for everyone, DM rules, E2EE envelopes only, receipts, blocks and moderation', async () => {
  await db.query('delete from public.member_bans where user_id = any($1::uuid[])', [[U.m1, U.m2]]);
  await db.query("update public.profiles set created_at = now() - interval '30 days' where user_id = any($1::uuid[])", [[U.m1, U.m2]]);
  const general = (await rows("select id from public.chat_conversations where kind = 'general'"))[0].id;

  // Everyone is in the General Group automatically, and nobody can leave it.
  assert.equal((await rows('select count(*)::int n from public.chat_members where conversation_id = $1 and user_id = any($2::uuid[])', [general, [U.m1, U.m2]]))[0].n, 2);
  assert.match(await asFails(U.m1, `select public.chat_leave('${general}')`) ?? '', /cannot_leave_general/);
  assert.equal(await asFails(U.m1, `select public.chat_member_set('${general}', '{"muted_until":"2999-01-01T00:00:00Z"}'::jsonb)`), null, 'it can be muted');
  const inbox = await as(U.m1, async () => (await rows('select public.chat_inbox() as j'))[0].j);
  assert.equal(inbox[0].kind, 'general', 'the General Group is pinned first');

  // Tables are read through RLS only; every write goes through the functions.
  assert.match(await asFails(U.m1, `insert into public.chat_messages (conversation_id, sender_id, kind, body) values ('${general}', '${U.m1}', 'text', 'x')`) ?? '', /permission denied/);
  assert.match(await asFails(U.m1, 'select body from public.chat_messages') ?? '', /permission denied/);
  assert.match(await asFails(null, 'select public.chat_inbox()') ?? '', /permission denied/);

  // Word filters and the post policy in the General Group.
  await db.query("insert into public.chat_word_filters (phrase, action) values ('forbiddenword', 'block')");
  assert.match(await asFails(U.m1, `select public.chat_send('${general}', 'text', 'This has ForbiddenWord in it', null, null, null, false, null, null)`) ?? '', /blocked_words/);
  // 20270205090000: the phrases for the member-side check on their own phone. Members
  // get block phrases only — flag ones stay server-side — and never the table itself.
  await db.query("insert into public.chat_word_filters (phrase, action) values ('flaggedword', 'flag')");
  assert.deepEqual(await as(U.m1, async () => (await rows('select public.chat_blocked_words() w'))[0].w), ['forbiddenword']);
  await db.query("delete from public.chat_word_filters where action = 'flag'");
  assert.match(await asFails(U.m1, 'select phrase from public.chat_word_filters') ?? '', /permission denied/);
  assert.match(await asFails(null, 'select public.chat_blocked_words()') ?? '', /permission denied/);
  await db.query("update public.chat_conversations set post_policy = 'admins' where id = $1", [general]);
  assert.match(await asFails(U.m1, `select public.chat_send('${general}', 'text', 'Hello all', null, null, null, false, null, null)`) ?? '', /admins_only/);
  await db.query("update public.chat_conversations set post_policy = 'all' where id = $1", [general]);
  await db.query('delete from public.chat_word_filters');
  // New accounts cannot post links in the General Group.
  await db.query("update public.profiles set created_at = now() where user_id = $1", [U.m1]);
  assert.match(await asFails(U.m1, `select public.chat_send('${general}', 'text', 'Visit https://spam.example', null, null, null, false, null, null)`) ?? '', /links_new_account/);
  await db.query("update public.profiles set created_at = now() - interval '30 days' where user_id = $1", [U.m1]);

  // "People I follow" applies until the first message, even in a chat opened earlier.
  const dm = await as(U.m1, async () => (await rows(`select public.chat_open_dm('${U.m2}') as id`))[0].id);
  assert.equal((await rows('select e2ee from public.chat_conversations where id = $1', [dm]))[0].e2ee, true, 'DMs are end-to-end encrypted');
  const env = (b) => JSON.stringify([{ u: U.m2, d: 1, t: 3, b }]);
  await db.query("update public.profiles set message_policy = 'following' where user_id = $1", [U.m2]);
  assert.match(await asFails(U.m1, `select public.chat_send('${dm}', 'e2ee', null, null, null, null, false, null, '${env('Y2lwaGVy')}'::jsonb, 1)`) ?? '', /following_only/);
  await db.query("update public.profiles set message_policy = 'everyone' where user_id = $1", [U.m2]);

  // The server refuses readable text in an E2EE chat and stores only envelopes.
  assert.match(await asFails(U.m1, `select public.chat_send('${dm}', 'text', 'plain words', null, null, null, false, null, null, 1)`) ?? '', /invalid/);
  const first = await as(U.m1, async () => (await rows(`select public.chat_send('${dm}', 'e2ee', null, null, null, null, false, null, '${env('Zmlyc3Q=')}'::jsonb, 1) as j`))[0].j);
  await db.query("update public.profiles set message_policy = 'following' where user_id = $1", [U.m2]);
  const second = await as(U.m1, async () => (await rows(`select public.chat_send('${dm}', 'e2ee', null, null, null, null, false, null, '${env('c2Vjb25k')}'::jsonb, 1) as j`))[0].j);
  assert.ok(second.id, 'an established conversation continues');
  assert.equal((await rows('select count(*)::int n from public.chat_messages where conversation_id = $1 and body is not null', [dm]))[0].n, 0);
  const pushes = await rows("select body, channel, category from public.member_push_queue where user_id = $1 and url = $2", [U.m2, `/chats/${dm}`]);
  assert.equal(pushes.length, 1, 'pushes for one chat collapse into one');
  assert.equal(pushes[0].body, 'New message', 'pushes never carry private text');
  assert.equal(pushes[0].category, 'chat_reply');

  // Each device reads only its own envelope.
  const page = await as(U.m2, async () => (await rows('select public.chat_messages_page($1, 1, null, 10) as j', [dm]))[0].j);
  assert.equal(page.find((m) => m.id === second.id).envelope.body, 'c2Vjb25k');
  const otherDevice = await as(U.m2, async () => (await rows('select public.chat_messages_page($1, 2, null, 10) as j', [dm]))[0].j);
  assert.equal(otherDevice.find((m) => m.id === second.id).envelope, null);

  // Read cursor: unread counts drop as the reader catches up.
  assert.equal(await as(U.m2, async () => (await rows('select public.chat_unread_total() as n'))[0].n) >= 2, true);
  assert.equal(await asFails(U.m2, `select public.chat_mark_read('${dm}', '${first.created_at}')`), null);
  const dmRow = async () => (await as(U.m2, async () => (await rows('select public.chat_inbox() as j'))[0].j)).find((c) => c.id === dm);
  assert.equal((await dmRow()).unread, 1);
  assert.equal(await asFails(U.m2, `select public.chat_mark_read('${dm}', null)`), null);
  assert.equal((await dmRow()).unread, 0);

  // One reaction per member; a block stops edits; delete for everyone clears the envelopes.
  assert.equal(await asFails(U.m2, `select public.chat_react('${second.id}', '👍')`), null);
  assert.equal(await asFails(U.m2, `select public.chat_react('${second.id}', '❤️')`), null);
  assert.equal((await rows('select count(*)::int n from public.chat_reactions where message_id = $1', [second.id]))[0].n, 1);
  await db.query('insert into public.member_blocks (blocker_id, blocked_id) values ($1, $2)', [U.m2, U.m1]);
  assert.match(await asFails(U.m1, `select public.chat_message_edit('${second.id}', null, '${env('ZWRpdA==')}'::jsonb)`) ?? '', /blocked/);
  assert.match(await asFails(U.m1, `select public.chat_send('${dm}', 'e2ee', null, null, null, null, false, null, '${env('eA==')}'::jsonb, 1)`) ?? '', /blocked/);
  assert.equal(await asFails(U.m1, `select public.chat_message_delete('${second.id}', true)`), null);
  assert.equal((await rows('select count(*)::int n from public.chat_envelopes where message_id = $1', [second.id]))[0].n, 0);
  await db.query('delete from public.member_blocks where blocker_id = $1 and blocked_id = $2', [U.m2, U.m1]);
  await db.query("update public.profiles set message_policy = 'everyone' where user_id = $1", [U.m2]);

  // Groups: who-can-add is respected; the owner manages roles.
  await db.query("insert into public.member_privacy (user_id, who_can_add) values ($1, 'nobody') on conflict (user_id) do update set who_can_add = 'nobody'", [U.m2]);
  const group = await as(U.m1, async () => (await rows(`select public.chat_group_create('Market traders', null, null, 'private', false, array['${U.m2}']::uuid[]) as j`))[0].j);
  assert.equal(group.added.length, 0);
  assert.equal(group.skipped[0].reason, 'invite_only');
  await db.query("update public.member_privacy set who_can_add = 'everyone' where user_id = $1", [U.m2]);
  const added = await as(U.m1, async () => (await rows(`select public.chat_members_add('${group.id}', array['${U.m2}']::uuid[]) as j`))[0].j);
  assert.equal(added.added.length, 1);
  assert.match(await asFails(U.m2, `select public.chat_member_remove('${group.id}', '${U.m1}', false, null)`) ?? '', /admins_only/);

  // Staff moderation: a chat mute stops sending everywhere and is recorded.
  const report = await as(U.m2, async () => (await rows(`select public.chat_report('user', null, null, '${U.m1}', 'spam', 'Keeps posting adverts', null) as id`))[0].id);
  assert.match(await asFails(U.m2, `select public.staff_chat_report_resolve('${report}', 'mute', 'Spam in chats', 24)`) ?? '', /forbidden/);
  assert.equal(await asFails(U.publisher, `select public.staff_chat_report_resolve('${report}', 'mute', 'Spam in chats', 24)`), null);
  assert.match(await asFails(U.m1, `select public.chat_send('${general}', 'text', 'Hello again', null, null, null, false, null, null)`) ?? '', /chat_muted/);
  assert.equal((await rows("select status from public.chat_reports where id = $1", [report]))[0].status, 'actioned');
  await db.query('delete from public.chat_restrictions where user_id = $1', [U.m1]);
  const posted = await as(U.publisher, async () => (await rows(`select public.staff_chat_post(null, 'Welcome to the General Group', true, false, true) as id`))[0].id);
  assert.equal((await rows('select sender_id, as_org from public.chat_messages where id = $1', [posted]))[0].as_org, true, 'staff can post as Epe Lawa');
  assert.equal((await rows('select count(*)::int n from public.chat_pins where message_id = $1', [posted]))[0].n, 1);
});

test('E2EE keys: every device is approved at once (T135, the other phones are told); prekeys are handed out once', async () => {
  const key = (n) => Buffer.alloc(33, n).toString('base64');
  const sig = Buffer.alloc(64, 9).toString('base64');
  const first = await as(U.m1, async () => (await rows(
    `select public.e2ee_device_register(11, 101, $1, 1, $2, $3, 'Phone', $4::jsonb) as j`,
    [key(1), key(2), sig, JSON.stringify([{ id: 1, key: key(3) }, { id: 2, key: key(4) }])],
  ))[0].j);
  assert.equal(first.approved, true);
  const second = await as(U.m1, async () => (await rows(
    `select public.e2ee_device_register(12, 102, $1, 1, $2, $3, 'Tablet', '[]'::jsonb) as j`, [key(5), key(6), sig],
  ))[0].j);
  assert.equal(second.approved, true, 'a new phone never waits for approval (T135)');
  assert.match((await rows("select pg_get_functiondef('public.e2ee_device_register(integer,integer,text,integer,text,text,text,jsonb)'::regprocedure) d"))[0].d, /New phone added to your chats/, 'the other phones are told');
  assert.equal(await asFails(U.m1, 'select public.e2ee_device_decide(11, 12, true)'), null);
  const bundles = await as(U.m2, async () => (await rows(`select public.e2ee_bundles('[{"u":"${U.m1}","d":11}]'::jsonb) as j`))[0].j);
  assert.equal(bundles[0].prekey.id, 1);
  const again = await as(U.m2, async () => (await rows(`select public.e2ee_bundles('[{"u":"${U.m1}","d":11}]'::jsonb) as j`))[0].j);
  assert.equal(again[0].prekey.id, 2, 'each one-time prekey is used once');
  assert.match(await asFails(U.m2, 'select public.e2ee_device_decide(11, 12, false)') ?? '', /not_allowed/);
});

test('danger zone: owner only, exact phrase, and "delete everything" keeps accounts, staff, roles and settings', async () => {
  for (const fn of ['admin_danger_delete_all_news', 'admin_danger_wipe_content']) {
    assert.match(await asFails(U.editor, `select public.${fn}('DELETE ALL DATA')`) ?? '', /forbidden/, fn);
    assert.match(await asFails(U.m1, `select public.${fn}('DELETE ALL NEWS')`) ?? '', /forbidden/, fn);
    assert.match(await asFails(U.admin, `select public.${fn}('delete')`) ?? '', /confirmation_mismatch/, fn);
  }
  const before = (await rows('select (select count(*) from public.profiles)::int p, (select count(*) from public.staff_profiles)::int s, (select count(*) from public.staff_roles)::int r, (select count(*) from auth.users)::int u'))[0];
  assert.equal(await asFails(U.admin, "select public.admin_danger_delete_all_news('DELETE ALL NEWS')"), null);
  assert.equal((await rows('select count(*)::int n from public.articles'))[0].n, 0);
  assert.equal(await asFails(U.admin, "select public.admin_danger_wipe_content('DELETE ALL DATA')"), null);
  assert.equal((await rows('select count(*)::int n from archive.forum_threads'))[0].n, 0);
  assert.equal((await rows('select count(*)::int n from public.chat_messages'))[0].n, 0);
  assert.equal((await rows("select count(*)::int n from public.chat_conversations where kind <> 'general'"))[0].n, 0);
  assert.equal((await rows("select count(*)::int n from public.chat_conversations where kind = 'general'"))[0].n, 1, 'the General Group stays');
  assert.equal((await rows('select count(*)::int n from public.businesses'))[0].n, 0);
  const after = (await rows('select (select count(*) from public.profiles)::int p, (select count(*) from public.staff_profiles)::int s, (select count(*) from public.staff_roles)::int r, (select count(*) from auth.users)::int u'))[0];
  assert.deepEqual(after, before, 'accounts, profiles, staff and roles are untouched');
});

// --------------------------------------------------------------------------- 20270116090000 + 20270117090000
// Item 12: behaviour of the notifications / listings / ads migration on the full chain,
// and item 9's gapless ad line-up with the real capability checks.

async function ownedBusiness(owner, name, status) {
  const categoryId = (await rows("select id from public.business_categories where is_active order by sort_order limit 1"))[0].id;
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return (await rows(
    `insert into public.businesses (slug, owner_user_id, name, category_id, status, published_at, review_note)
     values ($1, $2, $3, $4, $5, case when $5 = 'published' then now() end, case when $5 = 'rejected' then 'Missing phone' end) returning id`,
    [slug, owner, name, categoryId, status],
  ))[0].id;
}

test('20270116090000: an owner edit of a live listing stays live; a declined one goes back to review', async () => {
  const categoryId = (await rows("select id from public.business_categories where is_active order by sort_order limit 1"))[0].id;
  const live = await ownedBusiness(U.m1, 'Owner Edit Shop', 'published');
  const declined = await ownedBusiness(U.m1, 'Declined Edit Shop', 'rejected');
  const call = (id, name, website = 'https://example.com') =>
    `select public.member_business_update('${id}', '${name}', '${categoryId}', 'New words', 'Epe', null, null, '+2348012345678', null, null, '${website}') as r`;

  assert.equal((await as(U.m1, () => rows(call(live, 'Owner Edit Shop Two'))))[0].r, 'live');
  const after = (await rows('select name, status, website from public.businesses where id = $1', [live]))[0];
  assert.deepEqual(after, { name: 'Owner Edit Shop Two', status: 'published', website: 'https://example.com' }, 'auto-approved: still published with the change applied');
  const audit = await rows("select metadata from public.audit_events where action = 'business.edit' and resource_id = $1", [live]);
  assert.equal(audit.at(-1)?.metadata?.auto_approved, true);

  assert.equal((await as(U.m1, () => rows(call(declined, 'Declined Edit Shop'))))[0].r, 'review');
  assert.deepEqual((await rows('select status, review_note from public.businesses where id = $1', [declined]))[0], { status: 'submitted', review_note: null });

  assert.match(await asFails(U.m2, call(live, 'Hijacked')), /not_business_owner/, 'only the owner may edit');
  assert.match(await asFails(U.m1, call(live, 'Owner Edit Shop', 'http://insecure.example')), /business_fields_invalid/);
  assert.match(await asFails(null, call(live, 'Anon')), /permission denied/);
});

test('20270116090000: system alerts reach Owner / Super admin / Developer only, in plain words', async () => {
  const recipients = (await rows('select user_id from public.ops_alert_recipients()')).map((row) => row.user_id);
  assert.ok(recipients.includes(U.admin), 'the owner account gets system alerts');
  for (const other of [U.editor, U.publisher, U.journalist2, U.m1]) assert.ok(!recipients.includes(other), `${other} must not get system alerts`);
  assert.equal((await rows("select public.plain_alert_text('Backup failed ERROR: relation x does not exist SQLSTATE 42P01') as t"))[0].t, 'Backup failed');
  assert.equal((await rows("select public.plain_alert_text(E'Usage high\\nstack line') as t"))[0].t, 'Usage high');
  for (const fn of ['ops_alert_recipients()', 'plain_alert_text(text)', 'ops_notify_admins(text, text, text)', 'business_ad_renumber(uuid, boolean)']) {
    for (const role of ['anon', 'authenticated']) {
      assert.equal((await rows(`select has_function_privilege('${role}', 'public.${fn}', 'execute') as ok`))[0].ok, false, `${role} must not run ${fn}`);
    }
  }
  for (const column of ['in_app_support', 'push_support']) {
    assert.equal((await rows(`select has_column_privilege('authenticated', 'public.notification_preferences', '${column}', 'update') as ok`))[0].ok, true);
  }
});

test('20270116090000: a live listing order puts the business in the carousel and Featured until it ends', async () => {
  const id = await ownedBusiness(U.m2, 'Promoted Listing Shop', 'published');
  const ends = new Date(Date.now() + 7 * 864e5).toISOString();
  await db.query(
    `insert into public.listing_orders (reference, business_id, owner_user_id, status, starts_at, ends_at) values ('EL-PROMO1', $1, $2, 'live', now(), $3)`,
    [id, U.m2, ends],
  );
  const slot = (await rows('select position, source, is_active from public.business_ad_slots where business_id = $1', [id]))[0];
  assert.deepEqual(slot, { position: 500, source: 'listing', is_active: true });
  assert.equal((await rows('select count(*)::int n from public.business_featured where business_id = $1 and ends_at > now()', [id]))[0].n, 1);
  assert.equal((await rows('select count(*)::int n from public.business_ad_carousel where business_id = $1', [id]))[0].n, 1, 'shown publicly');
  await db.query("update public.listing_orders set status = 'expired' where reference = 'EL-PROMO1'");
  assert.equal((await rows('select is_active from public.business_ad_slots where business_id = $1', [id]))[0].is_active, false);
  assert.equal((await rows('select count(*)::int n from public.business_ad_carousel where business_id = $1', [id]))[0].n, 0, 'gone when it ends');
});

test('20270117090000: the desk line-up stays gapless with the real capability checks; listings keep their place', async () => {
  const a = await ownedBusiness(null, 'Ad Desk One', 'published');
  const b = await ownedBusiness(null, 'Ad Desk Two', 'published');
  const c = await ownedBusiness(null, 'Ad Desk Three', 'published');
  await db.query("delete from public.business_ad_slots where source = 'staff'");
  for (const [id, position] of [[a, 0], [b, 0], [c, 7]]) {
    await as(U.admin, () => db.query('select public.business_ad_assign($1, $2, true)', [id, position]));
  }
  const desk = async () => (await rows("select business_id, position from public.business_ad_slots where source = 'staff' order by position")).map((row) => [row.business_id, row.position]);
  assert.deepEqual(await desk(), [[b, 0], [a, 1], [c, 2]], 'a new pick at 0 goes first; a far number joins the end');
  await as(U.admin, () => db.query('select public.business_ad_assign($1, 2, true)', [b]));
  assert.deepEqual(await desk(), [[a, 0], [c, 1], [b, 2]], 'moving down lands after the slot already there');
  const slotId = (await rows('select id from public.business_ad_slots where business_id = $1', [c]))[0].id;
  await as(U.admin, () => db.query('select public.business_ad_remove($1)', [slotId]));
  assert.deepEqual(await desk(), [[a, 0], [b, 1]]);
  assert.match(await asFails(U.m1, `select public.business_ad_assign('${a}', 0, true)`), /permission|forbidden|capability|42501|not allowed/i);
  assert.equal((await rows("select count(*)::int n from public.business_ad_slots where source = 'listing' and position <> 500"))[0].n, 0, 'listing slots are never renumbered');
});

// --------------------------------------------------------------------------- 20270118090000
// Item 14: the app update popup settings live in Admin Settings ('app.update').

test('20270118090000: app.update is public, admin-only to change, and strictly checked', async () => {
  const read = async (uid) => (await as(uid, () => rows("select value from public.app_settings where key = 'app.update'")))[0]?.value;
  assert.deepEqual(await read(null), { latest_version: '', min_version: '', notes: '', ios_url: '' }, 'everyone (even signed out) can read it');
  const set = (value) => `select public.staff_setting_set('app.update', '${JSON.stringify(value).replace(/'/g, "''")}'::jsonb)`;
  const good = { latest_version: '1.1.0', min_version: '1.0.5', notes: '  Faster Map AI and a new app tour.  ', ios_url: '' };

  assert.equal(await asFails(U.admin, set(good)), null);
  assert.deepEqual(await read(U.m1), { ...good, notes: 'Faster Map AI and a new app tour.' }, 'saved and trimmed');

  for (const [value, code] of [
    [{ ...good, min_version: '1.2' }, /minimum_above_latest/],
    [{ ...good, latest_version: '', min_version: '1.0' }, /minimum_above_latest/],
    [{ ...good, latest_version: 'v1.1' }, /invalid_version/],
    [{ ...good, min_version: '1..0' }, /invalid_version/],
    [{ ...good, extra: 'x' }, /invalid_app_update/],
    [{ ...good, notes: 5 }, /invalid_app_update/],
    [{ ...good, notes: 'x'.repeat(501) }, /notes_too_long/],
    [{ ...good, ios_url: 'http://apps.apple.com/app/id1' }, /invalid_ios_url/],
  ]) {
    assert.match(await asFails(U.admin, set(value)) ?? '', code, JSON.stringify(value));
  }
  assert.equal(await asFails(U.admin, set({ ...good, latest_version: '1.10.0', min_version: '1.9.9', ios_url: 'https://apps.apple.com/ng/app/epe-lawa/id123' })), null, 'numeric, not text, comparison');
  assert.match(await asFails(U.m1, set(good)) ?? '', /not_allowed/, 'members cannot change it');
  assert.match(await asFails(null, set(good)) ?? '', /permission denied/, 'signed-out people cannot call it');
  assert.equal((await rows("select has_function_privilege('authenticated', 'public.app_version_parts(text)', 'execute') ok"))[0].ok, false);
  assert.equal(await asFails(U.admin, "select public.staff_setting_set('listing.payment_note', '\"Pay within 24 hours\"'::jsonb)"), null, 'listing settings still work');
});

// --------------------------------------------------------------------------- 20270119090000
// Item 16: durable audit evidence.

test('20270119090000: the audit trail is append-only even for the database owner, except the FK detach and 24-month retention', async () => {
  await db.query("insert into public.audit_events (actor_kind, action, resource_type, outcome) values ('system', 'fixture.recent', 'site', 'success')");
  assert.match(await fails("update public.audit_events set action = 'tampered' where action = 'fixture.recent'") ?? '', /audit_events_append_only/);
  assert.match(await fails("update public.audit_events set metadata = '{\"x\":1}'::jsonb where action = 'fixture.recent'") ?? '', /audit_events_append_only/);
  assert.match(await fails("delete from public.audit_events where action = 'fixture.recent'") ?? '', /audit_events_append_only/);
  assert.match(await fails('truncate public.audit_events') ?? '', /audit_events_append_only/);
  await db.query("insert into public.audit_events (actor_kind, action, resource_type, outcome, created_at) values ('system', 'fixture.old', 'site', 'success', now() - interval '25 months')");
  assert.equal(await fails("delete from public.audit_events where action = 'fixture.old'"), null, 'rows past the 24-month retention may go');
  assert.equal((await rows("select count(*)::int n from public.audit_events where action = 'fixture.recent'"))[0].n, 1);
});

test('20270119090000: "delete all data" keeps the audit trail and records what it removed', async () => {
  await db.query("insert into public.audit_events (actor_kind, action, resource_type, outcome) values ('system', 'fixture.before_wipe', 'site', 'success')");
  const before = (await rows('select count(*)::int n from public.audit_events'))[0].n;
  assert.equal(await asFails(U.admin, "select public.admin_danger_wipe_content('DELETE ALL DATA')"), null);
  assert.equal((await rows("select count(*)::int n from public.audit_events where action = 'fixture.before_wipe'"))[0].n, 1, 'earlier evidence survives');
  assert.equal((await rows('select count(*)::int n from public.audit_events'))[0].n, before + 1, 'plus one line for the wipe');
  const line = (await rows("select actor_id, metadata from public.audit_events where action = 'danger.wipe_content' order by id desc limit 1"))[0];
  assert.equal(line.actor_id, U.admin);
  for (const key of ['articles', 'chat_messages', 'businesses', 'forum_threads_archived']) assert.equal(typeof line.metadata[key], 'number', key);
});

test('20270119090000: deleting a member leaves evidence (hashed email, counts) and their own audit lines, detached', async () => {
  const gone = '88888888-8888-4888-8888-888888888883';
  await db.query("insert into auth.users (id, email, email_confirmed_at) values ($1, 'gone@example.invalid', now())", [gone]);
  await db.query("insert into public.member_bans (user_id, issued_by, reason, expires_at) values ($1, $2, 'evidence fixture', now() + interval '1 minute')", [U.m2, gone]);
  await db.query("insert into public.audit_events (actor_id, actor_kind, action, resource_type, outcome) values ($1, 'member', 'fixture.by_gone', 'member', 'success')", [gone]);
  assert.equal(await asFails(U.admin, `select public.admin_member_delete('${gone}', 'gone@example.invalid')`), null);
  const line = (await rows("select actor_id, metadata from public.audit_events where action = 'member.delete' and resource_id = $1", [gone]))[0];
  assert.equal(line.actor_id, U.admin);
  const expected = createHash('sha256').update('gone@example.invalid').digest('hex');
  assert.equal(line.metadata.email_sha256, expected, 'the email is kept only as a hash');
  assert.ok(!JSON.stringify(line.metadata).includes('gone@example.invalid'), 'never the email itself');
  assert.ok('account_created' in line.metadata, 'when the account was made (null in this auth stub)');
  assert.equal(line.metadata.reassigned_to_actor['member_bans.issued_by'], 1, 'what was handed to the owner');
  const own = await rows("select actor_id from public.audit_events where action = 'fixture.by_gone'");
  assert.deepEqual(own, [{ actor_id: null }], 'their own audit lines stay, detached from the deleted account');
});

// Item 17: archived forum media and counts.

test('20270119091000: profiles no longer report archived forum counts and forum categories cannot be followed', async () => {
  const card = (await as(U.m2, () => rows("select public.member_profile_card('member_one') c")))[0].c;
  assert.equal(card.handle, 'member_one');
  for (const key of ['threads', 'posts', 'answers']) assert.ok(!(key in card), `${key} is gone`);
  for (const key of ['followers', 'following', 'viewer_follows', 'message_block']) assert.ok(key in card, `${key} stays`);
  assert.match(await asFails(U.m1, "select public.topic_follow_toggle('forum_category', gen_random_uuid())") ?? '', /follow_type_invalid/);
  const fn = (await rows("select pg_get_functiondef('public.topic_follow_toggle(text,uuid)'::regprocedure) d, pg_get_functiondef('public.member_profile_card(text)'::regprocedure) p"))[0];
  assert.doesNotMatch(fn.d + fn.p, /archive\.|forum_/, 'neither reaches into the forum archive');
  assert.equal((await rows("select count(*)::int n from public.topic_follows where topic_type = 'forum_category'"))[0].n, 0);
});

// Business page "Message" (turn 114).

test('20270120090000: Message on a business page opens the chat with its owner, never exposing the owner id', async () => {
  // (member 2 is still under the item-16 test's short ban; owners may be banned, visitors not)
  await ownedBusiness(U.m2, 'Message Owner Shop', 'published');
  await ownedBusiness(null, 'Unclaimed Shop', 'published');
  const id = (await as(U.m1, () => rows("select public.business_open_chat('message-owner-shop') id")))[0].id;
  assert.ok(id, 'a conversation id comes back');
  const members = await rows('select user_id from public.chat_members where conversation_id = $1 order by user_id', [id]);
  assert.deepEqual(members.map((r) => r.user_id).sort(), [U.m2, U.m1].sort(), 'the visitor and the owner');
  assert.equal((await as(U.m1, () => rows("select public.business_open_chat('message-owner-shop') id")))[0].id, id, 'the same chat again');
  assert.match(await asFails(U.m2, "select public.business_open_chat('message-owner-shop')") ?? '', /business_own_listing/);
  assert.match(await asFails(U.m1, "select public.business_open_chat('unclaimed-shop')") ?? '', /business_owner_unavailable/);
  assert.match(await asFails(U.m1, "select public.business_open_chat('no-such-shop')") ?? '', /business_owner_unavailable/);
  assert.match(await asFails(null, "select public.business_open_chat('message-owner-shop')") ?? '', /permission denied|sign_in_required/);
});

// --------------------------------------------------------------------------- 20270121090000
// Phase F: iPhone store policy for listing prices ('store.policy').

test('20270121090000: store.policy is public, off by default, admin-only and exactly one boolean', async () => {
  const read = async (uid) => (await as(uid, () => rows("select value from public.app_settings where key = 'store.policy'")))[0]?.value;
  assert.deepEqual(await read(null), { ios_listing_prices: false }, 'everyone (even signed out) can read it; prices hidden on iPhone by default');
  const set = (value) => `select public.staff_setting_set('store.policy', '${JSON.stringify(value).replace(/'/g, "''")}'::jsonb)`;
  for (const value of [{ ios_listing_prices: 'yes' }, { ios_listing_prices: true, extra: 1 }, {}, ['x'], true]) {
    assert.match(await asFails(U.admin, set(value)) ?? '', /invalid_store_policy/, JSON.stringify(value));
  }
  assert.match(await asFails(U.m1, set({ ios_listing_prices: true })) ?? '', /not_allowed/, 'members cannot change it');
  assert.match(await asFails(null, set({ ios_listing_prices: true })) ?? '', /permission denied/, 'signed-out people cannot call it');
  assert.equal(await asFails(U.admin, set({ ios_listing_prices: true })), null);
  assert.deepEqual(await read(U.m1), { ios_listing_prices: true });
  assert.equal(await asFails(U.admin, set({ ios_listing_prices: false })), null);
  assert.equal(await asFails(U.admin, "select public.staff_setting_set('app.update', '{\"latest_version\":\"\",\"min_version\":\"\",\"notes\":\"\",\"ios_url\":\"\"}'::jsonb)"), null, 'app.update still works');
  assert.match(await asFails(U.admin, "select public.staff_setting_set('store.other', 'true'::jsonb)") ?? '', /unknown_setting/);
});

// --------------------------------------------------------------------------- 20270122090000
// Chat polish: deleted messages leave no trace, stickers, @all, personal QR friend codes.

test('20270122090000: deleted messages never show in the chat list, stickers are a message kind, @all is reserved', async () => {
  for (const uid of [U.m1, U.m2]) {
    const inbox = await as(uid, async () => (await rows('select public.chat_inbox() as j'))[0].j);
    for (const row of inbox) assert.ok(!row.last || row.last.deleted === false, 'the preview is the newest message that still exists');
  }
  const send = (await rows("select pg_get_functiondef('public.chat_send(uuid,text,text,jsonb,jsonb,uuid,boolean,uuid[],jsonb,integer,uuid)'::regprocedure) d"))[0].d;
  assert.match(send, /'share', 'sticker'\) then perform/);
  assert.match(send, /then 'Sticker'/);
  assert.match(send, /@\(all\|everyone\)/, 'an admin @all in an open room is an announcement');
  const general = (await rows("select id from public.chat_conversations where kind = 'general'"))[0].id;
  const sticker = await rows(
    "insert into public.chat_messages (conversation_id, sender_id, kind, media) values ($1, $2, 'sticker', $3::jsonb) returning id",
    [general, U.m1, JSON.stringify({ key: `chat/${general}/abcdefgh.webp`, size: 1200, mime: 'image/webp' })],
  );
  assert.equal(sticker.length, 1, 'sticker rows are accepted');
  await db.query('delete from public.chat_messages where id = $1', [sticker[0].id]);
  for (const handle of ['all', 'everyone', 'here', 'ALL']) {
    assert.equal((await rows('select public.handle_is_reserved($1) r', [handle]))[0].r, true, handle);
  }
  assert.equal((await rows("select public.handle_is_reserved('allison') r"))[0].r, false);
});

test('20270122090000: scanning a personal QR code makes two members friends; codes can be reset', async () => {
  const f1 = 'aaaaaaaa-0001-4aaa-8aaa-aaaaaaaaaaaa';
  const f2 = 'aaaaaaaa-0002-4aaa-8aaa-aaaaaaaaaaaa';
  for (const id of [f1, f2]) await db.query('insert into auth.users (id, email_confirmed_at) values ($1, now())', [id]);
  // (a profile is created with each new account)
  await db.query("insert into public.profiles (user_id, handle, display_name) values ($1, 'friend_one', 'Friend One'), ($2, 'friend_two', 'Friend Two') on conflict (user_id) do update set handle = excluded.handle, display_name = excluded.display_name, deleted_at = null", [f1, f2]);

  const code = (await as(f1, () => rows('select public.friend_code_mine() c')))[0].c;
  assert.match(code, /^[a-z0-9]{16}$/);
  assert.equal((await as(f1, () => rows('select public.friend_code_mine() c')))[0].c, code, 'the same code until reset');
  assert.match(await asFails(f1, `select public.friend_add_by_code('${code}')`) ?? '', /self/);
  assert.match(await asFails(f2, "select public.friend_add_by_code('notarealcode0000')") ?? '', /friend_code_invalid/);
  assert.match(await asFails(null, `select public.friend_add_by_code('${code}')`) ?? '', /permission denied/);
  assert.match(await asFails(f2, 'select * from public.member_friend_codes') ?? '', /permission denied/, 'codes are never listed');

  const added = (await as(f2, () => rows(`select public.friend_add_by_code('${code.toUpperCase()} ') j`)))[0].j;
  assert.equal(added.user_id, f1);
  assert.equal(added.display_name, 'Friend One');
  const follows = await rows('select follower_id, followee_id from public.member_follows where (follower_id = $1 and followee_id = $2) or (follower_id = $2 and followee_id = $1)', [f1, f2]);
  assert.equal(follows.length, 2, 'they follow each other');
  assert.equal(await asFails(f2, `select public.friend_add_by_code('${code}')`), null, 'scanning again is harmless');
  assert.deepEqual((await as(f2, () => rows('select public.friends_list() j')))[0].j.map((f) => f.user_id), [f1]);
  assert.deepEqual((await as(f1, () => rows('select public.friends_list() j')))[0].j.map((f) => f.user_id), [f2]);

  const fresh = (await as(f1, () => rows('select public.friend_code_mine(true) c')))[0].c;
  assert.notEqual(fresh, code);
  assert.match(await asFails(f2, `select public.friend_add_by_code('${code}')`) ?? '', /friend_code_invalid/, 'an old code stops working');

  await db.query('insert into public.member_blocks (blocker_id, blocked_id) values ($1, $2)', [f1, f2]);
  assert.match(await asFails(f2, `select public.friend_add_by_code('${fresh}')`) ?? '', /blocked/);
  assert.deepEqual((await as(f2, () => rows('select public.friends_list() j')))[0].j, [], 'blocked people drop out of friends');
});

test('20270126090000: Google members show their sign-in photo to others; nobody can borrow a photo URL', async () => {
  const g = 'bbbbbbbb-0001-4bbb-8bbb-bbbbbbbbbbbb';
  const other = 'bbbbbbbb-0002-4bbb-8bbb-bbbbbbbbbbbb';
  const photo = 'https://lh3.googleusercontent.com/a/ACg8ocJexamplePhotoKey123=s96-c';
  const sharp = 'https://lh3.googleusercontent.com/a/ACg8ocJexamplePhotoKey123=s256-c';
  await db.query('insert into auth.users (id, email_confirmed_at, raw_user_meta_data) values ($1, now(), $2)', [g, JSON.stringify({ avatar_url: photo })]);
  await db.query("insert into auth.users (id, email_confirmed_at, raw_user_meta_data) values ($1, now(), '{\"avatar_url\":\"https://evil.example/x.png\"}')", [other]);
  await db.query("insert into public.profiles (user_id, handle, display_name) values ($1, 'google_member', 'Google Member'), ($2, 'plain_member', 'Plain Member') on conflict (user_id) do nothing", [g, other]);
  const keyOf = async (id) => (await rows('select avatar_key from public.profiles where user_id = $1', [id]))[0].avatar_key;
  assert.equal(await keyOf(g), sharp, 'a new Google profile starts with the (sharper) Google photo');
  assert.equal(await keyOf(other), null, 'only Google profile-photo URLs are used');

  // Someone else's photo URL, or any other link, is refused like any unowned avatar.
  assert.match(await asFails(other, `update public.profiles set avatar_key = '${sharp}' where user_id = '${other}'`) ?? '', /avatar_not_owned/);
  assert.match(await asFails(other, `update public.profiles set avatar_key = 'https://evil.example/x.png' where user_id = '${other}'`) ?? '', /avatar_not_owned/);
  // Removing the photo keeps it removed.
  await as(g, () => db.query('update public.profiles set avatar_key = null where user_id = $1', [g]));
  assert.equal(await keyOf(g), null);
  assert.match(await asFails(null, `select public.member_sign_in_photo('${g}')`) ?? '', /permission denied/);
});

test('20270127090000: online, last seen and read receipts follow each member\'s privacy, both ways', async () => {
  const a = 'cccccccc-0001-4ccc-8ccc-cccccccccccc';
  const b = 'cccccccc-0002-4ccc-8ccc-cccccccccccc';
  const c = 'cccccccc-0003-4ccc-8ccc-cccccccccccc';
  await db.query('insert into auth.users (id, email_confirmed_at) values ($1, now()), ($2, now()), ($3, now())', [a, b, c]);
  await db.query("insert into public.profiles (user_id, handle, display_name) values ($1, 'privacy_a', 'Privacy A'), ($2, 'privacy_b', 'Privacy B'), ($3, 'privacy_c', 'Privacy C') on conflict (user_id) do nothing", [a, b, c]);
  const dm = await as(a, async () => (await rows(`select public.chat_open_dm('${b}') as id`))[0].id);
  await db.query("insert into public.member_presence (user_id, last_seen_at) values ($1, now()), ($2, now() - interval '1 hour') on conflict (user_id) do update set last_seen_at = excluded.last_seen_at", [b, a]);
  const peerSeen = async () => (await as(a, async () => (await rows('select public.chat_info($1) as j', [dm]))[0].j)).peer.last_seen_at;
  const dots = async (viewer, ids) => as(viewer, async () => (await rows(`select public.chat_presence_many(array[${ids.map((x) => `'${x}'`).join(',')}]::uuid[]) as j`))[0].j);

  assert.ok(await peerSeen(), 'online shows by default');
  assert.deepEqual((await dots(a, [b, c])).map((d) => d.user_id), [b], 'online dots only for people you have a private chat with');
  // B hides "online" but still shares last seen: no "online" while active.
  await as(b, () => db.query(`select public.member_privacy_set('{"online":"nobody"}'::jsonb)`));
  assert.equal(await peerSeen(), null);
  assert.deepEqual(await dots(a, [b]), []);
  await db.query("update public.member_presence set last_seen_at = now() - interval '10 minutes' where user_id = $1", [b]);
  assert.ok(await peerSeen(), 'last seen still shows once B is away');
  // Hiding your own last seen hides everyone else's from you.
  await as(a, () => db.query(`select public.member_privacy_set('{"last_seen":"nobody"}'::jsonb)`));
  assert.equal(await peerSeen(), null);
  await as(a, () => db.query(`select public.member_privacy_set('{"last_seen":"everyone"}'::jsonb)`));
  await as(b, () => db.query(`select public.member_privacy_set('{"online":"everyone"}'::jsonb)`));

  // Read receipts are mutual; your own read position always comes back to you.
  await as(b, () => db.query('select public.chat_mark_read($1, null)', [dm]));
  const readOf = async (viewer, who) => (await as(viewer, async () => (await rows('select public.chat_info($1) as j', [dm]))[0].j)).members.find((m) => m.user_id === who).last_read_at;
  assert.ok(await readOf(a, b));
  await as(a, () => db.query(`select public.member_privacy_set('{"read_receipts":false}'::jsonb)`));
  assert.equal(await readOf(a, b), null, 'receipts off: you stop seeing other people\'s');
  assert.ok(await readOf(b, b), 'your own read position is still yours');
  await as(a, () => db.query(`select public.member_privacy_set('{"read_receipts":true}'::jsonb)`));
  assert.ok(await readOf(a, b));
  assert.match(await asFails(null, `select public.chat_presence_many(array['${b}']::uuid[])`) ?? '', /permission denied/);
  assert.match(await asFails(a, `select public.chat_presence_visible('${b}', '${a}')`) ?? '', /permission denied/);
});

test('20270127091000: a member\'s default disappearing timer applies to chats they start', async () => {
  const a = 'cccccccc-0011-4ccc-8ccc-cccccccccccc';
  const b = 'cccccccc-0012-4ccc-8ccc-cccccccccccc';
  await db.query('insert into auth.users (id, email_confirmed_at) values ($1, now()), ($2, now())', [a, b]);
  await db.query("insert into public.profiles (user_id, handle, display_name) values ($1, 'timer_a', 'Timer A'), ($2, 'timer_b', 'Timer B') on conflict (user_id) do nothing", [a, b]);
  await db.query("insert into public.member_privacy (user_id, who_can_add) values ($1, 'everyone') on conflict (user_id) do update set who_can_add = 'everyone'", [b]);
  await as(a, () => db.query(`select public.member_privacy_set('{"disappearing_default":604800}'::jsonb)`));
  const dm = await as(a, async () => (await rows(`select public.chat_open_dm('${b}') as id`))[0].id);
  assert.equal((await rows('select disappearing_seconds from public.chat_conversations where id = $1', [dm]))[0].disappearing_seconds, 604800);
  const group = await as(a, async () => (await rows(`select public.chat_group_create('Timer group', null, null, 'private', false, array['${b}']::uuid[]) as j`))[0].j);
  assert.equal((await rows('select disappearing_seconds from public.chat_conversations where id = $1', [group.id]))[0].disappearing_seconds, 604800);
  await as(a, () => db.query(`select public.member_privacy_set('{"disappearing_default":0}'::jsonb)`));
  const saved = await as(a, async () => (await rows('select public.chat_saved_id() as id'))[0].id);
  assert.equal((await rows('select disappearing_seconds from public.chat_conversations where id = $1', [saved]))[0].disappearing_seconds, null, 'Saved Messages never disappear');
});

test('20270128090000: a resent message posts once, newcomers are welcomed, everyone sees the member list, a waiting message can be re-sent', async () => {
  const a = 'dddddddd-0001-4ddd-8ddd-dddddddddddd';
  const b = 'dddddddd-0002-4ddd-8ddd-dddddddddddd';
  const stranger = 'dddddddd-0003-4ddd-8ddd-dddddddddddd';
  await db.query('insert into auth.users (id, email_confirmed_at) values ($1, now()), ($2, now()), ($3, now())', [a, b, stranger]);
  await db.query("insert into public.profiles (user_id, handle, display_name) values ($1, 'wel_a', 'Welcome A'), ($2, 'wel_b', 'Welcome B'), ($3, 'wel_c', 'Welcome C') on conflict (user_id) do update set handle = excluded.handle, display_name = excluded.display_name, deleted_at = null", [a, b, stranger]);
  await db.query("insert into public.member_privacy (user_id, who_can_add) values ($1, 'everyone') on conflict (user_id) do update set who_can_add = 'everyone'", [b]);

  // 1. The same client id twice: one message.
  const saved = await as(a, async () => (await rows('select public.chat_saved_id() as id'))[0].id);
  const clientId = 'dddddddd-1111-4ddd-8ddd-dddddddddddd';
  const sendSaved = () => as(a, async () => (await rows(`select public.chat_send('${saved}', 'e2ee', null, null, null, null, false, null, '[]'::jsonb, 3, '${clientId}') as j`))[0].j);
  const first = await sendSaved();
  const again = await sendSaved();
  assert.equal(again.id, first.id, 'a retry returns the first copy');
  assert.equal(again.duplicate, true);
  assert.equal((await rows('select count(*)::int n from public.chat_messages where client_id = $1', [clientId]))[0].n, 1);
  const mine = await as(a, async () => (await rows(`select public.chat_message_get('${first.id}', 3) as j`))[0].j);
  assert.equal(mine.client_id, clientId, 'the sender sees its own client id (to swap the sending bubble)');

  // 2. Joining a group: a tagged welcome, and the admin hears about it.
  const group = await as(a, async () => (await rows("select public.chat_group_create('Welcome group', null, null, 'private', false, '{}'::uuid[]) as j"))[0].j);
  assert.equal((await rows("select count(*)::int n from public.chat_messages where conversation_id = $1 and payload ? 'welcome'", [group.id]))[0].n, 0, 'no welcome for the creator');
  await db.query("update public.chat_conversations set created_at = now() - interval '1 day' where id = $1", [group.id]);
  await as(a, () => db.query(`select public.chat_members_add('${group.id}', array['${b}']::uuid[])`));
  const welcome = await rows("select body, mentions, payload from public.chat_messages where conversation_id = $1 and payload->>'welcome' = $2", [group.id, b]);
  assert.equal(welcome.length, 1);
  assert.match(welcome[0].body, /Welcome to Welcome group, @wel_b/);
  assert.deepEqual(welcome[0].mentions, [b]);
  assert.equal((await rows("select count(*)::int n from public.notifications where user_id = $1 and kind = 'chat_mention'", [b]))[0].n, 1, 'the newcomer is tagged');
  assert.equal((await rows("select count(*)::int n from public.notifications where user_id = $1 and kind = 'chat_moderation' and resource_id = $2", [a, group.id]))[0].n, 1, 'the admin is told');

  // 3. Every member sees who is in the chat; outsiders don't.
  const list = await as(b, async () => (await rows(`select public.chat_members_list('${group.id}') as j`))[0].j);
  assert.deepEqual(list.map((m) => m.user_id).sort(), [a, b].sort());
  assert.equal(list[0].role, 'owner', 'owners and admins first');
  const found = await as(b, async () => (await rows(`select public.chat_members_list('${group.id}', 'wel_a') as j`))[0].j);
  assert.deepEqual(found.map((m) => m.user_id), [a]);
  assert.match(await asFails(stranger, `select public.chat_members_list('${group.id}')`) ?? '', /not_member/);
  const general = (await rows("select id from public.chat_conversations where kind = 'general'"))[0].id;
  assert.ok((await as(b, async () => (await rows(`select public.chat_members_list('${general}', null, 0) as j`))[0].j)).length >= 1, 'the General chat lists its members for everyone');

  // 4. Sent before B's phone was ready: B asks, A's phone re-encrypts it.
  const env = JSON.stringify([{ u: b, d: 1, t: 1, b: 'Y2lwaGVy' }]);
  const sent = await as(a, async () => (await rows(`select public.chat_send('${group.id}', 'e2ee', null, null, null, null, false, null, '${env}'::jsonb, 7) as j`))[0].j);
  await db.query("insert into public.e2ee_devices (user_id, device_id, registration_id, identity_key, signed_prekey_id, signed_prekey, signed_prekey_signature, approved_at) values ($1, 2, 42, repeat('k', 44), 1, repeat('s', 44), repeat('g', 88), now())", [b]);
  assert.match(await asFails(b, `select public.chat_envelope_request(array['${sent.id}']::uuid[], 9)`) ?? '', /device_pending/, 'only an approved phone can ask');
  assert.equal((await as(b, () => rows(`select public.chat_envelope_request(array['${sent.id}']::uuid[], 2) n`)))[0].n, 1);
  assert.deepEqual(await as(a, async () => (await rows('select public.chat_envelope_requests_pending(8) j'))[0].j), [], 'another phone of the sender can\'t answer');
  const pending = await as(a, async () => (await rows('select public.chat_envelope_requests_pending(7) j'))[0].j);
  assert.deepEqual(pending.map((p) => [p.message_id, p.user_id, p.device_id]), [[sent.id, b, 2]]);
  assert.match(await asFails(b, `select public.chat_envelope_fulfil('${sent.id}', '[]'::jsonb)`) ?? '', /not_allowed/);
  const fresh = JSON.stringify([{ u: b, d: 2, t: 3, b: 'bmV3' }, { u: stranger, d: 1, t: 1, b: 'bm9wZQ==' }]);
  assert.equal((await as(a, () => rows(`select public.chat_envelope_fulfil('${sent.id}', '${fresh}'::jsonb) n`)))[0].n, 1, 'only phones that asked get one');
  assert.equal((await rows('select count(*)::int n from public.chat_envelope_requests where message_id = $1', [sent.id]))[0].n, 0);
  assert.equal((await rows('select body from public.chat_envelopes where message_id = $1 and recipient_id = $2 and recipient_device = 2', [sent.id, b]))[0].body, 'bmV3');
  assert.match(await asFails(b, 'select * from public.chat_envelope_requests') ?? '', /permission denied/);
  const seenByB = await as(b, async () => (await rows(`select public.chat_message_get('${sent.id}', 2) as j`))[0].j);
  assert.equal(seenByB.client_id, null, 'nobody else sees a client id');
});

test('20270128091000: a newcomer gets one welcome, not a "joined" line as well', async () => {
  const owner = 'abcd1350-0001-4abc-8abc-abcdefabcdef';
  const joiner = 'abcd1350-0002-4abc-8abc-abcdefabcdef';
  const asker = 'eeeeeeee-0003-4eee-8eee-eeeeeeeeeeee';
  await db.query('insert into auth.users (id, email_confirmed_at) values ($1, now()), ($2, now()), ($3, now())', [owner, joiner, asker]);
  await db.query("insert into public.profiles (user_id, handle, display_name) values ($1, 'one_a', 'One A'), ($2, 'one_b', 'One B'), ($3, 'one_c', 'One C') on conflict (user_id) do update set handle = excluded.handle, display_name = excluded.display_name, deleted_at = null", [owner, joiner, asker]);
  const count = async (conversation, where) => (await rows(`select count(*)::int n from public.chat_messages where conversation_id = $1 and ${where}`, [conversation]))[0].n;

  const open = await as(owner, async () => (await rows("select public.chat_group_create('Open group', null, null, 'public', false, '{}'::uuid[]) as j"))[0].j);
  await db.query("update public.chat_conversations set created_at = now() - interval '1 day' where id = $1", [open.id]);
  assert.equal(await as(joiner, async () => (await rows(`select public.chat_join('${open.id}') as s`))[0].s), 'joined');
  assert.equal(await count(open.id, "payload->>'welcome' = '" + joiner + "'"), 1, 'welcomed once');
  assert.equal(await count(open.id, "body like '% joined'"), 0, 'no extra "joined" line');

  const gated = await as(owner, async () => (await rows("select public.chat_group_create('Gated group', null, null, 'public', true, '{}'::uuid[]) as j"))[0].j);
  await db.query("update public.chat_conversations set created_at = now() - interval '1 day' where id = $1", [gated.id]);
  assert.equal(await as(asker, async () => (await rows(`select public.chat_join('${gated.id}') as s`))[0].s), 'requested');
  await as(owner, () => db.query(`select public.chat_join_decide('${gated.id}', '${asker}', true)`));
  assert.equal(await count(gated.id, "payload->>'welcome' = '" + asker + "'"), 1, 'approved members are welcomed once');
  assert.equal(await count(gated.id, "body like '% joined'"), 0);
});

test('20270129091000: cloud history copies for new phones, clear chat, bulk delete, mark unread, remove friend', async () => {
  const a = 'f1350135-0001-4f13-8f13-f13501350135';
  const stranger = 'f1350135-0002-4f13-8f13-f13501350135';
  await db.query('insert into auth.users (id, email_confirmed_at) values ($1, now()), ($2, now())', [a, stranger]);
  await db.query("insert into public.profiles (user_id, handle, display_name) values ($1, 'hist_a', 'History A'), ($2, 'hist_b', 'History B') on conflict (user_id) do update set handle = excluded.handle, display_name = excluded.display_name, deleted_at = null", [a, stranger]);
  const saved = await as(a, async () => (await rows('select public.chat_saved_id() as id'))[0].id);
  const send = async () => (await as(a, async () => (await rows(`select public.chat_send('${saved}', 'e2ee', null, null, null, null, false, null, '[]'::jsonb, 3) as j`))[0].j)).id;
  const one = await send();
  const two = await send();

  // The history key: members only, the same key every time.
  const key = await as(a, async () => (await rows(`select public.chat_history_key('${saved}') as k`))[0].k);
  assert.equal(Buffer.from(key, 'base64').length, 32);
  assert.equal(await as(a, async () => (await rows(`select public.chat_history_key('${saved}') as k`))[0].k), key);
  assert.match(await asFails(stranger, `select public.chat_history_key('${saved}')`) ?? '', /not_member/);

  // Only the sender stores a copy; a new phone reads it back.
  assert.match(await asFails(stranger, `select public.chat_history_put('${one}', 'c2VhbGVkLWNvcHktb25l')`) ?? '', /not_found/);
  await as(a, () => db.query(`select public.chat_history_put('${one}', 'c2VhbGVkLWNvcHktb25l')`));
  await as(a, () => db.query(`select public.chat_history_put('${two}', 'c2VhbGVkLWNvcHktdHdv')`));
  const copies = await as(a, async () => rows(`select message_id::text id, sealed from public.chat_history_get('${saved}', array['${one}', '${two}']::uuid[]) order by sealed`));
  assert.deepEqual(copies.map((c) => c.id), [one, two]);
  assert.match(await asFails(stranger, `select * from public.chat_history_get('${saved}', array['${one}']::uuid[])`) ?? '', /not_member/);

  // Deleted for everyone: the copy goes with it. Bulk delete checks each message.
  assert.equal(await as(a, async () => (await rows(`select public.chat_messages_delete(array['${one}']::uuid[], true) as n`))[0].n), 1);
  assert.equal((await rows('select count(*)::int n from public.chat_history_copies where message_id = $1', [one]))[0].n, 0);

  // Clear chat hides everything so far, on every phone, and its copies are no longer handed out.
  assert.equal(await as(a, async () => (await rows(`select public.chat_clear('${saved}') as n`))[0].n), 1);
  assert.equal((await as(a, async () => rows(`select * from public.chat_history_get('${saved}', array['${two}']::uuid[])`))).length, 0);
  assert.match(await asFails(stranger, `select public.chat_clear('${saved}')`) ?? '', /not_member/);
  await as(a, () => db.query(`select public.chat_mark_unread('${saved}')`));

  // Remove friend: both follows go.
  await db.query('insert into public.member_follows (follower_id, followee_id) values ($1, $2), ($2, $1) on conflict do nothing', [a, stranger]);
  await as(a, () => db.query(`select public.friend_remove('${stranger}')`));
  assert.equal((await rows('select count(*)::int n from public.member_follows where (follower_id = $1 and followee_id = $2) or (follower_id = $2 and followee_id = $1)', [a, stranger]))[0].n, 0);
});

test('20270130090000: deleting a one-to-one chat hides it until a newer message', async () => {
  const a = 'f1360136-0001-4f13-8f13-f13601360136';
  await db.query('insert into auth.users (id, email_confirmed_at) values ($1, now())', [a]);
  await db.query("insert into public.profiles (user_id, handle, display_name) values ($1, 'del_a', 'Delete A') on conflict (user_id) do update set handle = excluded.handle, display_name = excluded.display_name, deleted_at = null", [a]);
  const saved = await as(a, async () => (await rows('select public.chat_saved_id() as id'))[0].id);
  const send = async () => (await as(a, async () => (await rows(`select public.chat_send('${saved}', 'e2ee', null, null, null, null, false, null, '[]'::jsonb, 3) as j`))[0].j)).id;
  const inbox = async () => as(a, async () => (await rows('select public.chat_inbox() as j'))[0].j);
  await send();
  assert.ok((await inbox()).some((row) => row.id === saved));

  await as(a, () => db.query(`select public.chat_leave('${saved}')`));
  const member = (await rows('select archived, hidden_at from public.chat_members where conversation_id = $1 and user_id = $2', [saved, a]))[0];
  assert.equal(member.archived, false, 'not moved to Archive');
  assert.ok(member.hidden_at, 'hidden from the list');
  assert.ok(!(await inbox()).some((row) => row.id === saved), 'gone from the chat list');
  assert.equal((await rows('select count(*)::int n from public.chat_hidden_messages where user_id = $1', [a]))[0].n >= 1, true, 'history cleared');

  await db.query("update public.chat_members set hidden_at = now() - interval '1 minute' where conversation_id = $1 and user_id = $2", [saved, a]);
  await send();
  assert.ok((await inbox()).some((row) => row.id === saved), 'back once a newer message arrives');
});

test('20270130091000: storefronts — open, products, monthly fee, admin confirm, directory, pause and reminders', async () => {
  const biz = await ownedBusiness(U.m1, 'Lagoon Fresh Fish', 'published');
  const draft = await ownedBusiness(U.m1, 'Draft Fish Stall', 'submitted');
  const slug = (await rows('select slug::text s from public.businesses where id = $1', [biz]))[0].s;

  // Only the owner of a live listing can open a store.
  assert.match(await asFails(U.m2, `select public.store_open('${biz}')`) ?? '', /not_owner/);
  assert.match(await asFails(U.m1, `select public.store_open('${draft}')`) ?? '', /business_not_live/);
  await as(U.m1, () => db.query(`select public.store_open('${biz}')`));
  await as(U.m1, () => db.query(`select public.store_update('${biz}', 'Fresh catch every morning', array['Fish', 'Fish', 'Seafood'])`));

  const product = await as(U.m1, async () => (await rows(`select public.store_product_save('${biz}', null, '{"name":"Croaker (1 kg)","price_kobo":450000,"stock":12,"category":"Fish"}'::jsonb) as j`))[0].j);
  assert.equal(product.price_kobo, 450000);
  assert.equal(product.available, true);
  assert.match(await asFails(U.m1, `select public.store_product_save('${biz}', null, '{"name":"","price_kobo":1}'::jsonb)`) ?? '', /invalid_name/);
  assert.match(await asFails(U.m1, `select public.store_product_save('${biz}', null, '{"name":"Bad","price_kobo":-5}'::jsonb)`) ?? '', /invalid_price/);
  assert.match(await asFails(U.m1, `select public.store_product_save('${biz}', null, '{"name":"Bad","price_kobo":5,"photo_key":"https://evil.example/x.jpg"}'::jsonb)`) ?? '', /invalid_photo/);

  // Not live until paid: hidden from the directory, visible to its owner.
  assert.equal((await as(U.m2, async () => (await rows("select public.stores_list(null, 'recent', 50) as j"))[0].j)).length, 0);
  assert.equal(await as(U.m2, async () => (await rows(`select public.store_page('${slug}') as j`))[0].j), null);
  assert.equal((await as(U.m1, async () => (await rows(`select public.store_page('${slug}') as j`))[0].j)).mine, true);

  // Monthly fee: manual payment is the only method on by default; an admin confirms it.
  const defaults = (await rows('select public.store_config() j'))[0].j;
  assert.deepEqual([defaults.manual, defaults.whatsapp, defaults.email], [true, false, false]);
  assert.match(await asFails(U.m1, `select public.store_order_create('${biz}', 1, 'whatsapp')`) ?? '', /method_off/);
  assert.match(await asFails(U.m1, `select public.store_order_create('${biz}', 1, 'flutterwave')`) ?? '', /method_off/);
  const order = await as(U.m1, async () => (await rows(`select public.store_order_create('${biz}', 2, 'manual') as j`))[0].j);
  assert.match(order.reference, /^ST-[A-Z0-9]{6}$/);
  assert.equal(order.amount_kobo, 1000000, 'two months at the default fee');
  await as(U.m1, () => db.query(`select public.store_order_paid_note('${order.id}', 'GTB 12345')`));
  assert.match(await asFails(U.m1, 'select public.staff_store_overview()') ?? '', /forbidden/);
  const overview = await as(U.admin, async () => (await rows('select public.staff_store_overview() as j'))[0].j);
  assert.ok(overview.pending.some((o) => o.id === order.id && o.payer_reference === 'GTB 12345'));
  const settled = await as(U.admin, async () => (await rows(`select public.staff_store_order_decide('${order.id}', true) as j`))[0].j);
  assert.equal(settled.status, 'live');
  assert.equal((await rows("select count(*)::int n from public.notifications where user_id = $1 and title = 'Your store is live'", [U.m1]))[0].n, 1);

  const list = await as(U.m2, async () => (await rows("select public.stores_list('croaker', 'recent', 50) as j"))[0].j);
  assert.equal(list.length, 1, 'found by a product name');
  assert.equal(list[0].from_kobo, 450000);
  const page = await as(U.m2, async () => (await rows(`select public.store_page('${slug}') as j`))[0].j);
  assert.equal(page.live, true);
  assert.equal(page.products.length, 1);

  // Staff can hide a product; the owner can delete one.
  await as(U.admin, () => db.query(`select public.staff_store_product_hide('${product.id}', true)`));
  assert.equal((await as(U.m2, async () => (await rows(`select public.store_page('${slug}') as j`))[0].j)).products.length, 0);
  await as(U.admin, () => db.query(`select public.staff_store_product_hide('${product.id}', false)`));
  await as(U.m1, () => db.query(`select public.store_product_delete('${product.id}')`));
  assert.equal((await as(U.m2, async () => (await rows(`select public.store_page('${slug}') as j`))[0].j)).products.length, 0);

  // WhatsApp and email checkout: admins switch them on; there is no online card payment.
  assert.match(await asFails(U.admin, "select public.staff_store_config_set(300000, false, false, false, '', '')") ?? '', /no_payment_method/);
  assert.match(await asFails(U.admin, "select public.staff_store_config_set(300000, true, false, true, 'not-an-email', '')") ?? '', /invalid_email/);
  await as(U.admin, () => db.query("select public.staff_store_config_set(300000, true, false, true, 'Stores@EpeLawa.com', 'Pay within 24 hours')"));
  const byEmail = await as(U.m1, async () => (await rows(`select public.store_order_create('${biz}', 1, 'email') as j`))[0].j);
  assert.equal(byEmail.amount_kobo, 300000, 'the new fee applies to new orders');
  assert.equal(byEmail.admin_email, 'stores@epelawa.com');
  assert.equal((await as(U.m2, async () => (await rows(`select public.store_page('${slug}') as j`))[0].j)).business_id, biz);
  await as(U.admin, () => db.query(`select public.staff_store_order_decide('${byEmail.id}', true)`));
  assert.equal((await rows('select status from public.store_orders where id = $1', [byEmail.id]))[0].status, 'paid');
  assert.equal((await rows("select count(*)::int n from pg_proc where proname in ('store_order_mark_paid', 'store_order_for_payment')"))[0].n, 0, 'no card-payment hooks');

  // Daily job: a reminder 3 days before, then paused when the month runs out.
  await db.query("update public.stores set paid_until = now() + interval '2 days', reminded_for = null where business_id = $1", [biz]);
  assert.equal((await rows('select public.store_maintenance() j'))[0].j.reminded, 1);
  assert.equal((await rows('select public.store_maintenance() j'))[0].j.reminded, 0, 'reminded once');
  await db.query("update public.stores set paid_until = now() - interval '1 minute' where business_id = $1", [biz]);
  assert.equal((await rows('select public.store_maintenance() j'))[0].j.paused, 1);
  assert.equal((await rows('select status from public.stores where business_id = $1', [biz]))[0].status, 'paused');
  assert.equal((await as(U.m2, async () => (await rows("select public.stores_list(null, 'recent', 50) as j"))[0].j)).length, 0);

  // Suspended stores can't pay their way back without staff.
  await as(U.admin, () => db.query(`select public.staff_store_set('${biz}', 'suspend', 'Fake products')`));
  assert.match(await asFails(U.m1, `select public.store_order_create('${biz}', 1, 'bank')`) ?? '', /store_suspended/);
  await as(U.admin, () => db.query(`select public.staff_store_set('${biz}', 'resume', null)`));
  assert.match((await rows("select pg_get_functiondef('public.admin_danger_wipe_content(text)'::regprocedure) d"))[0].d, /public\.store_orders/);

  // T149: delete a store completely — the owner from Your store, or a stores admin with a reason.
  await as(U.m1, () => db.query(`select public.store_product_save('${biz}', null, '{"name":"Tilapia","price_kobo":250000}'::jsonb)`));
  await as(U.m1, () => db.query(`select public.store_order_create('${biz}', 1, 'manual')`));
  assert.match(await asFails(U.m2, `select public.store_delete('${biz}')`) ?? '', /not_owner/);
  await as(U.admin, () => db.query(`select public.staff_store_set('${biz}', 'suspend', 'Fake products')`));
  assert.match(await asFails(U.m1, `select public.store_delete('${biz}')`) ?? '', /store_suspended/, 'an owner cannot undo a suspension by deleting');
  await as(U.admin, () => db.query(`select public.staff_store_set('${biz}', 'resume', null)`));
  const removed = await as(U.m1, async () => (await rows(`select public.store_delete('${biz}') as j`))[0].j);
  assert.equal(removed.products_deleted, 2, 'every product goes, including soft-deleted ones');
  assert.equal(removed.orders_deleted, 1, 'the unpaid fee order goes');
  assert.equal((await rows('select count(*)::int n from public.stores where business_id = $1', [biz]))[0].n, 0);
  assert.equal((await rows('select count(*)::int n from public.products where business_id = $1', [biz]))[0].n, 0);
  assert.equal((await rows("select count(*)::int n from public.store_orders where business_id = $1 and status = 'paid'", [biz]))[0].n, 2, 'paid fee orders stay as the record');
  assert.equal((await rows("select count(*)::int n from public.audit_events where action = 'store.delete' and resource_id = $1 and actor_kind = 'member'", [biz]))[0].n, 1);
  assert.equal(await as(U.m2, async () => (await rows(`select public.store_page('${slug}') as j`))[0].j), null);
  assert.match(await asFails(U.m1, `select public.store_delete('${biz}')`) ?? '', /no_store/);
  // The business can open a fresh store; staff can delete it too, with a reason.
  await as(U.m1, () => db.query(`select public.store_open('${biz}')`));
  assert.match(await asFails(U.m1, `select public.staff_store_delete('${biz}', 'x')`) ?? '', /forbidden/);
  assert.match(await asFails(U.admin, `select public.staff_store_delete('${biz}', '  ')`) ?? '', /reason_required/);
  await as(U.admin, () => db.query(`select public.staff_store_delete('${biz}', 'Duplicate store')`));
  assert.equal((await rows('select count(*)::int n from public.stores where business_id = $1', [biz]))[0].n, 0);
  assert.equal((await rows("select metadata->>'reason' r from public.audit_events where action = 'store.delete' and actor_kind = 'staff' and resource_id = $1", [biz]))[0].r, 'Duplicate store');
  assert.match(await asFails(U.m1, `select public.store_purge('${biz}')`) ?? '', /permission denied/);

  // 20270203090000: store changes from any client (the app calls these RPCs directly) mark the
  // public pages for a refresh; the website is called after commit (pg_net is absent here, so the
  // marks simply stay). Updates that change nothing mark nothing.
  const marked = async () => (await rows('select area, count(*)::int n from public.public_refresh_marks group by area order by area')).map((r) => `${r.area}:${r.n}`);
  const resetRefresh = () => db.exec('delete from public.public_refresh_marks; update public.public_refresh_areas set last_sent_at = null;');
  assert.equal((await rows("select count(*)::int n from pg_trigger where tgname in ('stores_public_refresh', 'products_public_refresh', 'businesses_public_refresh', 'business_photos_public_refresh') and not tgisinternal"))[0].n, 4);
  await resetRefresh();
  await db.query("update public.stores set about = 'x' where false");
  await db.query('select public.store_maintenance()');
  assert.deepEqual(await marked(), [], 'no rows changed, no refresh');
  await as(U.m1, () => db.query(`select public.store_open('${biz}')`));
  assert.deepEqual(await marked(), ['stores:1'], 'opening a store from the app marks the store pages, once per transaction');
  await resetRefresh();
  await as(U.m1, () => db.query(`select public.store_product_save('${biz}', null, '{"name":"Catfish","price_kobo":150000}'::jsonb)`));
  assert.deepEqual(await marked(), ['stores:1'], 'a product saved from the app marks the store pages');
  await resetRefresh();
  await db.query("update public.businesses set updated_at = now() where id = $1", [biz]);
  assert.deepEqual(await marked(), ['business:1'], 'listing changes mark the directory pages');
  await db.exec(`begin; update public.businesses set updated_at = now() where id = '${biz}'; update public.businesses set updated_at = now() where id = '${biz}'; rollback;`);
  assert.deepEqual(await marked(), ['business:1'], 'a rolled-back change leaves no mark');
  // Nobody but the server can read the marks, spend a code or send a refresh.
  for (const table of ['public_refresh_areas', 'public_refresh_marks', 'public_refresh_nonces']) {
    assert.match(await asFails(U.m1, `select * from public.${table}`) ?? '', /permission denied/, table);
  }
  assert.match(await asFails(U.m1, "insert into public.public_refresh_marks (area) values ('stores')") ?? '', /permission denied/);
  assert.match(await asFails(U.admin, 'select public.public_refresh_send()') ?? '', /permission denied/);
  assert.match(await asFails(U.admin, 'select public.public_refresh_tick()') ?? '', /permission denied/);
  assert.match(await asFails(U.admin, "select public.public_refresh_consume('" + 'c'.repeat(64) + "')") ?? '', /permission denied|service_role_required/);
  await assert.rejects(db.query("insert into public.public_refresh_nonces (nonce, areas) values ('short', '{stores}')"));
  await assert.rejects(db.query("insert into public.public_refresh_nonces (nonce, areas) values ('" + 'd'.repeat(64) + "', '{news}')"));
  await as(U.admin, () => db.query(`select public.staff_store_delete('${biz}', 'Test clean-up')`));

  // The send path, with a stand-in for pg_net that records the calls instead of making them.
  await db.exec(`create schema net;
    create table net.calls (url text, body jsonb);
    create function net.http_post(url text, body jsonb, headers jsonb, timeout_milliseconds int) returns bigint
      language sql as $$ insert into net.calls values (url, body); select 1::bigint $$;
    create function auth.role() returns text language sql stable
      as $$ select coalesce(nullif(current_setting('request.jwt.claim.role', true), ''), 'none') $$;`);
  try {
    await resetRefresh();
    await db.query('delete from public.public_refresh_nonces');
    const calls = async () => rows('select url, body from net.calls');
    // A store opened and two products added in one transaction: one call, nothing left waiting.
    await as(U.m1, () => db.exec(`begin;
      select public.store_open('${biz}');
      select public.store_product_save('${biz}', null, '{"name":"Fish A","price_kobo":100000}'::jsonb);
      select public.store_product_save('${biz}', null, '{"name":"Fish B","price_kobo":100000}'::jsonb);
      commit;`));
    let sent = await calls();
    assert.equal(sent.length, 1, 'one call for the whole change');
    assert.deepEqual(await marked(), []);
    assert.match(sent[0].url, /^https:\/\/[a-z0-9.-]+\/api\/public\/refresh$/);
    const nonce = sent[0].body.nonce;
    assert.match(nonce, /^[a-f0-9]{64}$/);
    // Further changes within 20 seconds wait; the minute job respects the same limit.
    for (const name of ['C', 'D']) {
      await as(U.m1, () => db.query(`select public.store_product_save('${biz}', null, '{"name":"Fish ${name}","price_kobo":100000}'::jsonb)`));
    }
    assert.equal((await calls()).length, 1, 'changes within 20 seconds wait');
    assert.deepEqual(await marked(), ['stores:2']);
    await db.query('select public.public_refresh_tick()');
    assert.equal((await calls()).length, 1, 'the minute job keeps the 20-second limit');
    await db.query("update public.public_refresh_areas set last_sent_at = now() - interval '21 seconds'");
    await db.query('select public.public_refresh_tick()');
    sent = await calls();
    assert.equal(sent.length, 2, 'the minute job sends what was waiting');
    assert.deepEqual(await marked(), []);
    await db.query("update public.public_refresh_areas set last_sent_at = null");
    await db.query('select public.public_refresh_tick()');
    assert.equal((await calls()).length, 2, 'nothing waiting, nothing sent');
    // The website spends each code once; unknown codes and codes over 10 minutes old fail.
    await db.query("select set_config('request.jwt.claim.role', 'service_role', false)");
    assert.deepEqual((await rows('select public.public_refresh_consume($1) a', [nonce]))[0].a, ['stores']);
    assert.equal((await rows('select public.public_refresh_consume($1) a', [nonce]))[0].a, null, 'single use');
    assert.equal((await rows('select public.public_refresh_consume($1) a', ['e'.repeat(64)]))[0].a, null);
    const second = sent[1].body.nonce;
    await db.query("update public.public_refresh_nonces set created_at = now() - interval '11 minutes' where nonce = $1", [second]);
    assert.equal((await rows('select public.public_refresh_consume($1) a', [second]))[0].a, null, 'expired');
    await db.query("select set_config('request.jwt.claim.role', '', false)");
    assert.match(await fails("select public.public_refresh_consume('" + 'f'.repeat(64) + "')") ?? '', /service_role_required/);
  } finally {
    await db.query("select set_config('request.jwt.claim.role', '', false)");
    await db.exec('drop schema net cascade; drop function auth.role();');
  }
  await as(U.admin, () => db.query(`select public.staff_store_delete('${biz}', 'Test clean-up')`));
});

test('20270129090000: news clean-up deletes last month\'s news and queues only unused pictures', async () => {
  const fns = (await rows("select string_agg(proname, ',' order by proname) s from pg_proc where proname in ('news_retention_run', 'news_retention_dispatch', 'staff_news_retention_status', 'media_delete_queue_take')"))[0].s;
  assert.equal(fns, 'media_delete_queue_take,news_retention_dispatch,news_retention_run,staff_news_retention_status');
  assert.equal((await rows("select value->>'enabled' v from public.app_settings where key = 'news.retention'"))[0].v, 'true');
  const start = (await rows('select public.news_month_start() s'))[0].s;
  assert.equal(new Date(start).getUTCHours(), 23, 'a month starts at midnight in Lagos (23:00 UTC)');
  assert.match(await asFails(U.m1, 'select public.staff_news_retention_status()') ?? '', /forbidden/);
  assert.match(await asFails(U.m1, 'select public.staff_news_retention_run_now()') ?? '', /forbidden/);
  const run = await as(U.admin, async () => (await rows('select public.staff_news_retention_run_now() as j'))[0].j);
  assert.equal(typeof run.articles, 'number');
  const status = await as(U.admin, async () => (await rows('select public.staff_news_retention_status() as j'))[0].j);
  assert.equal(status.enabled, true);
  assert.equal(status.older, 0, 'nothing older than this month is left');
  await as(U.admin, () => db.query('select public.staff_news_retention_set(false)'));
  assert.equal((await rows("select value->>'enabled' v from public.app_settings where key = 'news.retention'"))[0].v, 'false');
  assert.match((await rows("select pg_get_functiondef('public.admin_danger_delete_all_news(text)'::regprocedure) d"))[0].d, /media_delete_queue/, 'Delete all news queues pictures too');
});

// --------------------------------------------------------------------------- 20270131090000 + 20270131091000
test('20270131090000: the gazetteer is seeded from the knowledge bank, staff-only to read and change, and imports keep staff edits', async () => {
  const seeded = (await rows("select count(*)::int n, count(*) filter (where published)::int p, count(*) filter (where latitude is not null)::int located from public.gazetteer_places"))[0];
  assert.deepEqual(seeded, { n: 142, p: 142, located: 1 }, '142 MAPPED_SECONDARY settlements, only Odo Noforija has a point');
  assert.equal((await rows("select traditional_district d from public.gazetteer_places where slug = 'epe-odo-mola'"))[0].d, 'Epe District', 'Odomola is in Epe District (owner)');
  assert.deepEqual((await rows("select aliases from public.gazetteer_places where slug = 'epe-odo-mola'"))[0].aliases, ['Odomola']);
  // Role-based access: members and staff without the capability see and change nothing.
  assert.equal((await as(U.m1, () => rows('select count(*)::int n from public.gazetteer_places')))[0].n, 0);
  assert.equal((await as(U.editor, () => rows('select count(*)::int n from public.gazetteer_places')))[0].n, 0);
  assert.match(await asFails(U.editor, `select public.gazetteer_place_save(null, '{"name":"Test Clinic"}'::jsonb)`) ?? '', /map_places_permission_required/);
  assert.match(await asFails(U.m1, 'select public.gazetteer_stats()') ?? '', /map_places_permission_required/);
  assert.match(await asFails(U.admin, "select public.gazetteer_ai_location('epe-imokun', 6.6, 3.9, 'x')") ?? '', /permission denied/);
  assert.match(await asFails(U.admin, 'select * from public.gazetteer_nearby(6.6, 3.98)') ?? '', /permission denied/);
  const caps = (await rows("select string_agg(rc.capability, ',' order by rc.capability) c from public.staff_role_capabilities rc join public.staff_roles r on r.id = rc.role_id where lower(r.name) = 'community manager' and rc.capability like 'map.%'"))[0].c;
  if (caps !== null) assert.equal(caps, 'map.places.manage,map.review', 'Community manager reviews places but does not import');

  // Staff create a facility with a typed point: a staff-confirmed location.
  const clinic = await as(U.admin, async () => (await rows(`select public.gazetteer_place_save(null, '{"name":"Epe General Hospital","kind":"facility","category":"health","latitude":6.5861,"longitude":3.9812,"verification_status":"VERIFIED_OFFICIAL","published":true,"aliases":["General Hospital Epe","Epe General Hospital"]}'::jsonb) id`))[0].id);
  const saved = (await rows('select slug, location_source, location_confirmed, aliases, verified_by from public.gazetteer_places where id = $1', [clinic]))[0];
  assert.equal(saved.slug, 'epe-general-hospital');
  assert.equal(saved.location_source, 'staff');
  assert.equal(saved.location_confirmed, true);
  assert.deepEqual(saved.aliases, ['General Hospital Epe'], 'the name itself is not kept as an alias');
  assert.equal(saved.verified_by, U.admin);
  assert.match(await asFails(U.admin, `select public.gazetteer_place_save(null, '{"name":"Lekki Mall","latitude":6.43,"longitude":3.47}'::jsonb)`) ?? '', /gazetteer_epe_bounds/, 'points outside Epe Division are refused');

  // Import: duplicates fill gaps only, outside points are skipped, new places wait for review.
  const imported = await as(U.admin, async () => (await rows(`select public.gazetteer_import(
    '{"source_kind":"geojson","provider":"GRID3 Nigeria","dataset_title":"Health facilities","source_url":"https://grid3.org/","licence":"CC BY 4.0","kind":"facility","category":"health"}'::jsonb,
    '[{"name":"Epe General Hospital","latitude":6.59,"longitude":3.99,"external_id":"grid3:1"},
      {"name":"Imokun","kind":"settlement","category":null,"latitude":6.64,"longitude":3.99,"aliases":["Imokun Town"]},
      {"name":"Ikeja Clinic","latitude":6.6,"longitude":3.35},
      {"name":"Poka Health Centre","latitude":6.65,"longitude":3.97,"phone":"0803 000 0000","external_id":"grid3:2"}]'::jsonb, false) j`))[0].j);
  assert.deepEqual({ ...imported, batch_id: undefined }, { batch_id: undefined, added: 1, updated: 2, skipped: 0, outside: 1, published: false });
  const hospital = (await rows('select latitude::float8 lat, location_source, external_id from public.gazetteer_places where id = $1', [clinic]))[0];
  assert.deepEqual(hospital, { lat: 6.5861, location_source: 'staff', external_id: 'grid3:1' }, 'an import never moves a staff point');
  const imokun = (await rows("select latitude::float8 lat, location_source, location_confirmed, aliases from public.gazetteer_places where slug = 'epe-imokun'"))[0];
  assert.deepEqual(imokun, { lat: 6.64, location_source: 'import', location_confirmed: false, aliases: ['Imokun Town'] });
  const poka = (await rows("select published, verification_status, batch_id is not null b, phone from public.gazetteer_places where external_id = 'grid3:2'"))[0];
  assert.deepEqual(poka, { published: false, verification_status: 'MAPPED_SECONDARY', b: true, phone: '0803 000 0000' });
  const again = await as(U.admin, async () => (await rows(`select public.gazetteer_import('{"source_kind":"geojson","provider":"GRID3 Nigeria","dataset_title":"Health facilities","kind":"facility","category":"health"}'::jsonb,
    '[{"name":"Poka Health Centre","latitude":6.65,"longitude":3.97,"external_id":"grid3:2"}]'::jsonb) j`))[0].j);
  assert.equal(again.skipped, 1, 're-importing the same record changes nothing');

  // The Map AI (service role) saves a point it found, once, unconfirmed; nearest search sees published points only.
  await db.exec('set role service_role');
  try {
    assert.equal((await rows("select public.gazetteer_ai_location('epe-agbowa', 6.68, 3.72, 'OpenStreetMap: Agbowa') ok"))[0].ok, true);
    assert.equal((await rows("select public.gazetteer_ai_location('epe-agbowa', 6.70, 3.73, 'again') ok"))[0].ok, false, 'an existing point is never replaced');
    assert.equal((await rows("select public.gazetteer_ai_location('epe-araga', 6.2, 3.1, 'outside') ok"))[0].ok, false);
    const near = await rows("select name, round(distance_km::numeric, 1)::float8 km from public.gazetteer_nearby(6.5833, 3.9833, 'health', null, 10, 5)");
    assert.deepEqual(near, [{ name: 'Epe General Hospital', km: 0.4 }], 'the unpublished import is not offered');
  } finally {
    await db.exec('reset role');
  }
  const agbowa = (await rows("select location_source, location_confirmed from public.gazetteer_places where slug = 'epe-agbowa'"))[0];
  assert.deepEqual(agbowa, { location_source: 'openstreetmap', location_confirmed: false });

  // Review: confirm the found point, publish the import, merge a duplicate into the kept place.
  const id = async (slug) => (await rows('select id from public.gazetteer_places where slug = $1', [slug]))[0].id;
  await as(U.admin, async () => {
    await db.query("select public.gazetteer_place_review($1, 'confirm_location')", [await id('epe-agbowa')]);
    await db.query("select public.gazetteer_place_review(id, 'publish') from public.gazetteer_places where external_id = 'grid3:2'");
  });
  assert.equal((await rows("select location_confirmed c from public.gazetteer_places where slug = 'epe-agbowa'"))[0].c, true);
  const dup = await as(U.admin, async () => (await rows(`select public.gazetteer_place_save(null, '{"name":"General Hospital, Epe","kind":"facility","category":"health","published":true}'::jsonb) id`))[0].id);
  await as(U.admin, () => db.query("select public.gazetteer_place_review($1, 'merge', $2)", [dup, clinic]));
  const kept = (await rows('select aliases from public.gazetteer_places where id = $1', [clinic]))[0].aliases;
  assert.ok(kept.includes('General Hospital, Epe'), 'the duplicate name becomes an alias');
  const gone = (await rows('select published, merged_into, verification_status from public.gazetteer_places where id = $1', [dup]))[0];
  assert.deepEqual(gone, { published: false, merged_into: clinic, verification_status: 'RETIRED' });
  assert.match(await asFails(U.admin, `select public.gazetteer_place_review('${dup}', 'publish')`) ?? '', /place_merged/);
  const stats = await as(U.admin, async () => (await rows('select public.gazetteer_stats() j'))[0].j);
  assert.equal(stats.by_status.MAPPED_SECONDARY >= 142, true);
  assert.equal(stats.spatial, false, 'PGlite has no PostGIS: the haversine path is used here');
  assert.ok((await rows("select count(*)::int n from public.audit_events where action like 'map.place%'"))[0].n >= 4, 'every change is audited');
  // "Find missing locations": a miss is noted once, so the next run tries other places; a place with a point is untouched.
  const ilara = await id('epe-ilara');
  assert.match(await asFails(U.editor, `select public.gazetteer_place_locate_miss('${ilara}')`) ?? '', /map_places_permission_required/);
  assert.equal((await as(U.admin, async () => (await rows('select public.gazetteer_place_locate_miss($1) ok', [ilara]))[0].ok)), true);
  assert.equal((await as(U.admin, async () => (await rows('select public.gazetteer_place_locate_miss($1) ok', [ilara]))[0].ok)), false);
  assert.equal((await rows('select location_note from public.gazetteer_places where id = $1', [ilara]))[0].location_note, 'Not found on OpenStreetMap search');
  assert.equal((await as(U.admin, async () => (await rows('select public.gazetteer_place_locate_miss($1) ok', [clinic]))[0].ok)), false);
  await as(U.admin, () => db.query("select public.gazetteer_place_locate($1, 6.61, 3.95, 'staff search')", [ilara]));
  assert.equal((await rows('select location_source from public.gazetteer_places where id = $1', [ilara]))[0].location_source, 'openstreetmap');
});

test('20270201090000: the Owner role is complete authority for every holder, and admins can move a business to another account', async () => {
  // A second account (not one of the founding emails) given the Owner role.
  const ownerRole = await as(U.admin, async () => (await rows("select public.staff_role_save(null, 'Owner', 'Full access', array['admin.access']) id"))[0].id);
  await as(U.admin, () => db.query('select public.staff_role_assign($1, $2, true)', [U.journalist2, ownerRole]));
  const asOwner = (sql) => as(U.journalist2, async () => (await rows(sql))[0]);
  assert.equal((await asOwner('select public.staff_roles_authorized() ok')).ok, true, 'an Owner manages roles and staff');
  assert.equal((await asOwner("select public.has_capability('staff.roles.manage') ok")).ok, true, 'nothing is held back from an Owner');
  assert.equal((await asOwner("select public.has_capability('backup.restore') ok")).ok, true);
  assert.equal((await asOwner("select public.has_capability('a.capability.added.later') ok")).ok, true, 'future capabilities included');
  assert.equal((await asOwner('select public.staff_is_super_admin() ok')).ok, true);
  assert.equal((await rows(`select set_config('request.jwt.claim.sub', '${U.journalist2}', false), public.staff_enquiry_authorized() ok`))[0].ok, true, 'the enquiry desk opens for every Owner');
  const mine = (await asOwner('select public.staff_my_capabilities() caps')).caps;
  assert.ok(mine.includes('staff.roles.manage') && mine.includes('admin.access'));
  assert.equal(mine.length, new Set(mine).size, 'no duplicates');
  // Several Owners at once: the second Owner can make a third.
  await as(U.journalist2, () => db.query('select public.staff_role_assign($1, $2, true)', [U.publisher, ownerRole]));
  assert.equal((await as(U.publisher, async () => (await rows('select public.staff_roles_authorized() ok'))[0])).ok, true);
  await as(U.journalist2, () => db.query("select public.staff_user_set_grants($1, array['article.create', 'admin.access'])", [U.editor]));
  // The Owner role cannot be renamed away, deleted or duplicated; the founding accounts stay untouchable.
  assert.match(await asFails(U.journalist2, `select public.staff_role_save('${ownerRole}', 'Former owner', '', array['admin.access'])`) ?? '', /owner_role_protected/);
  assert.match(await asFails(U.journalist2, `select public.staff_role_delete('${ownerRole}')`) ?? '', /owner_role_protected/);
  assert.match(await asFails(U.journalist2, "select public.staff_role_save(null, 'owner', '', array['admin.access'])") ?? '', /owner_role_exists/);
  assert.match(await asFails(U.journalist2, `select public.staff_member_demote('${U.admin}')`) ?? '', /primary_admin_immutable/);
  // Losing the role (or the account going inactive) ends owner access.
  await as(U.journalist2, () => db.query('select public.staff_role_assign($1, $2, false)', [U.publisher, ownerRole]));
  assert.equal((await as(U.publisher, async () => (await rows("select public.has_capability('staff.roles.manage') ok"))[0])).ok, false);
  await db.query('update public.staff_profiles set is_active = false where user_id = $1', [U.journalist2]);
  assert.equal((await asOwner('select public.staff_roles_authorized() ok')).ok, false);
  await db.query('update public.staff_profiles set is_active = true where user_id = $1', [U.journalist2]);
  assert.equal(await asFails(U.m1, `select public.is_owner_account('${U.m1}')`) !== null, true, 'the helper is internal');

  // Google step-up sessions are recorded as such.
  await db.query("insert into public.staff_step_up_sessions (user_id, auth_session_id, token_hash, method, expires_at) values ($1, 's-google', repeat('a', 64), 'google', now() + interval '1 hour')", [U.journalist2]);

  // Business ownership: visible to reviewers, transferable to any member account.
  await db.query("update auth.users set email = 'member.two@example.invalid' where id = $1", [U.m2]);
  const biz = await ownedBusiness(U.m1, 'Ijebu Road Tailors', 'published');
  assert.match(await asFails(U.m1, `select public.staff_business_transfer('${biz}', '@member_two', 'Owner asked for it')`) ?? '', /business_transfer_forbidden/);
  assert.match(await asFails(U.publisher, `select public.staff_business_transfer('${biz}', '@member_two', 'no')`) ?? '', /reason_required/);
  assert.match(await asFails(U.publisher, `select public.staff_business_transfer('${biz}', 'nobody@example.invalid', 'Owner asked for it')`) ?? '', /account_not_found/);
  await as(U.publisher, () => db.query(`select public.staff_business_transfer('${biz}', 'Member.Two@example.invalid', 'Sold to a new owner')`));
  assert.equal((await rows('select owner_user_id::text o from public.businesses where id = $1', [biz]))[0].o, U.m2);
  assert.match(await asFails(U.publisher, `select public.staff_business_transfer('${biz}', '@member_two', 'Sold to a new owner')`) ?? '', /already_owner/);
  const owner = await as(U.publisher, async () => (await rows(`select * from public.staff_business_owners(array['${biz}']::uuid[])`))[0]);
  assert.equal(owner.owner_handle, 'member_two');
  assert.equal(owner.owner_is_staff, false);
  assert.match(await asFails(U.m1, `select * from public.staff_business_owners(array['${biz}']::uuid[])`) ?? '', /business_review_required/);
  assert.equal((await rows("select count(*)::int n from public.audit_events where resource_id = $1 and action = 'business.owner_transfer'", [biz]))[0].n, 1);
  assert.equal((await rows("select count(*)::int n from public.notifications where resource_id = $1 and kind = 'business_status' and user_id in ($2, $3)", [biz, U.m1, U.m2]))[0].n, 2);
  // Staff-held listings move to members too (account id works as well).
  await db.query('insert into public.profiles (user_id, handle, display_name) values ($1, $2, $3) on conflict (user_id) do nothing', [U.publisher, 'publisher_desk', 'Publisher']);
  await as(U.journalist2, () => db.query(`select public.staff_business_transfer('${biz}', '${U.publisher}', 'Moved to the desk account')`));
  await as(U.journalist2, () => db.query(`select public.staff_business_transfer('${biz}', 'member_one', 'Back to the member who runs it')`));
  assert.equal((await rows('select owner_user_id::text o from public.businesses where id = $1', [biz]))[0].o, U.m1);
});

test('20270204090000: a used sign-up challenge sets the password the member chose, and nothing else can', async () => {
  const hash = '$2a$10$' + 'a'.repeat(53);
  const other = '$2a$10$' + 'b'.repeat(53);
  const tokenHash = (n) => n.repeat(64);
  await db.query("update auth.users set encrypted_password = 'random-from-admin-create' where id = $1", [U.m2]);
  await db.query(`insert into public.auth_email_tokens (user_id, email, purpose, code_hash, expires_at, consumed_at, attempt_password_hash)
    values ($1, 'member.two@example.invalid', 'signup', $2, now() + interval '10 minutes', now(), $3)`, [U.m2, tokenHash('c'), hash]);
  await db.exec('set role service_role');
  try {
    // Only the hash bound to this account's just-used challenge is accepted.
    assert.equal((await rows('select public.auth_signup_password_apply($1, $2) ok', [U.m2, other]))[0].ok, false);
    assert.equal((await rows('select public.auth_signup_password_apply($1, $2) ok', [U.m1, hash]))[0].ok, false, 'another account cannot take it');
    assert.equal((await rows('select public.auth_signup_password_apply($1, $2) ok', [U.m2, 'not-a-hash']))[0].ok, false);
    assert.equal((await rows('select public.auth_signup_password_apply($1, $2) ok', [U.m2, hash]))[0].ok, true);
  } finally {
    await db.exec('reset role');
  }
  assert.equal((await rows('select encrypted_password p from auth.users where id = $1', [U.m2]))[0].p, hash);
  // Members and visitors cannot call it at all.
  assert.match(await asFails(U.m2, `select public.auth_signup_password_apply('${U.m2}', '${hash}')`) ?? '', /permission denied/);
});

// --------------------------------------------------------------------------- 20270205091000
// Chat list read state: your own newest message and whether anyone has read it.

test('20270205091000: the chat list carries last_mine, mine_delivered and mine_read', async () => {
  const dm = await as(U.m1, async () => (await rows(`select public.chat_open_dm('${U.m2}') as id`))[0].id);
  const env = (b) => JSON.stringify([{ u: U.m2, d: 1, t: 3, b }]);
  await as(U.m1, () => db.query(`select public.chat_send('${dm}', 'e2ee', null, null, null, null, false, null, '${env('SXN0aGlzIHBob25lIG9uPw==')}'::jsonb, 1)`));
  const mineBefore = (await as(U.m1, async () => (await rows('select public.chat_inbox() as j'))[0].j)).find((c) => c.id === dm);
  assert.ok(mineBefore.last_mine, 'your own newest message is on the row');
  assert.equal(mineBefore.last_mine.kind, 'e2ee');
  assert.equal(mineBefore.mine_read, false, 'nobody has read it yet');
  assert.equal(mineBefore.mine_delivered, false, 'not delivered yet either');
  await as(U.m2, () => db.query(`select public.chat_mark_read('${dm}')`));
  const mineAfter = (await as(U.m1, async () => (await rows('select public.chat_inbox() as j'))[0].j)).find((c) => c.id === dm);
  assert.equal(mineAfter.mine_delivered, true, 'the peer phone has it');
  assert.equal(mineAfter.mine_read, true, 'the peer read it (receipts on by default)');
  // A member with receipts off never reports "read" to the sender.
  await as(U.m2, () => db.query("select public.member_privacy_set('{\"read_receipts\":false}'::jsonb)"));
  await as(U.m1, () => db.query(`select public.chat_send('${dm}', 'e2ee', null, null, null, null, false, null, '${env('T25lIG1vcmU=')}'::jsonb, 1)`));
  await as(U.m2, () => db.query(`select public.chat_mark_read('${dm}')`));
  const mineHidden = (await as(U.m1, async () => (await rows('select public.chat_inbox() as j'))[0].j)).find((c) => c.id === dm);
  assert.equal(mineHidden.mine_delivered, true, 'delivery still shows');
  assert.equal(mineHidden.mine_read, false, 'the peer chose to hide read receipts');
  await as(U.m2, () => db.query("select public.member_privacy_set('{\"read_receipts\":true}'::jsonb)"));
  // Saved chats never show ticks, and the fields stay readable by the member only.
  await as(U.m1, () => db.query('select public.chat_saved_id()'));
  const saved = (await as(U.m1, async () => (await rows('select public.chat_inbox() as j'))[0].j)).find((c) => c.kind === 'saved');
  assert.equal(saved.mine_read, false);
  assert.equal(saved.mine_delivered, false);
  assert.match(await asFails(null, 'select public.chat_inbox()') ?? '', /permission denied/);
});

// --------------------------------------------------------------------------- 20270205092000
// The "original story" link: staff set it on the current version; the view exposes it.

test('20270205092000: article_source_set gates, audits and the published view exposes source_url', async () => {
  const categoryId = (await rows("select id from public.categories where slug = 'epe-division'"))[0].id;
  const authorId = (await rows("select id from public.authors where slug = 'test-byline'"))[0].id;
  const articleId = await as(U.editor, async () => {
    const result = await rows(`select public.article_create('A story with an original report', 's', '{"type":"doc"}'::jsonb, $1, $2, null, null) as id`, [authorId, categoryId]);
    return result[0].id;
  });
  assert.ok(articleId, 'article_create returned no id');
  const revision = async () =>
    (await rows('select revision from public.articles where id = $1', [articleId]))[0].revision;
  const rPublish = await revision();
  await as(U.publisher, () => db.query('select public.article_publish($1, $2)', [articleId, rPublish]));

  // A member has no access; the URL must be HTTPS; empty clears.
  assert.match(await asFails(U.m1, `select public.article_source_set('${articleId}', 'https://punchng.com/x')`) ?? '', /capability_required/);
  assert.match(await asFails(U.editor, `select public.article_source_set('${articleId}', 'http://insecure.example/story')`) ?? '', /invalid_source_url/);
  assert.equal(await asFails(U.editor, `select public.article_source_set('${articleId}', 'https://punchng.com/epe-market-day')`), null);
  const slug = (await rows('select slug from public.articles where id = $1', [articleId]))[0].slug;
  const viewRow = await as(null, () => rows('select source_url from public.published_articles where slug = $1', [slug]));
  assert.equal(viewRow[0].source_url, "https://punchng.com/epe-market-day", "the public view exposes the published version link");
  assert.equal(await asFails(U.editor, `select public.article_source_set('${articleId}', '')`), null, 'an empty link clears it');
  assert.equal((await as(null, () => rows('select source_url from public.published_articles where slug = $1', [slug])))[0].source_url, null);
  const audit = await rows("select 1 from public.audit_events where action = 'article.source_set' and resource_id = $1", [articleId]);
  assert.equal(audit.length, 2, 'set and clear are both audited; nothing about the URL is logged');
});

// --------------------------------------------------------------------------- 20270205093000
// Radio push reliability: wider windows, longer ping timeout, cron re-registered.

test('20270205093000: push_radio_tick keeps the fallback, widens the slot window and the ping budget', async () => {
  const def = (await rows("select pg_get_functiondef('public.push_radio_tick()'::regprocedure) d"))[0].d;
  assert.match(def, /s\.starts_at > v_minute - interval '5 minutes'/, 'a slow cron minute no longer loses the push');
  assert.match(def, /timeout_milliseconds := 8000/);
  assert.match(def, /v_dow = 4 and v_minute >= time '13:30' and v_minute < time '13:34'/, 'the Thursday flyer fallback stays');
  assert.match(def, /on conflict \(dedupe_key\) do nothing/, 'repeats stay harmless');
  // Deterministic run: nothing published, fallback off, nothing pending — no delivery ping.
  await db.query('begin');
  await db.query("update public.radio_schedule set publication_status = 'draft' where publication_status = 'published'");
  await db.query("update public.push_schedule_settings set radio_fallback_enabled = false where id = 1");
  try {
    assert.equal((await rows('select public.push_radio_tick() r'))[0].r, 0);
    assert.equal((await rows('select count(*)::int n from public.push_scheduled_sends'))[0].n, 0);
  } finally {
    await db.query('commit');
  }
  const pgCron = (await rows("select 1 from pg_extension where extname = 'pg_cron'")).length;
  if (!pgCron) {
    // The harness has no pg_cron; the guard must have skipped scheduling without error.
    assert.equal((await rows("select 1 from pg_extension where extname = 'pg_cron'")).length, 0);
  } else {
    const job = (await rows("select schedule from cron.job where jobname = 'epe-radio-push-tick'"));
    assert.equal(job.length, 1, 'the tick job is registered');
    assert.equal(job[0].schedule, '* * * * *');
  }
});

// Durable diagnostic clearing: real PostgreSQL functions, no mocked state model.
test('diagnostics preserve occurrence time, deduplicate delivery retries and respect clear boundaries', async () => {
  await db.query('truncate public.operation_incidents, public.app_error_reports, public.app_error_deliveries, public.app_error_clear_boundaries');
  const event = 'ab000000-0000-4000-8000-000000000001';
  const deliver = async (message, at, eventId = null) => db.query(
    "select public.app_error_record_v2('android','v2','app',$1,null,'/news',$2::timestamptz,$3::uuid)",
    [message, at, eventId],
  );
  const before = (await rows("select clock_timestamp() - interval '1 second' as t"))[0].t;
  await deliver('durable fixture', before, event);
  await deliver('durable fixture', before, event);
  assert.equal((await rows("select occurrences from public.app_error_reports"))[0].occurrences, 1);
  const id = (await rows('select id from public.app_error_reports'))[0].id;
  assert.match(await asFails(U.m1, `select public.app_error_clear(${id})`) ?? '', /forbidden/);
  await as(U.admin, () => db.query('select public.app_error_clear($1)', [id]));
  // A new delivery ID for an older occurrence is still old, not a new incident.
  await deliver('durable fixture', before, 'ab000000-0000-4000-8000-000000000002');
  assert.equal((await rows('select count(*)::int n from public.app_error_reports'))[0].n, 0);
  // Exact equality must also stay cleared, including on coarse PGlite clocks.
  await db.query(`select public.app_error_record_v2('android','v2','app','durable fixture',null,'/news',
    (select max(cleared_at) from public.app_error_clear_boundaries), null)`);
  assert.equal((await rows('select count(*)::int n from public.app_error_reports'))[0].n, 0, 'an occurrence at the boundary cannot resurrect a clear');
  // Model a strictly later test instant without sleeping or weakening the RPC.
  await db.query("update public.app_error_clear_boundaries set cleared_at=cleared_at-interval '1 microsecond'");
  await deliver('durable fixture', null, 'ab000000-0000-4000-8000-000000000003');
  assert.equal((await rows('select count(*)::int n from public.app_error_reports'))[0].n, 1, 'new occurrence after clearing remains reportable');
  // Clear-all covers reports that were queued and had never reached the server.
  await as(U.admin, () => db.query('select public.app_error_clear(null)'));
  await deliver('never previously uploaded fixture', before, 'ab000000-0000-4000-8000-000000000004');
  assert.equal((await rows('select count(*)::int n from public.app_error_reports'))[0].n, 0);
  // Even a previously successful delivery cannot return if its response was lost.
  await deliver('durable fixture', before, event);
  assert.equal((await rows('select count(*)::int n from public.app_error_reports'))[0].n, 0);
  await deliver('expired fixture', '2000-01-01T00:00:00Z');
  await deliver('infinite fixture', 'infinity');
  assert.equal((await rows('select count(*)::int n from public.app_error_reports'))[0].n, 0);
  // Ensure this new occurrence is strictly after the clear on coarse clocks.
  await db.query("update public.app_error_clear_boundaries set cleared_at=cleared_at-interval '1 microsecond'");
  await deliver('future fixture', '2100-01-01T00:00:00Z');
  assert.equal((await rows('select last_seen <= clock_timestamp() valid from public.app_error_reports'))[0].valid, true);
  assert.match(await asFails(U.admin, "select * from public.app_error_clear_boundaries") ?? '', /permission denied/);
  assert.match(await asFails(U.m1, "select public.app_error_record_v2('web','v','app','x',null,null,null,null)") ?? '', /permission denied/);
  assert.match(await asFails(U.admin, "delete from public.app_error_deliveries") ?? '', /permission denied/);
  await db.query("update public.app_error_deliveries set received_at=clock_timestamp()-interval '62 days'");
  await db.query("update public.app_error_clear_boundaries set cleared_at=clock_timestamp()-interval '62 days'");
  await db.query('select public.app_error_purge()');
  assert.equal((await rows('select count(*)::int n from public.app_error_deliveries'))[0].n, 0);
  assert.equal((await rows('select count(*)::int n from public.app_error_clear_boundaries'))[0].n, 0);
  await db.query('truncate public.app_error_reports');
});

test('storage job opening is service-only and the database refuses overlapping workers', async () => {
  await db.query('delete from public.storage_jobs');
  assert.match(await asFails(U.admin, "select public.storage_job_open('cleanup','public',null)") ?? '', /permission denied/);
  const first = (await rows("select public.storage_job_open('cleanup','public',null) id"))[0].id;
  assert.ok(first);
  assert.equal((await rows("select public.storage_job_open('compress','private',null) id"))[0].id, null);
  await assert.rejects(db.query("insert into public.storage_jobs(kind,scope) values('compress','public')"), /duplicate key/);
  await db.query("update public.storage_jobs set status='success' where id=$1", [first]);
  const second = (await rows("select public.storage_job_open('compress','private',null) id"))[0].id;
  assert.ok(second);
  assert.notEqual(first, second);
  await db.query("update public.storage_jobs set started_at=clock_timestamp()-interval '11 minutes' where id=$1", [second]);
  const third = (await rows("select public.storage_job_open('cleanup','public+private:check',null) id"))[0].id;
  assert.ok(third);
  assert.equal((await rows('select status from public.storage_jobs where id=$1', [second]))[0].status, 'failed');
  await assert.rejects(db.query("select public.storage_job_open('purge','all',null)"), /invalid_storage_job/);
  await db.query('delete from public.storage_jobs');
});


test('urgent recovery and image-expiry audits use the retained ledger and truthful completion outcomes', async () => {
  await as(U.admin, () => db.query('select public.operations_recovery_audit()'));
  await as(U.admin, () => db.query('select public.operations_recovery_result(false)'));
  const failure = (await rows("select outcome,metadata from public.audit_events where action='operations.cache_refresh' order by id desc limit 1"))[0];
  assert.equal(failure.outcome,'error');assert.equal(failure.metadata.invalidated,false);assert.equal(failure.metadata.phase,'completed');
  assert.match(await asFails(U.m1,'select public.operations_recovery_result(true)') ?? '',/forbidden/);
  await db.query("select public.image_expiry_audit('partial','{\"dryRun\":true,\"failed\":1}'::jsonb)");
  const cleanup = (await rows("select outcome,metadata from public.audit_events where action='storage.image_expiry' order by id desc limit 1"))[0];
  assert.equal(cleanup.outcome,'error');assert.equal(cleanup.metadata.dry_run,true);assert.equal(cleanup.metadata.failed,1);
});

test('member self-delete removes ordinary accounts and anonymizes purchase records', async () => {
  const ordinary = '88888888-8888-4888-8888-888888888888';
  const purchase = '99999999-9999-4999-8999-999999999999';
  await db.query("insert into auth.users (id, email) values ($1, 'ordinary@example.invalid'), ($2, 'purchase@example.invalid')", [ordinary, purchase]);
  await db.query("insert into public.profiles (user_id, handle, display_name) values ($1, 'selfordinary', 'Ordinary Member'), ($2, 'selfpurchase', 'Purchase Member')", [ordinary, purchase]);
  await db.query("insert into auth.sessions (id, user_id) values ('88888888-8888-4888-8888-888888888889', $1), ('99999999-9999-4999-8999-999999999999', $2)", [ordinary, purchase]);
  await db.query("insert into auth.identities (id, user_id, provider, provider_id, identity_data) values ('ordinary-google', $1, 'google', 'ordinary@example.invalid', '{}'), ('purchase-google', $2, 'google', 'purchase@example.invalid', '{}')", [ordinary, purchase]);
  await db.query("insert into public.auth_email_tokens (user_id, email, purpose, code_hash, expires_at) values ($1, 'purchase@example.invalid', 'reset', repeat('a', 64), now() + interval '10 minutes')", [purchase]);
  const order = (await rows("insert into public.orders (buyer_id, subtotal_kobo, total_kobo, contact_name, contact_phone, delivery_method, delivery_address, notes) values ($1, 1000, 1000, 'Purchase Member', '08000000000', 'delivery', '1 Private Road', 'private note') returning id", [purchase]))[0].id;
  await db.query("insert into public.payments (order_id, provider_reference, amount_kobo, currency, status, access_code, raw_event_id) values ($1, 'self-delete-payment', 1000, 'NGN', 'pending', 'private-access', 'private-event')", [order]);
  await db.query("insert into public.delivery_requests (order_id, address, contact_phone, notes) values ($1, '1 Private Road', '08000000000', 'private note')", [order]);

  assert.match(await asFails(U.editor, "select public.member_delete_self('DELETE')") ?? '', /member_delete_forbidden/);
  assert.match(await asFails(ordinary, "select public.member_delete_self('wrong')") ?? '', /confirmation_mismatch/);
  await as(ordinary, () => db.query("select public.member_delete_self('DELETE')"));
  assert.equal((await rows('select count(*)::int n from auth.users where id = $1', [ordinary]))[0].n, 0);
  assert.equal((await rows('select count(*)::int n from public.profiles where user_id = $1', [ordinary]))[0].n, 0);
  assert.equal((await rows('select count(*)::int n from auth.sessions where user_id = $1', [ordinary]))[0].n, 0);
  assert.equal((await rows('select count(*)::int n from auth.identities where user_id = $1', [ordinary]))[0].n, 0);
  assert.equal((await rows("select count(*)::int n from public.audit_events where action = 'member.delete_self' and resource_id = $1", [ordinary]))[0].n, 1);

  await as(purchase, () => db.query("select public.member_delete_self('DELETE')"));
  const auth = (await rows('select email, deleted_at from auth.users where id = $1', [purchase]))[0];
  assert.match(auth.email, /^deleted-[a-f0-9]+@deleted\.invalid$/);
  assert.ok(auth.deleted_at);
  assert.equal((await rows('select count(*)::int n from auth.identities where user_id = $1', [purchase]))[0].n, 0);
  assert.ok((await rows('select revoked_at from public.auth_email_tokens where user_id = $1 and purpose = \'reset\'', [purchase]))[0].revoked_at);
  const profile = (await rows('select handle, display_name, deleted_at from public.profiles where user_id = $1', [purchase]))[0];
  assert.match(profile.handle, /^deleted-[a-f0-9]{12}$/);
  assert.equal(profile.display_name, 'Deleted member');
  assert.ok(profile.deleted_at);
  const savedOrder = (await rows('select contact_name, contact_phone, delivery_address, notes from public.orders where id = $1', [order]))[0];
  assert.equal(savedOrder.contact_name, 'Deleted member');
  assert.equal(savedOrder.contact_phone, '+0000000000');
  assert.equal(savedOrder.delivery_address, 'Deleted member');
  assert.equal(savedOrder.notes, null);
  assert.equal((await rows('select count(*)::int n from public.delivery_requests where order_id = $1', [order]))[0].n, 0);
  const payment = (await rows('select access_code, raw_event_id from public.payments where order_id = $1', [order]))[0];
  assert.equal(payment.access_code, null);
  assert.equal(payment.raw_event_id, null);
  assert.equal((await rows("select metadata->>'anonymized' as anonymized from public.audit_events where action = 'member.delete_self' and resource_id = $1", [purchase]))[0].anonymized, 'true');
});

test('danger zone: analytics and paid-order reset is owner-only and preserves accounts and content', async () => {
  assert.match(await asFails(U.editor, "select public.admin_danger_reset_metrics('RESET ANALYTICS AND PAID ORDERS')") ?? '', /forbidden/);
  assert.match(await asFails(U.admin, "select public.admin_danger_reset_metrics('wrong')") ?? '', /confirmation_mismatch/);
  await db.query("insert into public.site_visits (visitor_key) values ('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa')");
  const business = await ownedBusiness(U.m1, 'Metric Reset Shop', 'published');
  await db.query("insert into public.store_orders (reference,business_id,months,amount_kobo,method,status) values ('ST-RST001',$1,1,100000,'manual','paid')", [business]);
  const profilesBefore = (await rows('select count(*)::int n from public.profiles'))[0].n;
  assert.equal(await asFails(U.admin, "select public.admin_danger_reset_metrics('RESET ANALYTICS AND PAID ORDERS')"), null);
  assert.equal((await rows('select count(*)::int n from public.site_visits'))[0].n, 0);
  assert.equal((await rows('select count(*)::int n from public.store_orders where business_id = $1', [business]))[0].n, 0);
  assert.equal((await rows('select count(*)::int n from public.businesses where id = $1', [business]))[0].n, 1);
  assert.equal((await rows('select count(*)::int n from public.profiles'))[0].n, profilesBefore);
  assert.equal((await rows("select count(*)::int n from public.audit_events where action = 'danger.reset_metrics'"))[0].n, 1);
});

test('managed content enforces public/staff visibility, revision conflicts and per-member state', async () => {
  const payload = {
    kind: 'announcement', slug: 'managed-schema-public', title: 'Managed schema public',
    subtitle: '', body: [{ type: 'paragraph', text: 'Public update' }], media: {}, action: {},
    status: 'published', visibility: 'public', publish_at: new Date().toISOString(), expires_at: null,
    platform: ['web', 'android'], audience: ['everyone'], version: null, min_version: null,
    featured: true, revision: 1,
  };
  const id = (await as(U.admin, async () => (await rows('select public.managed_content_write(null, $1) id', [JSON.stringify(payload)]))[0].id));
  assert.ok(id);
  assert.equal((await as(null, () => rows('select id from public.managed_content where id = $1', [id]))).length, 1);
  assert.equal((await as(U.m1, () => rows('select id from public.managed_content where id = $1', [id]))).length, 1);
  const staffPayload = { ...payload, slug: 'managed-schema-staff', title: 'Staff only', status: 'draft', visibility: 'staff', audience: ['staff'], featured: false };
  const staffId = (await as(U.admin, async () => (await rows('select public.managed_content_write(null, $1) id', [JSON.stringify(staffPayload)]))[0].id));
  assert.equal((await as(U.m1, () => rows('select id from public.managed_content where id = $1', [staffId]))).length, 0);
  assert.equal((await as(U.admin, () => rows('select id from public.managed_content where id = $1', [staffId]))).length, 1);
  await as(U.admin, () => db.query('select public.managed_content_write($1, $2)', [id, JSON.stringify({ ...payload, title: 'Managed schema revised', revision: 1 })]));
  await assert.rejects(
    as(U.admin, () => db.query('select public.managed_content_write($1, $2)', [id, JSON.stringify({ ...payload, title: 'Stale edit', revision: 1 })])),
    /revision_conflict/,
  );
  await as(U.m1, () => db.query('select public.managed_content_mark_state($1, $2)', [id, 'dismissed']));
  const own = (await as(U.m1, () => rows('select public.managed_content_state_get($1) state', [id])))[0].state;
  assert.equal(own.state, 'dismissed');
  const other = (await as(U.m2, () => rows('select public.managed_content_state_get($1) state', [id])))[0].state;
  assert.deepEqual(other, {});
  assert.match(await asFails(null, `select public.managed_content_state_get('${id}')`) ?? '', /permission denied|not_authenticated/);
});

test('managed media registration, reference protection and expiry rules are enforced', async () => {
  const videoKey = 'media/managed-content/schema-video.mp4';
  const animationKey = 'media/managed-content/schema-animation.gif';
  assert.match(await asFails(U.m1, `select public.managed_media_register('video', '${videoKey}', 'video/mp4', 1000, '', 'Video', '')`) ?? '', /permission denied|not_allowed/);
  const videoId = (await as(U.admin, async () => (await rows("select public.managed_media_register('video', $1, 'video/mp4', 1000, '', 'Video', '') id", [videoKey]))[0].id));
  assert.ok(videoId);
  assert.match(await asFails(U.admin, `select public.managed_media_register('animation', '${animationKey}', 'image/gif', 1000, '', 'Animation', '')`) ?? '', /alt_required/);
  const animationId = (await as(U.admin, async () => (await rows("select public.managed_media_register('animation', $1, 'image/gif', 1000, 'Animated announcement', 'Animation', '') id", [animationKey]))[0].id));
  assert.ok(animationId);
  const payload = {
    kind: 'announcement', slug: 'managed-schema-media', title: 'Managed media', subtitle: '', body: [],
    media: { video_key: videoKey, animation_key: animationKey }, action: {}, status: 'published', visibility: 'public',
    publish_at: new Date().toISOString(), expires_at: null, platform: ['web'], audience: ['everyone'], featured: false,
  };
  const contentId = (await as(U.admin, async () => (await rows('select public.managed_content_write(null, $1) id', [JSON.stringify(payload)]))[0].id));
  const mediaExpiry = (await rows('select media_expires_at from public.managed_content where id = $1', [contentId]))[0].media_expires_at;
  assert.ok(mediaExpiry, 'a referenced video carries its registered expiry into the content row');
  await db.query('update public.media_assets set unused_since = now() - interval \'3 days\' where object_key = $1', [animationKey]);
  await db.exec('set role service_role');
  try { await db.query('select public.managed_media_expire_due()'); } finally { await db.exec('reset role'); }
  assert.equal((await rows('select expired_at from public.media_assets where id = $1', [animationId]))[0].expired_at, null, 'a referenced animation is protected from unused-file expiry');
  await db.query('update public.media_assets set expires_at = now() - interval \'1 second\' where id = $1', [videoId]);
  await db.exec('set role service_role');
  try { await db.query('select public.managed_media_expire_due()'); } finally { await db.exec('reset role'); }
  const expiredVideo = (await rows('select expired_at, is_public from public.media_assets where id = $1', [videoId]))[0];
  assert.ok(expiredVideo.expired_at);
  assert.equal(expiredVideo.is_public, false);
});

test('managed media cleanup claims are reference-checked and finish exactly once', async () => {
  const freeKey = 'media/managed-content/cleanup-free.gif';
  const usedKey = 'media/managed-content/cleanup-used.gif';
  const freeId = (await as(U.admin, async () => (await rows("select public.managed_media_register('animation', $1, 'image/gif', 1000, 'Free animation', 'Free', '') id", [freeKey]))[0].id));
  const usedId = (await as(U.admin, async () => (await rows("select public.managed_media_register('animation', $1, 'image/gif', 1000, 'Used animation', 'Used', '') id", [usedKey]))[0].id));
  await db.query("update public.media_assets set unused_since = now() - interval '3 days' where id in ($1, $2)", [freeId, usedId]);
  const payload = {
    kind: 'announcement', slug: 'managed-schema-cleanup-used', title: 'Referenced animation', subtitle: '', body: [],
    media: { animation_key: usedKey }, action: {}, status: 'published', visibility: 'public', publish_at: new Date().toISOString(),
    expires_at: null, platform: ['web'], audience: ['everyone'], featured: false,
  };
  await as(U.admin, () => db.query('select public.managed_content_write(null, $1)', [JSON.stringify(payload)]));
  const claim = '20000000-0000-4000-8000-000000000001';
  await db.exec('set role service_role');
  try {
    const due = await rows('select asset_id, object_key from public.managed_media_cleanup_due(100)');
    assert.ok(due.some((row) => row.object_key === freeKey));
    assert.ok(!due.some((row) => row.object_key === usedKey), 'a referenced animation is not a cleanup candidate');
    assert.equal((await rows('select public.managed_media_claim_cleanup($1, $2) ok', [usedId, claim]))[0].ok, false);
    assert.equal((await rows('select public.managed_media_claim_cleanup($1, $2) ok', [freeId, claim]))[0].ok, true);
    assert.equal((await rows('select public.managed_media_finish_cleanup($1, $2, false) ok', [freeId, claim]))[0].ok, true);
    assert.equal((await rows('select public.managed_media_claim_cleanup($1, $2) ok', [freeId, claim]))[0].ok, true);
    assert.equal((await rows('select public.managed_media_finish_cleanup($1, $2, true) ok', [freeId, claim]))[0].ok, true);
    assert.equal((await rows('select public.managed_media_claim_cleanup($1, $2) ok', [freeId, claim]))[0].ok, false);
  } finally {
    await db.exec('reset role');
  }
  assert.ok((await rows('select object_deleted_at from public.media_assets where id = $1', [freeId]))[0].object_deleted_at);
});
