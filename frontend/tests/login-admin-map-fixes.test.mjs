import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { checkAdminAccessForToken, getAdminAccessForToken } from "../apps/admin/lib/supabase-access.ts";
import { searchAreas as appSearchAreas, AREAS } from "../apps/mobile/src/features/map-ai/areas.ts";
import { searchAreas as webSearchAreas } from "../apps/main/lib/map-location.ts";

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");

test("registered members sign in with the password they chose: the bound hash is applied, not silently dropped", () => {
  const service = read("frontend/apps/main/lib/auth-email/service.ts");
  const confirm = service.slice(service.indexOf("export async function markConfirmed("), service.indexOf("/**", service.indexOf("export async function markConfirmed(")));
  // Applied before the email is confirmed; a failure leaves the account unconfirmed (try again).
  assert.ok(confirm.indexOf("auth_signup_password_apply") < confirm.indexOf("email_confirm: true"));
  assert.match(confirm, /if \(error \|\| data !== true\) return false;/);
  assert.doesNotMatch(confirm, /(?<![_a-z])password_hash:/, "admin update ignores password_hash, so it is never relied on");
  const sql = read("backend/supabase/migrations/20270204090000_signup_password_apply.sql");
  assert.match(sql, /security definer\nset search_path = ''/);
  assert.match(sql, /t\.consumed_at is not null and t\.consumed_at > now\(\) - interval '1 hour'/);
  // The one-time repair skips anyone who signed in or changed their password since.
  assert.match(sql, /and u\.last_sign_in_at is null/);
  assert.match(sql, /r\.purpose = 'reset' and r\.consumed_at > s\.consumed_at/);
});

test("password fields never auto-capitalise or auto-correct, shown or hidden", () => {
  const field = read("frontend/apps/mobile/src/components/ui/text-field.tsx");
  assert.match(field, /rest\.secureTextEntry !== undefined/);
  assert.match(field, /\{ autoCapitalize: "none", autoCorrect: false, spellCheck: false \}/);
  // Defaults go before {...rest}, so a caller can still choose otherwise on purpose.
  assert.ok(field.indexOf("{...passwordDefaults}") < field.indexOf("{...rest}"));
});

test("admin access: a Supabase hiccup is retried and reported as unavailable, never as 'no admin access'", async () => {
  const previousFetch = globalThis.fetch;
  const previousUrl = process.env.SUPABASE_URL;
  const previousKey = process.env.SUPABASE_PUBLISHABLE_KEY;
  process.env.SUPABASE_URL = "https://unit.example.invalid";
  process.env.SUPABASE_PUBLISHABLE_KEY = "sb_publishable_test_only";
  let failures = 0;
  let mode = "flaky";
  const calls = [];
  globalThis.fetch = async (input, init) => {
    const url = new URL(new Request(input, init).url);
    calls.push(url.pathname);
    if (mode === "down") throw new Error("network");
    if (mode === "busy") return new Response("{}", { status: 503 });
    if (mode === "signed-out" && url.pathname === "/auth/v1/user") return new Response("{}", { status: 401 });
    if (mode === "flaky" && failures < 1) { failures += 1; throw new Error("timeout"); }
    let body;
    if (url.pathname === "/auth/v1/user") body = { id: "owner-a", email_confirmed_at: "2026-01-01T00:00:00Z" };
    else if (url.pathname === "/rest/v1/staff_profiles") body = [{ user_id: "owner-a", is_active: true }];
    else if (url.pathname === "/rest/v1/rpc/has_capability") body = true;
    else body = [];
    return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
  };
  try {
    // One failed request, then the retry lets the owner in.
    assert.deepEqual(await checkAdminAccessForToken("t"), { allowed: true, userId: "owner-a", unavailable: false, signedOut: false });
    mode = "down";
    assert.deepEqual(await checkAdminAccessForToken("t"), { allowed: false, userId: null, unavailable: true, signedOut: false });
    mode = "busy";
    assert.equal((await checkAdminAccessForToken("t")).unavailable, true, "5xx is a hiccup, not a no");
    mode = "signed-out";
    assert.deepEqual(await checkAdminAccessForToken("t"), { allowed: false, userId: null, unavailable: false, signedOut: true });
    // The single-try yes/no wrapper keeps its old shape.
    mode = "ok";
    assert.deepEqual(await getAdminAccessForToken("t"), { allowed: true, userId: "owner-a" });
  } finally {
    globalThis.fetch = previousFetch;
    if (previousUrl === undefined) delete process.env.SUPABASE_URL; else process.env.SUPABASE_URL = previousUrl;
    if (previousKey === undefined) delete process.env.SUPABASE_PUBLISHABLE_KEY; else process.env.SUPABASE_PUBLISHABLE_KEY = previousKey;
  }
  const route = read("frontend/apps/main/app/api/mobile/admin/route.ts");
  assert.match(route, /if \(access\.unavailable\) return reply\(503,/);
  assert.match(route, /if \(access\.signedOut\) return reply\(401,/);
});

test("map area picker: Imokun and the other Epe areas are all offered, not just the first ten", () => {
  const epe = AREAS.filter((area) => area.context === "Epe Division, Lagos").map((area) => area.name);
  for (const name of ["Imokun", "Lagos Road", "Popo-Obadore", "Ajegunle", "Ogunmodi", "Epe T-Junction", "Epe Marina", "Oluwo Fish Market", "Orugbo-Ido", "Abule Panshire"]) {
    assert.ok(epe.includes(name), `${name} is in the Epe Division list`);
  }
  assert.equal(new Set(epe.map((name) => name.toLowerCase())).size, epe.length, "no duplicate area names");
  assert.equal(appSearchAreas("imok")[0]?.name, "Imokun");
  assert.equal(appSearchAreas("lagos road")[0]?.name, "Lagos Road");
  // Website and app answer the same for the new names.
  for (const typed of ["imokun", "popo", "oluwo", "t-junction"]) {
    assert.deepEqual(appSearchAreas(typed).map((a) => a.name), webSearchAreas(typed).map((a) => a.name), typed);
  }
  const screen = read("frontend/apps/mobile/app/map-ai/index.tsx");
  assert.match(screen, /const areas = searchAreas\(areaQuery, areaQuery\.trim\(\) \? 40 : AREA_PICKER_ALL\);/);
  assert.ok(appSearchAreas("", 1000).some((area) => area.name === "Imokun"), "the empty picker lists Imokun");
});

test("map: the question box floats above the keyboard, and sheets stay on screen while typing", () => {
  const screen = read("frontend/apps/mobile/app/map-ai/index.tsx");
  assert.doesNotMatch(screen, /KeyboardAvoidingView/);
  assert.match(screen, /const keyboard = useKeyboardInset\(rootRef\);/);
  assert.match(screen, /<View ref=\{rootRef\} style=\{styles\.screen\}>/);
  assert.match(screen, /maxHeight: Math\.max\(MIN_SHEET_WITH_KEYBOARD, snaps\.max - keyboardHeight\), bottom: keyboard\.inset/);
  const sheet = read("frontend/apps/mobile/src/components/ui/sheet.tsx");
  assert.match(sheet, /keyboard \? \{ maxHeight: Math\.max\(200, windowHeight - keyboard - insets\.top - spacing\.md\) \} : null/);
});
