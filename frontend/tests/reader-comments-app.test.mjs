// Phase D: story comments, likes, corrections and view counting in the app,
// editing your own comment on the website, and the fixed own-comment lookup.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (rel) => readFileSync(path.join(root, rel), "utf8");
const migration = read("backend/supabase/migrations/20270101090000_comment_edits_and_own_ids.sql");

test("thread: newest comments first, replies oldest first, empty tombstones dropped", async () => {
  const { buildThread, commentAuthor } = await import("../apps/mobile/src/features/news/comments-core.ts");
  const c = (id, at, extra = {}) => ({ id, parent_id: null, body: id, state: "visible", created_at: at, guest_name: null, edited_at: null, ...extra });
  const thread = buildThread([
    c("a", "2026-11-01T10:00:00Z"),
    c("b", "2026-11-02T10:00:00Z"),
    c("gone", "2026-11-03T10:00:00Z", { state: "deleted", body: "" }),
    c("gone-with-reply", "2026-11-04T10:00:00Z", { state: "deleted", body: "" }),
    c("r2", "2026-11-05T12:00:00Z", { parent_id: "a" }),
    c("r1", "2026-11-05T11:00:00Z", { parent_id: "a" }),
    c("r3", "2026-11-05T13:00:00Z", { parent_id: "gone-with-reply" }),
  ], { a: 2 });
  assert.deepEqual(thread.top.map((x) => x.id), ["gone-with-reply", "b", "a"]);
  assert.deepEqual(thread.replies.a.map((x) => x.id), ["r1", "r2"]);
  assert.equal(thread.visibleCount, 5);
  assert.equal(thread.votes.a, 2);
  assert.equal(commentAuthor({ guest_name: null }), "Community member", "members stay anonymous");
  assert.equal(commentAuthor({ guest_name: "Ade" }), "Ade · Guest");
});

test("views: one queue entry per story per day, capped, with a 32-hex reader key", async () => {
  const { queueView, newViewerKey, VIEW_QUEUE_MAX } = await import("../apps/mobile/src/features/news/comments-core.ts");
  const id = "11111111-1111-4111-8111-111111111111";
  let queue = queueView([], id, "2026-11-26");
  queue = queueView(queue, id, "2026-11-26");
  assert.deepEqual(queue, [`${id}|2026-11-26`]);
  assert.equal(queueView(queue, id, "2026-11-27").length, 2, "read again tomorrow counts again");
  let long = [];
  for (let i = 0; i < VIEW_QUEUE_MAX + 10; i += 1) long = queueView(long, id, `day-${i}`);
  assert.equal(long.length, VIEW_QUEUE_MAX);
  assert.match(newViewerKey(), /^[a-f0-9]{32}$/);
  assert.equal(newViewerKey(() => 0), "0".repeat(32));
  // The server accepts the batch and charges the network allowance once.
  const view = read("frontend/apps/main/app/api/news/view/route.ts");
  assert.match(view, /const MAX_BATCH = 20;/);
  assert.match(view, /Array\.isArray\(record\.articleIds\) \? record\.articleIds : \[record\.articleId\]/);
  assert.equal(view.match(/formRateAllowance\(/g).length, 1);
  const comments = read("frontend/apps/mobile/src/features/news/comments.ts");
  assert.match(comments, /const MAX_BATCH = 20;/);
  assert.match(read("frontend/apps/mobile/src/lib/query-client.ts"), /flushViews\(\)/, "queued views go out when the app returns");
  assert.match(read("frontend/apps/mobile/app/article/[slug].tsx"), /recordView\(loaded\.id\);/);
});

test("app comments route: member session, website functions, rate limits, refreshes the website page", () => {
  const route = read("frontend/apps/main/app/api/mobile/comments/route.ts");
  assert.match(route, /db\.auth\.getUser\(jwt\)/);
  assert.match(route, /formRateAllowance\("member_comment", 30\)/);
  assert.match(route, /formRateAllowance\("engagement_like", 100\)/);
  assert.match(route, /formRateAllowance\("article_correction"\)/);
  assert.match(route, /db\.rpc\("comment_edit", \{ p_comment_id: commentId, p_body: message \}\)/);
  assert.match(route, /db\.rpc\("comment_delete", \{ p_comment_id: commentId \}\)/);
  assert.match(route, /db\.rpc\("comment_my_ids", \{ p_article_id: articleId \}\)/);
  assert.match(route, /db\.rpc\("member_file_correction"/);
  assert.match(route, /article_like_toggle", \{ p_article_id: articleId, p_voter_key: key \}/);
  assert.match(route, /const key = memberVoterKey\(user\.id\);/, "same like as on the website");
  assert.match(route, /revalidatePath\(`\/news\/\$\{slug\}`\)/);
  assert.match(route, /if \(action !== "delete" && !user\.email_confirmed_at\)/);
  const exported = [...route.matchAll(/^export (?:async )?(?:const|function) (\w+)/gm)].map((m) => m[1]);
  assert.deepEqual(exported.sort(), ["POST", "runtime"], "route files export handlers only");
});

test("comment errors read as plain sentences", async () => {
  const { commentErrorText, COMMENT_ACTIONS } = await import("../apps/main/lib/mobile-comments.ts");
  assert.match(commentErrorText("comment_thread_depth"), /Reply to the main comment/);
  assert.match(commentErrorText("comment_not_editable"), /Only visible comments/);
  assert.match(commentErrorText(undefined, "42501"), /Only the person who wrote/);
  assert.match(commentErrorText(undefined, "23505"), /already reported/);
  assert.deepEqual([...COMMENT_ACTIONS], ["state", "post", "edit", "delete", "vote", "like", "report", "correction"]);
});

test("own comments and moderator reads no longer touch author_id (members cannot read it)", () => {
  const viewer = read("frontend/apps/main/app/api/news/[id]/viewer/route.ts");
  assert.doesNotMatch(viewer, /\.eq\("author_id"/);
  assert.doesNotMatch(viewer, /author_id/);
  assert.match(viewer, /db\.rpc\("comment_my_ids", \{ p_article_id: id \}\)/);
  assert.match(viewer, /db\.rpc\("comment_hidden_for_review", \{ p_article_id: id \}\)/);
  assert.match(migration, /create or replace function public\.comment_my_ids\(p_article_id uuid\)\s+returns setof uuid/);
  assert.match(migration, /c\.author_id = auth\.uid\(\) and auth\.uid\(\) is not null/);
  assert.match(migration, /if not public\.has_capability\('moderation\.review'\) then/);
  assert.doesNotMatch(migration, /grant select \(author_id\)/, "author ids stay private");
});

test("editing: author only, visible only, audited, marked Edited; direct updates revoked", () => {
  assert.match(migration, /if v_author is distinct from v_actor then\s+raise exception using errcode = '42501', message = 'not_comment_author';/);
  assert.match(migration, /if v_state <> 'visible' then/);
  assert.match(migration, /char_length\(v_body\) < 1 or char_length\(v_body\) > 4000/);
  assert.match(migration, /perform public\.audit_event\('member', 'comment\.edit'/);
  assert.match(migration, /new\.body is distinct from old\.body and new\.state = 'visible' and old\.state = 'visible'/);
  assert.match(migration, /revoke update on table public\.comments from authenticated;/);
  assert.match(migration, /grant select \(edited_at\) on table public\.comments to anon, authenticated;/);
  const actions = read("frontend/apps/main/app/news/comment-actions.ts");
  assert.match(actions, /export async function editArticleComment\(form: FormData\)/);
  const view = read("frontend/apps/main/app/news/comment-thread-view.tsx");
  assert.match(view, /<EditForm slug=\{slug\} comment=\{comment\} \/>/);
  assert.match(view, /comment\.edited_at \? " · Edited" : ""/);
  assert.match(read("frontend/apps/main/app/news/comment-thread.tsx"), /guest_name,edited_at"/);
});

test("the app story screen has likes, comments and a correction form", () => {
  const screen = read("frontend/apps/mobile/app/article/[slug].tsx");
  assert.match(screen, /<CorrectionPrompt articleId=\{story\.id\} slug=\{story\.slug\} \/>/);
  assert.match(screen, /<CommentSection articleId=\{story\.id\} slug=\{story\.slug\} \/>/);
  const section = read("frontend/apps/mobile/src/features/news/comment-section.tsx");
  for (const action of ['"like"', '"post"', '"edit"', '"delete"', '"vote"', '"report"']) assert.ok(section.includes(action), action);
  assert.match(section, /gate\(intent\)/, "guests are sent to sign in and brought back");
});

test("guidelines and privacy describe the channels that exist", () => {
  const guidelines = read("frontend/apps/main/app/guidelines/page.tsx");
  assert.doesNotMatch(guidelines, /coming soon|currently unavailable|not currently available/);
  assert.match(guidelines, /href="\/itan-ilu-mi\/correction"/);
  assert.match(guidelines, /href="\/support"/);
  assert.doesNotMatch(read("frontend/apps/main/app/privacy/page.tsx"), /Contact and support forms are currently unavailable/);
  const bundled = read("frontend/apps/mobile/src/features/legal/bundled.ts");
  assert.doesNotMatch(bundled, /A secure report channel is coming soon/, "the app's offline copy was rebuilt");
});
