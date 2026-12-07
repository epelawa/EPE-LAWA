import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import assert from "node:assert/strict";

const mobileRoot = fileURLToPath(new URL("../apps/mobile/", import.meta.url));
const mainRoot = fileURLToPath(new URL("../apps/main/", import.meta.url));
const mobile = (p) => readFileSync(mobileRoot + p, "utf8");
const main = (p) => readFileSync(mainRoot + p, "utf8");

test("the mobile endpoint reuses the website's signup pipeline, not a parallel one", () => {
  const route = main("app/api/auth/mobile/route.ts");
  const actions = main("app/auth/actions.ts");
  // Same email service: verification codes come from the one pipeline.
  for (const helper of ["authAdmin", "lookupAccount", "consumeSignupCode", "markConfirmed", "sendSignupVerification"]) {
    assert.ok(route.includes(helper), `route missing shared helper ${helper}`);
    assert.ok(actions.includes(helper), `website actions missing helper ${helper}`);
  }
  // Same rate-limit bucket as the website's own signup.
  assert.match(route, /formRateAllowance\("auth_signup"\)/);
  assert.match(actions, /formRateAllowance\("auth_signup"\)/);
  // Same validation policies.
  assert.match(route, /passwordProblem/);
  assert.match(route, /nameProblem/);
  assert.match(route, /member_handle_availability/);
});

test("the endpoint only serves the sanctioned app and never leaks privileged keys", () => {
  const route = main("app/api/auth/mobile/route.ts");
  assert.match(route, /x-epelawa-app/);
  assert.match(route, /"cookie"\) === null/);
  assert.match(route, /"sec-fetch-site"\) === null/);
  assert.ok(!/SERVICE_ROLE|serviceRoleKey|process\.env\.SUPABASE_SERVICE/.test(route));
  // The admin API is used server-side only, exactly like the website.
  assert.match(route, /auth\.admin\.createUser/);
});

test("an existing confirmed account is never re-registered", () => {
  const route = main("app/api/auth/mobile/route.ts");
  assert.match(route, /existing\?\.confirmed/);
  assert.match(route, /Sign in instead/);
});

test("verification maps every code outcome to an honest message", () => {
  const route = main("app/api/auth/mobile/route.ts");
  for (const outcome of ["expired", "locked", "unavailable"]) {
    assert.ok(route.includes(`"${outcome}"`) || route.includes(outcome), `missing outcome ${outcome}`);
  }
  // The invalid branch is handled with its remaining-tries count.
  assert.match(route, /result\.status !== "ok"/);
  assert.match(route, /result\.remaining/);
  assert.match(route, /markConfirmed\(db, result\.userId, result\.attempt\)/);
});

test("the app signs in on-device after verification and bootstraps the profile through the website's RPC", () => {
  const register = mobile("src/features/auth/register.ts");
  assert.match(register, /signInWithPassword/);
  assert.match(register, /bootstrap_verified_member_profile/);
  assert.match(register, /x-epelawa-app/);
  // No privileged credentials and no second database.
  assert.ok(!/SERVICE_ROLE|service_role/.test(register));
});

test("the sign-up screen is guest-friendly, honest about verification, and linked from sign-in", () => {
  const screen = mobile("app/auth/sign-up.tsx");
  assert.match(screen, /step === "details" \? "Join EPE LAWA" : "Check your email"/);
  assert.match(screen, /verifyCode/);
  assert.match(screen, /signInAfterVerification/);
  // Intent preserved: after verification the member returns to what they were doing.
  assert.match(screen, /consumePendingIntent/);

  const signIn = mobile("app/auth/sign-in.tsx");
  assert.match(signIn, /\/auth\/sign-up/);
});

test("no secrets or env files are introduced anywhere in the mobile app", () => {
  const register = mobile("src/features/auth/register.ts");
  const supabase = mobile("src/lib/supabase.ts");
  assert.ok(!/sk_live|BEGIN (RSA|EC) PRIVATE KEY/.test(register + supabase));
  assert.match(supabase, /EXPO_PUBLIC_SUPABASE_ANON_KEY/);
});
