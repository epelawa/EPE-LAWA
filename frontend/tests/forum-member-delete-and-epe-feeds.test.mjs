import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const root = new URL("../../", import.meta.url);
const read = (path) => readFile(new URL(path, root), "utf8");

test("forum self-delete is an authenticated soft-delete RPC that derives owner from auth.uid", async () => {
  const migration = await read("backend/supabase/migrations/20261220100000_forum_member_post_delete.sql");
  assert.match(migration, /auth\.uid\(\)/);
  assert.match(migration, /p\.author_id\s*=\s*v_actor/);
  assert.match(migration, /set body = '',\s*state = 'deleted'/);
  assert.match(migration, /revoke all on function public\.forum_member_post_delete\(uuid\) from public, anon/);
  assert.match(migration, /grant execute on function public\.forum_member_post_delete\(uuid\) to authenticated/);
  assert.doesNotMatch(migration, /p_author_id/);

  const web = await read("frontend/apps/main/app/forum/actions.ts");
  const webThread = await read("frontend/apps/main/app/forum/thread/[slug]/page.tsx");
  const mobile = await read("frontend/apps/mobile/app/thread/[slug].tsx");
  const queries = await read("frontend/apps/mobile/src/features/community/queries.ts");
  assert.match(web, /supabase\.rpc\("forum_member_post_delete", \{ p_post_id: postId \}\)/);
  assert.match(webThread, /own \? <form action=\{deleteOwnPost\}/);
  assert.match(mobile, /actionsFor\.author_id === userId && !actionsFor\.removed/);
  assert.match(queries, /rpc\("forum_member_post_delete", \{ p_post_id: postId \}\)/);
});

test("AI discovery uses only place-specific Epe/Ibeju-Lekki searches, never general geography feeds", async () => {
  const sources = await read("frontend/apps/main/lib/ai/news-sources.ts");
  assert.match(sources, /EPE_SEARCH_TERMS\.map/);
  assert.match(sources, /lagosgov-epe/);
  assert.doesNotMatch(sources, /NEWSROOMS\.map\(\(room\) => \(\{ id: room\.id, name: room\.name, feed: room\.feed/);
  assert.doesNotMatch(sources, /id: "lagosgov", name: "Lagos State Government", feed: "https:\/\/lagosstate\.gov\.ng\/feed\//);
  const job = await read("frontend/apps/main/lib/ai/jobs/news.ts");
  assert.match(job, /Reading \$\{NEWS_OUTLETS\.length\} Epe-targeted newsroom feeds/);
  assert.match(job, /const coverChoice = await chooseCover/);
});
