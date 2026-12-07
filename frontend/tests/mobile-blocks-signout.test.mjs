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

test("blocking works from chats and is enforced by the server", () => {
  const info = mobile("app/chat-info/[id].tsx");
  assert.match(info, /blockMember\(userId!, chat\.peer!\.user_id\)/);
  assert.match(info, /unblockMember\(chat\.peer!\.user_id\)/);
  // Sending checks the same block and message-policy rules the old messages used.
  const sql = read("backend/supabase/migrations/20270115091000_square_chat_functions.sql");
  assert.match(sql, /v_reason := public\.dm_block_reason\(v_peer,/);
  assert.match(sql, /'blocked_by_me', exists \(select 1 from public\.member_blocks b where b\.blocker_id = v_uid/);
});

test("chat keys and messages leave the phone with the sign-in", () => {
  const store = mobile("src/stores/auth.ts");
  assert.match(store, /await import\("\.\.\/features\/chat\/engine"\)/);
  assert.ok(store.indexOf("await wipeChats();") < store.indexOf('await supabase().auth.signOut({ scope: "local" });'), "wiped while the session can still retire the device");
  assert.match(store, /if \(changed && previous\) void wipeChats\(\);/);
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
