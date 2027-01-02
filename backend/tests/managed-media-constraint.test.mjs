import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

test('managed media constraint reconciliation replaces the legacy production restriction', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create table public.media_assets (id uuid primary key, kind text not null);
      alter table public.media_assets add constraint media_assets_kind_check check (kind in ('image', 'video_thumb', 'document'));
      insert into public.media_assets values ('10000000-0000-4000-8000-000000000001', 'image');
    `);
    await db.exec(await readFile(new URL('../supabase/migrations/20270210095000_managed_media_constraint_reconcile.sql', import.meta.url), 'utf8'));
    const constraints = (await db.query(`
      select conname, pg_get_constraintdef(oid) as definition
      from pg_constraint
      where conrelid = 'public.media_assets'::regclass and contype = 'c'
    `)).rows;
    assert.equal(constraints.length, 1);
    assert.equal(constraints[0].conname, 'media_kind');
    assert.match(constraints[0].definition, /'video'/);
    assert.match(constraints[0].definition, /'animation'/);
    await db.query("insert into public.media_assets values ('10000000-0000-4000-8000-000000000002', 'video')");
    await db.query("insert into public.media_assets values ('10000000-0000-4000-8000-000000000003', 'animation')");
    await assert.rejects(
      db.query("insert into public.media_assets values ('10000000-0000-4000-8000-000000000004', 'invalid')"),
      /media_kind|check constraint/,
    );
  } finally {
    await db.close();
  }
});
