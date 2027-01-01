import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");

test("signup credentials are bound to their own challenge and set only after the email is proven", () => {
  const sql = read("backend/supabase/migrations/20270114093000_signup_attempt_binding.sql");
  // Write-once binding on the issued row; consumption returns that row's credentials only.
  assert.match(sql, /attempt_password_hash is null;\n  return found;/);
  assert.match(sql, /extensions\.crypt\(p_password, extensions\.gen_salt\('bf', 10\)\)/);
  assert.match(sql, /'password_hash', v_row\.attempt_password_hash/);
  assert.match(sql, /returning user_id, email, attempt_password_hash, attempt_meta/);
  assert.doesNotMatch(sql, /grant execute on function public\.auth_signup_attempt_stage[^;]*authenticated/);
  for (const file of ["frontend/apps/main/app/auth/actions.ts", "frontend/apps/main/app/api/auth/mobile/route.ts"]) {
    const source = read(file);
    // A retry never touches the unconfirmed account's password before the new challenge is used.
    assert.doesNotMatch(source, /updateUserById\(userId, \{ password/, file);
    assert.doesNotMatch(source, /createUser\(\{ email, password/, file);
    assert.match(source, /sendSignupVerification\(db, \{ id: userId, email, name: displayName \}, \{\}, \{ password, handle, displayName \}\)/, file);
  }
  const service = read("frontend/apps/main/lib/auth-email/service.ts");
  assert.match(service, /auth_signup_attempt_stage/);
  assert.match(service, /auth_signup_attempt_carry/);
  // Supabase Auth's admin update ignores password_hash, so the hash is applied by a
  // service-role function that only accepts the hash of this account's used challenge.
  assert.doesNotMatch(service, /(?<![_a-z])password_hash: attempt\.passwordHash/);
  assert.match(service, /db\.rpc\("auth_signup_password_apply", \{ p_user_id: userId, p_password_hash: attempt\.passwordHash \}\)/);
  const apply = read("backend/supabase/migrations/20270204090000_signup_password_apply.sql");
  assert.match(apply, /and t\.attempt_password_hash = p_password_hash/);
  assert.match(apply, /revoke all on function public\.auth_signup_password_apply\(uuid, text\) from public, anon, authenticated;/);
  assert.match(apply, /grant execute on function public\.auth_signup_password_apply\(uuid, text\) to service_role;/);
});

test("newsroom bulk publish executes exactly the confirmed ids and revisions", async () => {
  const { parseBulkTargets, bulkPublishToken } = await import("../apps/admin/lib/bulk-publish.ts");
  const a = "11111111-1111-4111-8111-111111111111";
  const v = "22222222-2222-4222-8222-222222222222";
  assert.deepEqual(parseBulkTargets([bulkPublishToken(a, 3, v), bulkPublishToken(a, 4, v), "junk", `${a}@0@${v}`, `${a}@1@${v}@x`]), [{ id: a, revision: 3, versionId: v }]);
  const actions = read("frontend/apps/admin/lib/actions.ts");
  assert.match(actions, /parseBulkTargets\(formData\.getAll\("target"\)\)/);
  assert.match(actions, /article\.revision === target\.revision/);
  assert.doesNotMatch(actions.slice(actions.indexOf("export async function publishAllDrafts")), /\.limit\(500\)/);
  const page = read("frontend/apps/admin/app/(protected)/newsroom/page.tsx");
  assert.match(page, /name="target" value=\{bulkPublishToken\(/);
});

test("avatars are server-owned: profiles point only at, and the server deletes only, the member's own uploads", () => {
  const sql = read("backend/supabase/migrations/20270114094000_member_avatar_ownership.sql");
  assert.match(sql, /revoke all on public\.member_avatar_objects from public, anon, authenticated/);
  assert.match(sql, /before insert or update of avatar_key on public\.profiles/);
  assert.match(sql, /select o\.user_id into v_owner from public\.member_avatar_objects o where o\.key = new\.avatar_key/);
  assert.match(sql, /if v_owner is distinct from new\.user_id then\s+raise exception using errcode = '42501', message = 'avatar_not_owned'/);
  // Claim-on-first-use only for fresh, unregistered upload keys (the deployed uploader shape).
  assert.match(sql, /\^media\/avatars\/\[0-9\]\{4\}\//);
  const helper = read("frontend/apps/main/lib/avatar-ownership.ts");
  assert.match(helper, /user_id !== userId\) return false/);
  assert.doesNotMatch(read("frontend/apps/main/app/api/auth/mobile/route.ts"), /deleteMediaObject\(avatarKey\)/);
  const avatar = read("frontend/apps/main/app/api/mobile/profile/avatar/route.ts");
  assert.doesNotMatch(avatar, /deleteMediaObject\(previous\)/);
  assert.match(avatar, /registerAvatar\(userId, stored\.key\)/);
  assert.match(read("frontend/apps/main/app/dashboard/actions.ts"), /registerAvatar\(user\.id, stored\.key\)/);
});

const mobile = (path) => read(`frontend/apps/mobile/${path}`);

test("swipe navigation: sections in bar order, sub-tabs hand over at the ends, conflicts locked, settings per device", () => {
  const layout = mobile("app/(tabs)/_layout.tsx");
  const order = ["home", "news", "square", "itan", "discover", "radio", "me"].map((name) => layout.indexOf(`name="${name}"`));
  assert.ok(order.every((at) => at > 0), "all seven sections are pager screens");
  assert.deepEqual([...order].sort((a, b) => a - b), order, "sections follow the bar order");
  assert.match(layout, /from "expo-router\/js-top-tabs"/);
  assert.match(layout, /swipeEnabled: swipe/);
  assert.match(layout, /const swipe = enabled && free && !keyboard && !journey/);
  assert.match(layout, /animationEnabled: !reduce/);
  assert.match(layout, /name="home" options=\{\{ title: "Home", lazy: false \}\}/);

  const store = mobile("src/features/gestures/store.ts");
  assert.match(store, /GESTURE_DEFAULTS: GesturePrefs = \{ sections: true, subTabs: false, haptics: true \}/);
  assert.match(store, /const FILE = "gesture-prefs\.v3"/);
  assert.match(store, /export function useSectionSwipeLock/);
  assert.match(store, /if \(useGestures\.getState\(\)\.haptics\) haptic\.select\(\)/);

  const swipe = mobile("src/components/ui/sub-tab-swipe.tsx");
  assert.match(swipe, /SNAP_FRACTION = 0\.3/);
  assert.match(swipe, /\.failOffsetY\(\[-FAIL_Y, FAIL_Y\]\)/, "vertical gestures always scroll");
  assert.match(swipe, /hitSlop\(\{ left: -EDGE_MARGIN, right: -EDGE_MARGIN \}\)/, "the system back edge is left alone");
  assert.match(swipe, /goToNeighbourSection\(step\)/);
  assert.match(swipe, /Leave without saving\?/);
  assert.match(swipe, /!keyboard/);

  for (const screen of ["news", "itan", "discover"]) {
    assert.match(mobile(`app/(tabs)/${screen}/index.tsx`), /<SubTabSwipe section /, `${screen} sub-tabs swipe`);
  }
  assert.match(mobile("app/my-businesses.tsx"), /<SubTabSwipe index=\{tabIndex\} count=\{MY_LISTING_TABS\.length\}/);
  assert.match(mobile("app/notifications.tsx"), /<SubTabSwipe /);
  assert.match(mobile("app/admin/listings.tsx"), /useAdminSwipe\(\{\s+index: statusIndex/);
  assert.match(mobile("app/admin/radio.tsx"), /<Segmented swipe dirty=\{Boolean\(editing\)\}/);

  assert.match(mobile("src/features/listings/gallery.tsx"), /useSectionSwipeLock\("viewer", start !== null\)/);
  assert.match(mobile("src/features/map-ai/map-view.tsx"), /useSectionSwipeLock\("map"\)/);
  assert.match(mobile("src/features/live/live-player.tsx"), /onFullscreenEnter=\{\(\) => useGestures\.getState\(\)\.lock\("video"\)\}/);
  assert.match(mobile("src/components/content/sponsored-carousel.tsx"), /railTouch\(true\)/);
  assert.match(mobile("src/components/ui/scroll.tsx"), /railTouch\(true\)/);

  const account = mobile("app/account.tsx");
  for (const label of ["Swipe between sections", "Swipe between tabs inside sections", "Haptic feedback on swipe"]) assert.match(account, new RegExp(`label="${label}"`));
  assert.match(mobile("app/_layout.tsx"), /<GestureHandlerRootView style=\{styles\.flex\}>/);
  assert.match(mobile("src/components/ui/tab-bar.tsx"), /railTouch\(true\)/, "scrolling the bar owns its gesture without pulling the section pager");
});

test("admin mode opens for every admin account with no step-up (owner, 2026-12-15)", () => {
  const route = read("frontend/apps/main/app/api/mobile/admin/route.ts");
  assert.doesNotMatch(route, /checkStepUp|issueStepUp|staff-step-up|stepUpRequired/);
  assert.match(route, /const access = await checkAdminAccessForToken\(token\);/);
  // A Supabase hiccup is "try again", never "this account does not have admin access".
  assert.ok(route.indexOf("access.unavailable") < route.indexOf("does not have admin access"));
  // Older builds asking for a step-up get an instant yes and never show a prompt.
  assert.match(route, /if \(action === "admin\.step-up"\) \{\n    return reply\(200, \{ ok: true, stepUp:/);
  const ui = read("frontend/apps/mobile/src/features/admin/ui.tsx");
  assert.doesNotMatch(ui, /StepUpGate|confirmStepUp|Confirm it's you|12 hours/);
  const api = read("frontend/apps/mobile/src/features/admin/api.ts");
  assert.doesNotMatch(api, /stepUp|StepUp/);
});

test("sign-out detaches push with a release key, even offline or when the Expo token is slow", () => {
  const sql = read("backend/supabase/migrations/20270114096000_push_release_key.sql");
  assert.match(sql, /release_key_hash = encode\(sha256\(convert_to\(p_key, 'UTF8'\)\), 'hex'\)/);
  assert.match(sql, /and user_id is not null/);
  assert.match(read("frontend/apps/main/app/api/mobile/push/register/route.ts"), /return Response\.json\(\{ saved: true, releaseKey \}/);
  const service = read("frontend/apps/mobile/src/features/notifications/service.ts");
  assert.match(service, /const token = known\?\.token \?\? \(await expoPushToken\(\)\);/);
  assert.match(service, /await flushPendingReleases\(\);\s+await registerGuestDevice\(token, topics\);/);
  assert.match(read("frontend/apps/mobile/src/hooks/use-push-registration.ts"), /void flushPendingReleases\(\);/);
});

test("retired marketplace order functions are no longer callable and CI runs the staff smoke suite", () => {
  const sql = read("backend/supabase/migrations/20270114097000_revoke_retired_order_rpcs.sql");
  assert.match(sql, /revoke all on function public\.marketplace_order_request\(uuid, integer, text, text, text, text, text, text\) from public, anon, authenticated;/);
  assert.match(sql, /revoke all on function public\.order_advance\(uuid, text, text\) from public, anon, authenticated;/);
  const workflow = read(".github/workflows/browser-smoke.yml");
  assert.match(workflow, /run: pnpm test:admin-smoke/);
  assert.match(read("package.json"), /"test:admin-smoke": "playwright test --config=playwright\.admin-smoke\.config\.ts"/);
});
