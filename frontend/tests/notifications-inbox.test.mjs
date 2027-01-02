// Phase E: notification inbox, per-type delivery switches, business decline
// with a reason, resubmit, and event/business decision notifications.
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import assert from "node:assert/strict";
import { resolveDeepLink } from "../apps/mobile/src/lib/deep-links.ts";
import { readResubmit, resubmitErrorText, RESUBMIT_FIELDS } from "../apps/main/lib/business-resubmit.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const read = (path) => readFileSync(root + path, "utf8");
const migration = read("backend/supabase/migrations/20270102090000_notifications_inbox_and_resubmit.sql");
const UUID = "3f1c2a9e-8b7d-4c6e-9a5b-1d2e3f4a5b6c";
const CAT = "7a8b9c0d-1e2f-4a3b-8c4d-5e6f7a8b9c0d";

test("migration adds submission switches, decision notes and the reply trigger", () => {
  assert.match(migration, /in_app_submissions boolean not null default true/i);
  assert.match(migration, /push_submissions boolean not null default true/i);
  assert.match(migration, /review_note text/i);
  assert.match(migration, /reviewed_at timestamptz/i);
  for (const fn of ["member_my_businesses", "member_business_resubmit", "business_review_decide", "staff_event_decide", "member_notify"]) {
    assert.match(migration, new RegExp(`function public\\.${fn}\\(`, "i"), fn);
  }
  assert.match(migration, /create trigger comments_notify_reply/i);
  assert.match(migration, /'business_status'/);
  assert.match(migration, /'event_status'/);
  // Resubmit is owner-only and only from the rejected state.
  assert.match(migration, /not_business_owner/);
  assert.match(migration, /business_not_rejected/);
  // The direct-notify helper stays closed to clients.
  assert.match(migration, /revoke all on function public\.member_notify\([^)]*\) from public, anon, authenticated/i);
});

test("app deep links send dashboard pages to the native inbox and listings", () => {
  assert.equal(resolveDeepLink("/dashboard"), "/notifications");
  assert.equal(resolveDeepLink("/dashboard/businesses"), "/my-businesses");
  assert.equal(resolveDeepLink("/notifications"), "/notifications");
  assert.equal(resolveDeepLink("/my-businesses"), "/my-businesses");
  for (const route of ["app/notifications.tsx", "app/my-businesses.tsx"]) assert.ok(existsSync(root + "frontend/apps/mobile/" + route), route);
});

test("resubmit validation matches a new submission's limits", () => {
  const base = { business_id: UUID, category_id: CAT, name: "Mama Tunde Kitchen", description: "", area: "Epe", address: "", landmark: "", phone: "0803 123 4567", whatsapp: "", email: "", website: "" };
  const get = (extra = {}) => (key) => ({ ...base, ...extra })[key];
  const ok = readResubmit(get());
  assert.equal(ok.ok, true);
  assert.equal(ok.value.businessId, UUID);
  assert.deepEqual([...RESUBMIT_FIELDS].sort(), Object.keys(base).filter((k) => k !== "business_id").sort());
  assert.equal(readResubmit(get({ business_id: "nope" })).ok, false);
  assert.equal(readResubmit(get({ category_id: "" })).ok, false);
  assert.equal(readResubmit(get({ name: "A" })).ok, false);
  assert.equal(readResubmit(get({ description: "x".repeat(4001) })).ok, false);
  assert.equal(readResubmit(get({ phone: "call me" })).ok, false);
  assert.equal(readResubmit(get({ email: "not-an-email" })).ok, false);
  assert.equal(readResubmit(get({ website: "http://example.com" })).ok, false);
  assert.equal(readResubmit(get({ website: "https://example.com" })).ok, true);
  assert.equal(readResubmit(get({ name: 42 })).ok, false);
  assert.match(resubmitErrorText("business_not_rejected"), /already waiting/);
  assert.match(resubmitErrorText("something_else"), /try again/);
});

test("resubmit route is a Bearer POST with limits and no other exports", () => {
  const route = read("frontend/apps/main/app/api/mobile/business/resubmit/route.ts");
  const exports = [...route.matchAll(/^export (?:async )?(?:function|const) (\w+)/gm)].map((m) => m[1]).sort();
  assert.deepEqual(exports, ["POST", "runtime"]);
  assert.match(route, /Bearer/);
  assert.match(route, /20_000/);
  assert.match(route, /formRateAllowance\("business_submit"\)/);
  assert.match(route, /reply\(401/);
  assert.match(route, /reply\(429/);
});

test("website dashboard shows the new switches and the listings page", () => {
  const page = read("frontend/apps/main/app/dashboard/page.tsx");
  const actions = read("frontend/apps/main/app/dashboard/actions.ts");
  for (const key of ["in_app_submissions", "push_submissions", "in_app_comments", "push_comments"]) {
    assert.match(page, new RegExp(key), key);
    assert.match(actions, new RegExp(key), key);
  }
  assert.match(page, /\/dashboard\/businesses/);
  const listings = read("frontend/apps/main/app/dashboard/businesses/page.tsx");
  assert.match(listings, /review_note/);
  assert.match(listings, /member_my_businesses/);
});

test("app inbox only updates read_at and the switches cover every group", () => {
  const inbox = read("frontend/apps/mobile/src/features/notifications/inbox.ts");
  assert.match(inbox, /update\(\{ read_at: /);
  assert.doesNotMatch(inbox, /\.delete\(/);
  for (const key of ["in_app_messages", "push_messages", "in_app_comments", "push_comments", "in_app_forum", "push_forum", "in_app_social", "push_social", "in_app_submissions", "push_submissions", "in_app_news"]) {
    assert.match(inbox, new RegExp(`"${key}"`), key);
  }
  // Upserts touch one column, so the push-topic switches saved elsewhere survive.
  assert.match(inbox, /upsert\(\{ user_id: userId, \[key\]: value \}/);
  const screen = read("frontend/apps/mobile/app/notifications.tsx");
  assert.match(screen, /useUnreadCount\(\)/, "the inbox uses the account-wide unread count, including later pages");
  assert.match(inbox, /inApp: "in_app_forum", push: "push_forum"/, "Square preferences are visible in the app");
  const dashboard = read("frontend/apps/main/app/dashboard/page.tsx");
  assert.match(dashboard, /count: "exact"/, "the website uses an exact account-wide unread count");
  assert.match(dashboard, /unreadCount=\{unreadCount\}/, "the notification panel receives the exact count");
  assert.doesNotMatch(dashboard, /notifications\.filter\(\(row\) => !row\.read_at\)/);
  assert.match(dashboard, /key: "in_app_forum"/, "Square in-app preference is visible on the website");
  assert.match(dashboard, /key: "push_forum"/, "Square push preference is visible on the website");
  assert.match(dashboard, /key: "push_news"/, "news topic preference is visible on the website");
  assert.match(dashboard, /key: "push_radio"/, "radio topic preference is visible on the website");
  const actions = read("frontend/apps/main/app/dashboard/actions.ts");
  assert.match(actions, /"push_news"/, "news topic preference is saved on the website");
  assert.match(actions, /"push_radio"/, "radio topic preference is saved on the website");
  assert.doesNotMatch(screen, /items\.filter\(\(item\) => !item\.read_at\)/);
  const account = read("frontend/apps/mobile/app/account.tsx");
  assert.match(account, /"\/notifications"/);
  assert.match(account, /"\/my-businesses"/);
  const mine = read("frontend/apps/mobile/src/features/discover/my-businesses.ts");
  assert.match(mine, /rpc\("member_my_businesses"\)/);
  assert.match(mine, /\/api\/mobile\/business\/resubmit/);
});

test("decline reasons are labelled as shown to the submitter", () => {
  for (const path of [
    "frontend/apps/admin/app/(protected)/business-review/page.tsx",
    "frontend/apps/admin/app/(protected)/events/page.tsx",
    "frontend/apps/mobile/app/admin/businesses.tsx",
    "frontend/apps/mobile/app/admin/events.tsx",
  ]) assert.match(read(path), /shown to the (owner|member)|(owner|member who submitted the event) sees/i, path);
});
