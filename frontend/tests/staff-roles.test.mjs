// Staff roles: each role opens what its description says, and its menu shows only those links.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { filterNavigationByCapabilities, itemCapabilities, routeAllowed, staffNavigation } from "../apps/admin/lib/navigation.ts";

const root = new URL("../../", import.meta.url);
const read = (path) => readFileSync(new URL(path, root), "utf8");

// The preset roles as stored in the database (staff_roles_presets_and_danger_zone).
const ALL = [
  "admin.access", "advertising.manage", "article.create", "article.publish", "article.review", "article.unpublish", "audit.read",
  "backup.create", "backup.read", "backup.restore", "business.review", "careers.manage", "events.review", "history.review",
  "map.places.import", "map.places.manage", "map.review", "moderation.review", "order.manage", "people.manage", "radio.manage", "site.content",
  "staff.manage", "tourism.review",
];
const ROLES = {
  Owner: [...ALL, "staff.roles.manage"],
  "Super admin": ALL,
  Editor: ["article.create", "article.review", "article.publish", "article.unpublish", "site.content"],
  "News reviewer": ["article.review", "article.unpublish"],
  Support: ["moderation.review"],
  "Business admin": ["business.review", "advertising.manage"],
  "Community manager": ["events.review", "map.review", "map.places.manage", "history.review", "tourism.review", "people.manage"],
  "Radio manager": ["radio.manage"],
};
const menu = (role) => filterNavigationByCapabilities(staffNavigation(role === "Owner"), ROLES[role]).map((item) => item.href).sort();

test("each role's menu lists only the pages that role can open", () => {
  assert.deepEqual(menu("Community manager"), ["/", "/events", "/itan-ilu-mi/review", "/map-corrections", "/map-places", "/people", "/tourism"]);
  assert.deepEqual(menu("Support"), ["/", "/analytics", "/appeals", "/moderation/chats", "/moderation/comments", "/support"]);
  assert.deepEqual(menu("Radio manager"), ["/", "/broadcasters", "/radio"]);
  assert.deepEqual(menu("Business admin"), ["/", "/ads", "/analytics", "/business-review", "/business-review/moderation"]);
  assert.deepEqual(menu("News reviewer"), ["/", "/corrections", "/newsroom"]);
  assert.deepEqual(menu("Editor"), ["/", "/analytics", "/corrections", "/events", "/legal-pages", "/managed-content", "/media", "/newsroom", "/newsroom/new", "/site-pages"]);
  const everything = staffNavigation(true).map((item) => item.href).sort();
  assert.deepEqual(menu("Owner"), everything, "the owner sees every link");
  const ownerOnly = ["/danger", "/roles", "/users"];
  assert.deepEqual(menu("Super admin"), everything.filter((href) => !ownerOnly.includes(href)), "Super admin: everything except the owner's pages");
});

test("the menu and the page guard agree, and every link is mapped", () => {
  for (const item of staffNavigation(true)) {
    assert.ok(Object.hasOwn(itemCapabilities, item.href), `${item.href} needs an entry in itemCapabilities`);
    for (const [role, capabilities] of Object.entries(ROLES)) {
      const shown = filterNavigationByCapabilities([item], capabilities).length === 1;
      assert.equal(shown, routeAllowed(item.href, capabilities), `${role} ${item.href}`);
    }
  }
  // Sub-pages follow their desk; unknown pages are for full admins only.
  assert.equal(routeAllowed("/admin/people?q=ade", ROLES["Community manager"]), true);
  assert.equal(routeAllowed("/admin/newsroom/123", ROLES["News reviewer"]), true);
  assert.equal(routeAllowed("/admin/some-new-desk", ROLES["Community manager"]), false);
  assert.equal(routeAllowed("/admin/some-new-desk", ROLES["Super admin"]), true);
  assert.equal(routeAllowed("/admin/danger", ROLES["Super admin"]), false, "admin.access never opens the owner's pages");
  assert.equal(routeAllowed("/admin/roles", ROLES.Owner), true);
});

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : path.endsWith(".tsx") || path.endsWith(".ts") ? [path] : [];
  });
}

test("pages check capabilities with has_capability, which counts roles as well as single grants", () => {
  const protectedDir = new URL("frontend/apps/admin/app/(protected)/", root).pathname;
  for (const file of walk(protectedDir)) {
    assert.doesNotMatch(readFileSync(file, "utf8"), /from\("staff_capability_grants"\)[^;]*\.eq\("capability"/, `${file} must not read the grants table to decide access`);
  }
  for (const [page, capability] of [["people", "people.manage"], ["ads", "advertising.manage"], ["broadcasters", "radio.manage"], ["careers", "careers.manage"]]) {
    assert.match(read(`frontend/apps/admin/app/(protected)/${page}/page.tsx`), new RegExp(`rpc\\("has_capability", \\{ p_capability: "${capability.replace(".", "\\.")}" \\}\\)`), page);
  }
});

test("Super admins open the full-admin desks; staff roles, staff accounts and the danger zone stay with the owner", () => {
  for (const file of ["ai-chat/page.tsx", "ai-processes/page.tsx", "ai-scheduler/page.tsx", "broadcast/page.tsx", "broadcast/actions.ts", "logs/page.tsx", "members/page.tsx", "settings/page.tsx", "storage/page.tsx"]) {
    assert.match(read(`frontend/apps/admin/app/(protected)/${file}`), /rpc\("staff_full_admin"\)/, file);
  }
  for (const file of ["lib/ai-actions.ts", "lib/ai-chat-actions.ts", "lib/storage-actions.ts"]) assert.match(read(`frontend/apps/admin/${file}`), /rpc\("staff_full_admin"\)/, file);
  for (const file of ["roles/page.tsx", "roles/actions.ts", "users/page.tsx", "users/actions.ts", "danger/page.tsx"]) {
    const source = read(`frontend/apps/admin/app/(protected)/${file}`);
    assert.match(source, /rpc\("staff_roles_authorized"\)/, file);
    assert.doesNotMatch(source, /staff_full_admin/, file);
  }
  const members = read("frontend/apps/admin/app/(protected)/members/page.tsx");
  assert.match(members, /\{owner\?<details><summary>Delete account permanently/, "only the owner sees account deletion");
  assert.match(members, /owner\?await db\.from\("staff_roles"\)/, "only the owner can make staff");
  assert.match(read("frontend/apps/admin/app/(protected)/settings/page.tsx"), /\{owner \? <Panel/, "owner authority restore is the owner's");
});

test("the deployed /admin menu is filtered by the person's capabilities", () => {
  const layout = read("frontend/apps/main/app/admin/layout.tsx");
  assert.match(layout, /staff_my_capabilities/);
  assert.match(layout, /filterNavigationByCapabilities\(staffNavigation\(/);
  assert.doesNotMatch(read("frontend/apps/admin/app/layout.tsx"), /navigation = allNavItems/, "no full list when capabilities are unknown");
});

test("the database migration makes the roles work as described", () => {
  const sql = read("backend/supabase/migrations/20261226090000_staff_roles_work_as_described.sql");
  assert.match(sql, /rc\.capability = p_capability or rc\.capability = 'admin\.access'/, "admin.access counts as every capability");
  assert.match(sql, /p_capability <> 'staff\.roles\.manage'\s+and exists/, "staff.roles.manage stays owner only");
  assert.match(sql, /create or replace function public\.staff_full_admin\(\)/);
  for (const fn of ["admin_member_list", "admin_member_message", "admin_audit_feed", "ai_admin_save", "maintenance_set", "admin_email_overview"]) assert.match(sql, new RegExp(`'${fn}'`), fn);
  for (const fn of ["admin_member_delete", "staff_member_elevate", "staff_role_save", "admin_danger_wipe_content"]) assert.doesNotMatch(sql, new RegExp(`'${fn}'`), `${fn} stays owner only`);
  assert.match(sql, /public\.has_capability\('moderation\.review'\)/, "the Support role works the support desk");
});

test("the app shows the admin switch as soon as someone is made staff", () => {
  const mode = read("frontend/apps/mobile/src/features/admin/mode.ts");
  assert.match(mode, /NO_ACCESS_RECHECK_MS = 60_000/);
  assert.match(mode, /if \(!options\?\.force && current\.userId === userId && fresh\)/, "a cached answer is reused only while fresh and not forced");
  const account = read("frontend/apps/mobile/app/account.tsx");
  assert.match(account, /useFocusEffect\(useCallback\(\(\) => \{\s*if \(userId\) void useAdminMode\.getState\(\)\.check\(userId, \{ force: true \}\);/);
  assert.match(read("frontend/apps/mobile/src/features/admin/launch.tsx"), /AppState\.addEventListener\("change"/);
  assert.match(read("frontend/apps/mobile/src/features/admin/ui.tsx"), /check\(userId, \{ force: access === "no" \}\)/, "admin screens ask again after a no");
});

test("the app's admin tools match the website menu", () => {
  const tools = read("frontend/apps/mobile/src/features/admin/tools.ts");
  const rows = [...tools.matchAll(/href: "([^"]+)"[^\n]*capability: (\[[^\]]*\]|"[^"]+")/g)];
  assert.ok(rows.length >= 15);
  for (const [, href, raw] of rows) {
    const listed = JSON.parse(raw.startsWith("[") ? raw : `[${raw}]`).sort();
    assert.deepEqual(listed, [...itemCapabilities[href]].sort(), href);
  }
  const home = read("frontend/apps/mobile/app/admin/index.tsx");
  assert.match(home, /adminToolsFor\(capabilities\)/);
  assert.doesNotMatch(home, /More tools on the website/, "every tool is built into the app");
  assert.match(home, /\{owner \? <Tile icon="id-card-outline" label="Staff"/, "staff roles stay with the owner");
});
