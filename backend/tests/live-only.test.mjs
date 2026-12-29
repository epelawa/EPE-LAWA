import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
const read = (p) => readFile(new URL(p, import.meta.url), 'utf8');

test('live-only migration unpublishes old media and blocks public reads without discarding purge inventory', async () => {
  const db = new PGlite();
  try {
    await db.exec(`create role anon; create role authenticated;
      create function public.has_capability(text) returns boolean language sql as $$ select current_setting('test.staff', true) = 'yes' $$;
      create table live_broadcasts(id int, record boolean default true);
      insert into live_broadcasts values(1,true);
      create table live_recordings(id int, video_uid text, replay boolean, status text, audio_url text, replay_iframe text, replay_hls text);
      insert into live_recordings values(1,'synthetic-purge-inventory',true,'ready','synthetic-audio','synthetic-frame','synthetic-hls');
      alter table live_recordings enable row level security;
      grant select on live_recordings to anon, authenticated;
      create policy live_recordings_public_read on live_recordings for select to anon, authenticated using(true);
      create policy live_recordings_staff on live_recordings for all to authenticated using(public.has_capability('article.publish'));
    `);
    await db.exec(await read('../supabase/migrations/20270206092000_live_only_no_recordings.sql'));
    assert.equal((await db.query('select record from live_broadcasts')).rows[0].record, false);
    await db.exec('insert into live_broadcasts(id) values(2)');
    assert.equal((await db.query('select record from live_broadcasts where id=2')).rows[0].record, false);
    const row = (await db.query('select * from live_recordings')).rows[0];
    assert.equal(row.video_uid, 'synthetic-purge-inventory');
    assert.equal(row.replay, false); assert.equal(row.status, 'none');
    assert.equal(row.audio_url, null); assert.equal(row.replay_iframe, null); assert.equal(row.replay_hls, null);
    await db.exec('set role anon'); assert.equal((await db.query('select * from live_recordings')).rows.length, 0);
    await db.exec('reset role; set role authenticated'); assert.equal((await db.query('select * from live_recordings')).rows.length, 0);
    await db.exec("select set_config('test.staff','yes',false)");
    assert.equal((await db.query('select video_uid from live_recordings')).rows[0].video_uid, 'synthetic-purge-inventory');
  } finally { await db.close(); }
});

test('recorded-media entry points and new broadcasts are live-only on web and mobile', async () => {
  const main = '../../frontend/apps/main/', mobile = '../../frontend/apps/mobile/', admin = '../../frontend/apps/admin/';
  const [web, phone, account, home, staff, actions, nativeForm, liveState, policy] = await Promise.all([
    read(main+'app/live/page.tsx'), read(mobile+'app/live.tsx'), read(mobile+'app/account.tsx'), read(mobile+'src/features/live/home-live.tsx'), read(admin+'app/(protected)/live/page.tsx'), read(admin+'app/(protected)/live/actions.ts'), read(mobile+'app/admin/live.tsx'), read(main+'app/api/mobile/admin/route.ts'), read(admin+'lib/cloudflare-stream.ts'),
  ]);
  for (const text of [web, phone, account, home]) assert.doesNotMatch(text, /<Replays|<LiveReplays|router.push\("\/past-shows"\)/);
  assert.doesNotMatch(staff, /Keep a recording|<Recordings|refreshDownloadStatuses/);
  assert.doesNotMatch(nativeForm, /Keep a recording/);
  assert.match(actions, /const record = false/);
  assert.match(actions, /startCameraUpload[\s\S]*?Live recordings have been removed/);
  assert.match(liveState, /record: false/);
  assert.match(policy, /recording: \{ mode: "off"/);
  assert.match(await read(mobile+'app/past-shows.tsx'), /<Redirect href="\/live"/);
  assert.match(await read(mobile+'app/admin/recordings.tsx'), /<Redirect href="\/admin\/live"/);
});
