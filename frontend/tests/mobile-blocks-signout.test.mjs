import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import assert from "node:assert/strict";

const root = fileURLToPath(new URL("../../", import.meta.url));
const mobileRoot = fileURLToPath(new URL("../apps/mobile/", import.meta.url));
const read = (p) => readFileSync(root + p, "utf8");
const mobile = (p) => readFileSync(mobileRoot + p, "utf8");

test("member_blocks is owner-only, private and indexed", () => {
  const sql = read("backend/supabase/migrations/20261222090000_member_blocks.sql");
  assert.match(sql, /enable row level security/);
  assert.match(sql, /member_blocks_blocked_id_idx/);
  assert.match(sql, /blocker_id = \(select auth\.uid\(\)\)/);
  assert.match(sql, /check \(blocker_id <> blocked_id\)/);
  assert.match(sql, /revoke all on table public\.member_blocks from public, anon/);
  assert.ok(!/to anon/.test(sql.replace(/from public, anon/g, "")), "guests never read anyone's block list");
});

test("blocked members are hidden in the Square feed and in discussions", () => {
  const blocks = mobile("src/features/community/blocks.ts");
  assert.match(blocks, /export function markBlocked/);
  assert.match(blocks, /export function withoutBlocked/);
  const feed = mobile("app/(tabs)/square/index.tsx");
  assert.match(feed, /withoutBlocked\(feedThreads\(/);
  const queries = mobile("src/features/community/queries.ts");
  assert.match(queries, /created_at,author_id"\)/);
  const thread = mobile("app/thread/[slug].tsx");
  assert.match(thread, /markBlocked\(safePosts\(/);
  assert.match(thread, /if \(post\.blocked\)/);
  assert.match(thread, /label=\{`Block \$\{actionsFor\.author\.name\}`\}/);
  assert.match(thread, /actionsFor\.author_id !== userId \? \(\s*<Button\s*label=\{`Block/);
});

test("blocks can be reviewed and undone from Account", () => {
  assert.ok(existsSync(mobileRoot + "app/security/blocked-members.tsx"));
  const screen = mobile("app/security/blocked-members.tsx");
  assert.match(screen, /unblockMember/);
  assert.match(screen, /export \{ RouteErrorBoundary as ErrorBoundary \}/);
  assert.match(mobile("app/account.tsx"), /\/security\/blocked-members/);
  assert.match(mobile("app/_layout.tsx"), /name="security\/blocked-members"/);
});

test("signing out detaches this phone from the member's push alerts", () => {
  const service = mobile("src/features/notifications/service.ts");
  assert.match(service, /export async function releaseMemberDevice/);
  assert.match(service, /method: "DELETE"[^\n]*source: "push_release"/);
  // Bounded so sign-out never hangs offline; topic switches are left alone.
  assert.match(service, /setTimeout\(resolve, 4000\)/);
  const release = service.slice(service.indexOf("export async function releaseMemberDevice"));
  assert.ok(!/saveMemberTopics/.test(release.slice(0, release.indexOf("\n}\n"))));
  const store = mobile("src/stores/auth.ts");
  assert.ok(store.indexOf("releaseMemberDevice(get().session)") < store.indexOf('signOut({ scope: "local" });\n    } finally'));
  const account = mobile("src/features/auth/account.ts");
  assert.ok(account.indexOf("releaseMemberDevice(") < account.indexOf('signOut({ scope: "global" })'));
});

test("the website footer links to account deletion", () => {
  const footer = read("frontend/apps/main/components/news-footer.tsx");
  assert.match(footer, /href="\/delete-account"><SiteText k="footer\.deleteAccount" \/>/);
  const messages = read("frontend/apps/main/lib/i18n-messages.ts");
  assert.equal((messages.match(/"footer\.deleteAccount"/g) ?? []).length, 2);
});
