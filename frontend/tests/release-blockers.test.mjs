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
  assert.match(service, /password_hash: attempt\.passwordHash/);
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
  assert.match(sql, /o\.key = new\.avatar_key and o\.user_id = new\.user_id/);
  const helper = read("frontend/apps/main/lib/avatar-ownership.ts");
  assert.match(helper, /user_id !== userId\) return false/);
  assert.doesNotMatch(read("frontend/apps/main/app/api/auth/mobile/route.ts"), /deleteMediaObject\(avatarKey\)/);
  const avatar = read("frontend/apps/main/app/api/mobile/profile/avatar/route.ts");
  assert.doesNotMatch(avatar, /deleteMediaObject\(previous\)/);
  assert.match(avatar, /registerAvatar\(userId, stored\.key\)/);
  assert.match(read("frontend/apps/main/app/dashboard/actions.ts"), /registerAvatar\(user\.id, stored\.key\)/);
});
