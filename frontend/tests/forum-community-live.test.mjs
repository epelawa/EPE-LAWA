import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const root = new URL('../../', import.meta.url);
const read = (path) => readFile(new URL(path, root), 'utf8');

test('thread-read tracking is stored server-side with member-gated RLS and two RPCs', async () => {
  const migration = await read('backend/supabase/migrations/20261124150000_forum_thread_reads.sql');
  assert.match(migration, /create table if not exists public\.forum_thread_reads/);
  assert.match(migration, /forum_unread_threads/);
  assert.match(migration, /forum_thread_read_mark/);
  assert.match(migration, /is_member_active\(\)/);
  assert.match(migration, /enable row level security/);
});

test('the browser smoke audit covers the newer public routes', async () => {
  const spec = await read('frontend/tests/browser-smoke/public-routes-audit.spec.ts');
  assert.match(spec, /"\/events"/);
  // Turn 5: /radio/archive was removed at the owner's request and now redirects to /radio.
  assert.doesNotMatch(spec, /"\/radio\/archive"/);
  assert.match(spec, /"\/radio\/programmes"/);
});
