// Review fixes on PR #400 (careers decisions, notification kinds, comments,
// pushes, story text, sign-out cache).
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import assert from "node:assert/strict";
import { bodyToText } from "../apps/mobile/src/features/admin/story-body.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const read = (path) => readFileSync(root + path, "utf8");

test("only one notifications kind check remains and it allows business/event decisions", () => {
  const sql = read("backend/supabase/migrations/20270106090000_notifications_kind_single_check.sql");
  assert.match(sql, /drop constraint if exists notifications_kind;/);
  assert.match(sql, /'business_status', 'event_status'/);
  assert.match(sql, /created_at >= now\(\) - interval '30 minutes'/, "expired member pushes are never claimed");
});

test("careers accept/reject asks for the reason the database requires", () => {
  const screen = read("frontend/apps/mobile/app/admin/careers.tsx");
  assert.match(screen, /reason\.trim\(\)\.length < 5/);
  assert.match(screen, /note: reason\.trim\(\)/);
  assert.match(screen, /const \[revision\] = useState\(job\?\.revision\)/, "save uses the revision the form opened with");
});

test("story text keeps list items and line breaks", () => {
  const doc = { type: "doc", content: [
    { type: "paragraph", content: [{ type: "text", text: "Intro" }] },
    { type: "bulletList", content: [
      { type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "One" }] }] },
      { type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "Two" }] }] },
    ] },
  ] };
  assert.deepEqual(bodyToText(doc), { text: "Intro\n\nOne\nTwo", rich: true });
  assert.deepEqual(bodyToText({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "a" }] }] }), { text: "a", rich: false });
});

test("comments: newest comments load, failed reader state is an error, profiles are ensured", () => {
  assert.match(read("frontend/apps/mobile/src/features/news/comments.ts"), /order\("created_at", \{ ascending: false \}\)\.limit\(300\)/);
  const route = read("frontend/apps/main/app/api/mobile/comments/route.ts");
  assert.match(route, /if \(mine\.error \|\|/);
  assert.match(read("frontend/apps/main/app/news/comment-actions.ts"), /db\.rpc\("ensure_my_profile"\)/);
  assert.match(read("frontend/apps/main/lib/public-submitter.ts"), /if \(profile\.error \|\| ban\.error\) throw/);
});

test("push: failed lookups are retried, not treated as an empty audience", () => {
  assert.match(read("frontend/apps/main/lib/push-fanout.ts"), /if \(prefs\.error\) return null;/);
  const scheduled = read("frontend/apps/main/app/api/push/scheduled/route.ts");
  assert.match(scheduled, /status: "pending", claimed_at: null/);
  for (const path of ["dispatch", "member", "scheduled"]) {
    assert.match(read(`frontend/apps/main/app/api/push/${path}/route.ts`), /timedGlobal\(undefined, DB_JOB_FETCH_TIMEOUT_MS\)/);
  }
});

test("signing out or switching accounts clears cached data on the phone", () => {
  assert.match(read("frontend/apps/mobile/src/stores/auth.ts"), /if \(changed && previous\)[^\n]*queryClient\.clear\(\)/);
  assert.match(read("frontend/apps/mobile/app/my-businesses.tsx"), /editingState\.owner === session\?\.user\.id/);
});

test("admin bridge gives storage jobs their time budget", () => {
  assert.match(read("frontend/apps/main/app/api/mobile/admin/route.ts"), /export const maxDuration = 300;/);
});
