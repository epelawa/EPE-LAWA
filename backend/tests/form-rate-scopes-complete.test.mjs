// Every rate-limit scope the apps use must be accepted by the database function, with the
// limits the apps actually pass. An unknown scope or an over-cap limit is silently refused,
// which breaks the feature in production (job applications, crash reports, search, views).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';

const apps = fileURLToPath(new URL('../../frontend/apps/', import.meta.url));
function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    if (name === 'node_modules' || name.startsWith('.')) return [];
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : /\.(ts|tsx)$/.test(name) ? [path] : [];
  });
}

const sources = walk(apps).map((file) => readFileSync(file, 'utf8'));
const formServer = readFileSync(join(apps, 'main/lib/form-server.ts'), 'utf8');
const defaultLimit = Number(formServer.match(/const DEFAULT_PER_NETWORK_LIMIT = (\d+);/)[1]);
const sharedBlock = formServer.match(/NON_MAIL_SHARED_HOURLY_LIMIT[^=]*= \{([\s\S]*?)\n\};/)[1];
const shared = Object.fromEntries([...sharedBlock.matchAll(/([a-z_]+): (\d+)/g)].map(([, scope, n]) => [scope, Number(n)]));

/** Every (scope, per-network limit) the apps pass, resolving named constants in the same file. */
function calls() {
  const found = [];
  for (const source of sources) {
    for (const [, scope, arg] of source.matchAll(/formRateAllowance\("([a-z_]+)"(?:,\s*([A-Za-z_0-9]+))?\)/g)) {
      let limit = defaultLimit;
      if (arg && /^\d+$/.test(arg)) limit = Number(arg);
      else if (arg) {
        const constant = source.match(new RegExp(`const ${arg}\\s*=\\s*(\\d[\\d_]*)`));
        assert.ok(constant, `${scope}: cannot resolve ${arg}`);
        limit = Number(constant[1].replaceAll('_', ''));
      }
      found.push({ scope, limit });
    }
  }
  return found;
}

const db = new PGlite();
await db.exec('create role anon nologin; create role authenticated nologin; create role service_role nologin;');
await db.exec(await readFile(new URL('../supabase/migrations/20261119012000_form_rate_limits.sql', import.meta.url), 'utf8'));
// The live database has only the four-argument function (20261124130000 dropped the others).
await db.exec('drop function if exists public.form_rate_limit(text, text)');
await db.exec(await readFile(new URL('../supabase/migrations/20261227090000_form_rate_scopes_complete.sql', import.meta.url), 'utf8'));

test('every scope the apps use is accepted with the limits they pass', async () => {
  const used = calls();
  assert.ok(used.length >= 30, 'found the rate-limited actions');
  let n = 0;
  for (const { scope, limit } of used) {
    const key = (++n).toString(16).padStart(64, '0');
    const allowed = (await db.query('select public.form_rate_limit($1,$2,$3,$4) ok', [scope, key, limit, shared[scope] ?? 100])).rows[0].ok;
    assert.equal(allowed, true, `${scope} (limit ${limit}, shared ${shared[scope] ?? 100}) is refused by the database`);
  }
  for (const scope of ['job_application', 'app_error', 'mobile_avatar_upload', 'site_search', 'article_view', 'article_viewer', 'member_comment', 'notification_update']) {
    assert.ok(used.some((call) => call.scope === scope), `${scope} is still used`);
  }
});

test('unknown scopes and bad fingerprints are still refused, and only the server may call it', async () => {
  assert.equal((await db.query("select public.form_rate_limit('made_up','" + 'a'.repeat(64) + "') ok")).rows[0].ok, false);
  assert.equal((await db.query("select public.form_rate_limit('site_search','short') ok")).rows[0].ok, false);
  assert.equal((await db.query("select public.form_rate_limit('site_search','" + 'b'.repeat(64) + "',1001) ok")).rows[0].ok, false);
  const acl = (await db.query("select has_function_privilege('anon','public.form_rate_limit(text,text,integer,integer)','execute') anon, has_function_privilege('authenticated','public.form_rate_limit(text,text,integer,integer)','execute') auth, has_function_privilege('service_role','public.form_rate_limit(text,text,integer,integer)','execute') service")).rows[0];
  assert.deepEqual(acl, { anon: false, auth: false, service: true });
  const scopes = (sql) => [...sql.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]).filter((s) => s !== 'global' && s !== 'hour' && !s.startsWith('form'));
  const migration = await readFile(new URL('../supabase/migrations/20261227090000_form_rate_scopes_complete.sql', import.meta.url), 'utf8');
  const [check, fn] = [migration.match(/add constraint form_rate_buckets_scope_check[\s\S]*?\]\)\);/)[0], migration.match(/p_scope not in \([\s\S]*?\)\n/)[0]];
  assert.deepEqual(scopes(check).sort(), scopes(fn).sort(), 'the table check and the function accept the same scopes');
});

test.after(async () => db.close());
