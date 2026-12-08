import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import assert from "node:assert/strict";

const mobileRoot = fileURLToPath(new URL("../apps/mobile/", import.meta.url));
const mobile = (p) => readFileSync(mobileRoot + p, "utf8");

test("sign-in reuses the existing Supabase auth project — no second database", () => {
  const queries = mobile("src/features/auth/queries.ts");
  assert.match(queries, /signInWithPassword/);
  assert.ok(!/SUPABASE_SERVICE_ROLE|service_role/.test(queries));
  assert.ok(!/createUser|admin\./.test(queries), "must not use privileged admin APIs client-side");
});

test("auth errors are friendly and never leak provider internals", () => {
  const queries = mobile("src/features/auth/queries.ts");
  assert.match(queries, /email_not_confirmed/);
  assert.match(queries, /429/);
  assert.ok(!queries.includes("error.message"), "raw provider error text must not reach the UI");
});

test("guests keep their intended destination across sign-in", () => {
  const intent = mobile("src/lib/auth-intent.ts");
  assert.match(intent, /setPendingIntent/);
  assert.match(intent, /router\.push\("\/auth\/sign-in"\)/);
  // Only safe in-app routes become intents
  assert.match(intent, /startsWith\("\/"\)/);
  assert.match(intent, /includes\(":\/\/"\)/);

  const store = mobile("src/stores/auth.ts");
  assert.match(store, /consumePendingIntent/);

  const screen = mobile("app/auth/sign-in.tsx");
  assert.match(screen, /consumePendingIntent\(\)/);
  assert.match(screen, /router\.replace\(intent\)/);
});

test("the sign-in screen follows the reference design in brand colours", () => {
  const screen = mobile("app/auth/sign-in.tsx");
  // Floating card on a soft gradient
  assert.match(screen, /LinearGradient/);
  assert.match(screen, /colors\.cloud/);
  assert.match(screen, /colors\.mist/);
  // Navy header band with welcome copy
  assert.match(screen, /colors\.navy/);
  assert.match(screen, /Welcome back/);
  // Rounded inputs with a password visibility toggle
  assert.match(screen, /secureTextEntry/);
  assert.match(screen, /Show password/);
  // Dark rounded submit button
  assert.match(screen, /colors\.ink/);
  assert.match(screen, /Sign in/);
  // Legal fine print with real website links + account-sharing note
  assert.match(screen, /\/terms/);
  assert.match(screen, /\/privacy/);
  assert.match(screen, /epelawa\.com/);
  // Guests are never trapped: a visible way back
  assert.match(screen, /Continue as a guest/);
});

test("password reset hands off to the website's verified flow — never a parallel one", () => {
  const screen = mobile("app/auth/forgot-password.tsx");
  assert.match(screen, /forgot-password/);
  assert.match(screen, /Linking\.openURL/);
  assert.ok(!/resetPasswordForEmail/.test(screen), "no parallel reset flow in the app");
});

test("auth screens exist and are wired for expo-router", () => {
  for (const p of ["app/auth/sign-in.tsx", "app/auth/forgot-password.tsx", "src/lib/auth-intent.ts"]) {
    assert.ok(existsSync(mobileRoot + p), `missing file ${p}`);
  }
  const intent = mobile("src/lib/auth-intent.ts");
  assert.match(intent, /useAuthGate/);
});

test("Google OAuth rejects incomplete callbacks and keeps failed exchanges retryable", () => {
  const google = mobile("src/features/auth/google.ts");
  assert.match(google, /if \(error\) throw new AppError/);
  assert.match(google, /if \(!code\) throw new AppError/);
  assert.match(google, /exchangeError[\s\S]*?usedCodes\.add\(code\)/);
  assert.match(google, /Platform\.OS === "android"/);
  // Android never opens a browser (turn 115); only iOS without a native client uses Apple's sign-in sheet.
  assert.match(google, /\/\/ iOS without a native client yet: Apple's in-app sign-in sheet\.\s*return signInWithGoogleInBrowser\(\);/);
  assert.match(google, /waitForSession\(/);
  const callback = mobile("app/auth/callback.tsx");
  assert.match(callback, /if \(!success\) throw/);
  // Turn 120 §1: a finished Google sign-in closes every auth card and lands on Home.
  assert.match(callback, /finishSocialSignIn\(\);/);
});
