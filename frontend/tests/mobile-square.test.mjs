import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import assert from "node:assert/strict";

const mobileRoot = fileURLToPath(new URL("../apps/mobile/", import.meta.url));
const mobile = (p) => readFileSync(mobileRoot + p, "utf8");

test("the Square reads only the website's public forum tables", () => {
  const queries = mobile("src/features/community/queries.ts");
  for (const source of ["forum_threads", "forum_categories", "forum_posts", "profiles"]) {
    assert.ok(queries.includes(`"${source}"`), `missing public source ${source}`);
  }
  assert.match(queries, /\.in\("state", \["open", "locked"\]\)/);
  assert.match(queries, /\.is\("deleted_at", null\)/);
  assert.ok(!/SUPABASE_SERVICE_ROLE|service_role/.test(queries));
});

test("writes go through the website's trusted RPCs and inserts", () => {
  const queries = mobile("src/features/community/queries.ts");
  assert.match(queries, /rpc\("forum_create_thread"/);
  // Reactions: one per member, six kinds, through the website's forum_react_set RPC.
  assert.match(mobile("src/features/community/social.ts"), /rpc\("forum_react_set"/);
  assert.match(queries, /from\("forum_posts"\)\s*\.insert/);
  assert.match(queries, /from\("forum_reports"\)\s*\.insert/);
  // Replies carry the signed-in user's id — the client is never the authority
  assert.match(queries, /author_id: userId/);
});

test("reactions come from the real aggregate RPC and never fake numbers", () => {
  const queries = mobile("src/features/community/queries.ts");
  const social = mobile("src/features/community/social.ts");
  assert.match(social, /rpc\("forum_reaction_breakdown"/);
  assert.match(queries, /reactions: reactionTotal\(reactions\.get\(row\.id\)\)/);
});

test("author names degrade honestly for deleted profiles", () => {
  const queries = mobile("src/features/community/queries.ts");
  assert.match(queries, /Community member/);
  assert.match(queries, /deleted_at/);
});

test("posting is auth-gated with intent preserved", () => {
  const composer = mobile("app/new-thread.tsx");
  assert.match(composer, /useAuthGate/);
  assert.match(composer, /Sign in to post/);
  assert.match(composer, /createThread/);

  const thread = mobile("app/thread/[slug].tsx");
  assert.match(thread, /Sign in to join the conversation/);
  assert.match(thread, /useAuthGate/);
});

test("locked threads close replies; moderation entry points exist", () => {
  const thread = mobile("app/thread/[slug].tsx");
  assert.match(thread, /state === "open"/);
  assert.match(thread, /Report/);
  assert.match(thread, /reportPost/);
});

test("the feed paginates, refreshes and degrades honestly", () => {
  const screen = mobile("app/(tabs)/square/index.tsx");
  assert.match(screen, /onEndReached/);
  assert.match(screen, /SQUARE_PAGE_SIZE/);
  assert.match(screen, /<RefreshControl/);
  assert.match(screen, /<ErrorState/);
  assert.match(screen, /<EmptyState/);
});

test("village square files exist on disk", () => {
  for (const p of [
    "src/features/community/queries.ts",
    "src/features/community/types.ts",
    "app/(tabs)/square/index.tsx",
    "app/thread/[slug].tsx",
    "app/new-thread.tsx",
  ]) {
    assert.ok(existsSync(mobileRoot + p), `missing file ${p}`);
  }
});
