import { readFileSync, existsSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import assert from "node:assert/strict";

const repoRoot = fileURLToPath(new URL("../../", import.meta.url));
const read = (p) => readFileSync(repoRoot + p, "utf8");
const mobileRoot = "frontend/apps/mobile/";
const migration = "backend/supabase/migrations/20261210100000_mobile_devices.sql";

test("mobile_devices migration exists and is owner-only under RLS", () => {
  assert.ok(existsSync(repoRoot + migration), "the mobile_devices migration file must exist");
  const sql = read(migration);
  assert.match(sql, /create table if not exists public\.mobile_devices/);
  assert.match(sql, /references public\.profiles\(user_id\) on delete cascade/);
  assert.match(sql, /expo_push_token text not null unique/);
  assert.match(sql, /mobile_devices_token_shape/);
  assert.ok(!/references auth\.users/.test(sql), "member-owned tables reference public.profiles like the rest of the schema");
  assert.match(sql, /enable row level security/);
  assert.match(sql, /revoke all on table public\.mobile_devices from public, anon, authenticated/);
  assert.match(sql, /grant select, insert, update, delete on table public\.mobile_devices to authenticated/);
  assert.match(sql, /for select to authenticated[\s\S]*?using \(user_id = \(select auth\.uid\(\)\)\)/);
  assert.match(sql, /for insert to authenticated[\s\S]*?public\.is_member_active\(\)/);
  assert.match(sql, /execute function public\.set_updated_at\(\)/);
  // Tokens are capability URLs: no anon reads, ever.
  const grantLines = sql.match(/grant .+ on table public\.mobile_devices to [a-z_, ]+;/g) ?? [];
  assert.ok(grantLines.length >= 1);
  for (const line of grantLines) assert.match(line, /to authenticated;$/, "mobile_devices grants go to authenticated only");
});

test("the mobile_push_register rate scope is added to both allowlists", () => {
  const sql = read(migration);
  const functionList = sql.match(/p_scope not in \(([\s\S]*?)\)\n/)?.[1] ?? "";
  const checkList = sql.match(/form_rate_buckets_scope_check check \(scope = any \(array\[([\s\S]*?)\]\)\)/)?.[1] ?? "";
  assert.match(functionList, /mobile_push_register/);
  assert.match(checkList, /mobile_push_register/);
  // Keep the two lists identical (20261128010000_form_rate_scope_repair.sql).
  const normalise = (list) => list.match(/'[a-z_]+'/g)?.sort().join(",") ?? "";
  assert.equal(normalise(functionList), normalise(checkList));
  // The throttle itself stays service_role-only (20261203150000_form_rate_limit_acl_restore.sql).
  assert.match(sql, /revoke all on function public\.form_rate_limit[\s\S]*?from public, anon, authenticated/);
  const throttleGrants = sql.match(/grant execute on function public\.form_rate_limit.*;/g) ?? [];
  assert.deepEqual(throttleGrants, ["grant execute on function public.form_rate_limit(text,text,integer,integer) to service_role;"]);
});

test("the registration route is authenticated, RLS-first and never privileged", () => {
  const route = read("frontend/apps/main/app/api/mobile/push/register/route.ts");
  assert.match(route, /authorization/i);
  assert.match(route, /auth\.getUser\(jwt\)/);
  assert.match(route, /memberClient\(jwt\)/);
  assert.match(route, /from\("mobile_devices"\)/);
  assert.ok(!/SUPABASE_SERVICE_ROLE|service_role|formAdminClient/.test(route), "device rows are written through the member's own JWT, never the service role");
  assert.match(route, /mobile_push_register/);
  assert.match(route, /no-store/);
  assert.match(route, /ExponentPushToken/);
  assert.match(route, /export async function DELETE/);
});

test("the mobile app asks only when a person presses, and registers only when permitted", () => {
  const service = read(mobileRoot + "src/features/notifications/service.ts");
  assert.match(service, /getPermissionsAsync/);
  assert.match(service, /requestPermissionsAsync/);
  assert.match(service, /Bearer \$\{session\.access_token\}/);
  assert.ok(!/admin\.|SUPABASE_SERVICE_ROLE/.test(service), "no privileged APIs from the app");
  assert.match(service, /siteUrl/);

  const hook = read(mobileRoot + "src/hooks/use-push-registration.ts");
  assert.match(hook, /registerIfPermitted/);
  assert.ok(!/requestPermissionsAsync/.test(hook), "startup must never raise a permission prompt");
  assert.match(hook, /resolveDeepLink/);
});

test("the deep-link allowlist only points at routes that really exist", () => {
  const links = read(mobileRoot + "src/lib/deep-links.ts");
  const targets = [...links.matchAll(/"?\w+"?: "(\/[^"]+)"/g)].map((m) => m[1]);
  assert.ok(targets.length >= 8, "the allowlist covers the shipped screens");
  for (const target of targets) {
    const tab = target.includes("(tabs)/");
    const cleaned = target.replace("(tabs)/", "").replace(/^\//, "");
    const candidates = [
      `${mobileRoot}app/${cleaned}.tsx`,
      `${mobileRoot}app/${cleaned}/index.tsx`,
      `${mobileRoot}app/${cleaned}/[slug].tsx`,
      ...(tab ? [`${mobileRoot}app/(tabs)/${cleaned}/index.tsx`] : []),
    ];
    // A directory whose only screen is one dynamic segment (chat-join/[code].tsx) also counts.
    const dir = repoRoot + `${mobileRoot}app/${cleaned}`;
    const dynamic = existsSync(dir) && readdirSync(dir).some((f) => /^\[[a-z]+\]\.tsx$/.test(f));
    assert.ok(
      dynamic || candidates.some((p) => existsSync(repoRoot + p)),
      `allowlisted route ${target} must match a real file under app/`
    );
  }
  // Stale aliases that never existed must not creep back.
  assert.ok(!/\/people|\/businesses|\/square\/thread/.test(links));
});
