import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

const root = new URL("../../", import.meta.url);
const read = (path) => readFileSync(new URL(path, root), "utf8");
const exists = (path) => existsSync(new URL(path, root));
const mobile = (path) => read(`frontend/apps/mobile/${path}`);

test("the forum and old direct messages are gone from every app", () => {
  for (const path of [
    "frontend/apps/main/app/forum/thread", "frontend/apps/main/app/forum/new", "frontend/apps/main/app/forum/actions.ts",
    "frontend/apps/main/app/messages", "frontend/apps/main/app/api/forum", "frontend/apps/main/app/api/live/forum",
    "frontend/apps/admin/app/(protected)/moderation/forum", "frontend/apps/main/app/admin/(protected)/moderation/forum",
    "frontend/apps/mobile/app/thread", "frontend/apps/mobile/app/new-thread.tsx", "frontend/apps/mobile/app/messages",
    "frontend/apps/mobile/src/features/community/queries.ts", "frontend/apps/mobile/src/features/community/chat.ts",
  ]) assert.ok(!exists(path), `${path} was removed`);
  // Old links still land somewhere useful.
  const config = read("frontend/apps/main/next.config.ts");
  assert.match(config, /source: "\/forum\/:path\+", destination: "\/forum", permanent: true/);
  assert.match(config, /source: "\/messages\/:path\*", destination: "\/chats", permanent: true/);
  assert.match(read("frontend/apps/mobile/src/lib/deep-links.ts"), /if \(first === "forum"\) return DEEP_LINK_ROUTES\.square;/);
});

test("the website explains that chats live in the app and links to the store", () => {
  const square = read("frontend/apps/main/app/forum/page.tsx");
  assert.match(square, /title: "Village Square"/);
  assert.match(square, /<GetTheApp \/>/);
  assert.doesNotMatch(square, /forum_threads|createClient/);
  assert.match(read("frontend/apps/main/app/chats/page.tsx"), /end-to-end encrypted/);
  assert.match(read("frontend/apps/main/app/join/[code]/page.tsx"), /robots: \{ index: false, follow: false \}/);
  assert.match(read("frontend/apps/main/lib/app-store.ts"), /play\.google\.com\/store\/apps\/details\?id=\$\{ANDROID_PACKAGE\}/);
  // Profiles message through the app now.
  const actions = read("frontend/apps/main/app/members/[handle]/member-actions.tsx");
  assert.doesNotMatch(actions, /dm_open|\/messages/);
  assert.match(actions, /Message in the app/);
});

test("the Square tab is the chat hub with the General Group pinned first", () => {
  const square = mobile("app/(tabs)/square/index.tsx");
  assert.match(square, /useInbox/);
  assert.doesNotMatch(square, /forum|feedThreads/);
  for (const screen of ["app/chats/[id].tsx", "app/chat-new.tsx", "app/chat-info/[id].tsx", "app/chat-join/[code].tsx", "app/chat-search.tsx", "app/chat-devices.tsx"]) {
    assert.match(mobile(screen), /export \{ RouteErrorBoundary as ErrorBoundary \}/, screen);
  }
});

test("admin chat moderation works the same in the app and on the website", () => {
  const app = mobile("app/admin/moderation.tsx");
  const web = read("frontend/apps/admin/app/(protected)/moderation/chats/actions.ts");
  for (const rpc of ["staff_chat_report_resolve", "staff_chat_act", "staff_chat_general_update", "staff_chat_post"]) {
    assert.match(web, new RegExp(`"${rpc}"`), `web ${rpc}`);
  }
  assert.match(app, /Reports/);
  assert.match(mobile("src/features/admin/chat.ts"), /export function reportedText/);
  assert.match(read("frontend/apps/admin/lib/chat-moderation.ts"), /export function reportedText/);
  // Badge counts read the open reports through a staff function.
  const sql = read("backend/supabase/migrations/20270115091000_square_chat_functions.sql");
  assert.match(sql, /create or replace function public\.staff_chat_open_reports\(\)[\s\S]*?staff_chat_guard\(\)/);
  assert.match(read("frontend/apps/admin/lib/navigation.ts"), /\{ label: "Chats", href: "\/moderation\/chats"/);
});
