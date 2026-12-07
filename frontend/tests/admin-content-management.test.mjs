import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import assert from "node:assert/strict";

const repo = (path) => readFileSync(join(process.cwd(), path), "utf8");

test("capability catalogue lives in a server-safe module", () => {
  const lib = repo("frontend/apps/admin/lib/capability-groups.ts");
  assert.ok(!lib.includes('"use client"'), "capability-groups.ts must never be a client module");
  assert.match(lib, /export const CAPABILITY_GROUPS/);
  const page = repo("frontend/apps/admin/app/(protected)/roles/page.tsx");
  assert.match(page, /lib\/capability-groups/);
  const picker = repo("frontend/apps/admin/components/roles-capability-picker.tsx");
  assert.match(picker, /from "\.\.\/lib\/capability-groups"/);
});

test("staff content management migration defines the audited RPCs", () => {
  const sql = repo("backend/supabase/migrations/20261125140000_staff_content_management.sql");
  for (const name of [
    "business_staff_update",
    "business_staff_delete",
    "forum_staff_thread_delete",
    "forum_staff_post_delete",
    "forum_staff_post_restore",
    "comment_staff_update",
    "comment_staff_delete",
  ]) {
    assert.ok(sql.includes(`function public.${name}(`), `migration should define ${name}`);
  }
  assert.match(sql, /require_capability\('business\.review'\)/);
  assert.match(sql, /require_capability\('moderation\.review'\)/);
  assert.match(sql, /public\.audit_event\('staff', 'business\.staff_delete'/);
  const grants = sql.match(/grant execute on function public\.\w+\(/g) ?? [];
  assert.equal(grants.length, 7, "every RPC must be granted to authenticated only");
});

test("chat moderation desk resolves reports, manages groups, the General Group and limits", () => {
  const page = repo("frontend/apps/admin/app/(protected)/moderation/chats/page.tsx");
  for (const action of ["resolveChatReport", "chatAct", "updateGeneralGroup", "postAsEpeLawa", "createChannel", "setWordFilter", "setChatLimits"]) {
    assert.ok(page.includes(action), action);
  }
  assert.match(page, /supabase\.rpc\("chat_is_staff"\)/);
  const actions = repo("frontend/apps/admin/app/(protected)/moderation/chats/actions.ts");
  for (const rpc of ["staff_chat_report_resolve", "staff_chat_act", "staff_chat_general_update", "staff_chat_post", "staff_chat_channel_create", "staff_chat_word_filter", "staff_chat_limits_set"]) {
    assert.match(actions, new RegExp(`"${rpc}"`), rpc);
  }
  // Every action needs a reason; the desk never reaches the tables directly.
  assert.match(actions, /reason\.length < 3/);
  assert.doesNotMatch(actions, /\.from\("chat_/);
  const stub = repo("frontend/apps/main/app/admin/(protected)/moderation/chats/page.tsx");
  assert.match(stub, /export \{ default \}/);
});

test("article comments desk is wired on both apps", () => {
  const page = repo("frontend/apps/admin/app/(protected)/moderation/comments/page.tsx");
  assert.match(page, /comment_staff_update|editComment/);
  const actions = repo("frontend/apps/admin/app/(protected)/moderation/comments/actions.ts");
  assert.match(actions, /comment_staff_update/);
  assert.match(actions, /comment_staff_delete/);
  const stub = repo("frontend/apps/main/app/admin/(protected)/moderation/comments/page.tsx");
  assert.match(stub, /export \{ default \}/);
  const nav = repo("frontend/apps/admin/lib/navigation.ts");
  assert.match(nav, /"\/moderation\/comments"/);
});

test("business review page manages published listings", () => {
  const page = repo("frontend/apps/admin/app/(protected)/business-review/page.tsx");
  assert.match(page, /Live listings/);
  assert.match(page, /BusinessEditForm/);
  assert.match(page, /deleteBusiness/);
  const actions = repo("frontend/apps/admin/app/(protected)/business-review/actions.ts");
  assert.match(actions, /business_staff_update/);
  assert.match(actions, /business_staff_delete/);
});
