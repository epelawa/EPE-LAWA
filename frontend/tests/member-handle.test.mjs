import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { availabilityFromRpc, isValidHandle, normalizeHandle } from "../apps/main/lib/member-handle.ts";
import { decideMemberEntry } from "../apps/main/lib/member-entry.ts";
const root = new URL("../apps/main/app/", import.meta.url);
test("handle normalization, syntax and reserved names are enforced", () => {
  assert.equal(normalizeHandle("  Epe_Fan  "), "epe_fan");
  assert.equal(isValidHandle("epe_fan"), true);
  assert.equal(isValidHandle("ab"), false);
  assert.equal(isValidHandle("bad-handle"), false);
  assert.equal(isValidHandle("admin"), false);
  assert.equal(isValidHandle("support"), false);
});
test("availability exposes only available, taken or unavailable", () => {
  assert.equal(availabilityFromRpc("available"), "available");
  assert.equal(availabilityFromRpc("taken"), "taken");
  for (const value of [null, false, "user-id", "email@example.com", "error"]) assert.equal(availabilityFromRpc(value), "unavailable");
});
test("server checks at Continue and rechecks before signup; schema failures fail closed", async () => {
  const actions = await readFile(new URL("auth/actions.ts", root), "utf8");
  const forms = await readFile(new URL("auth/auth-forms.tsx", root), "utf8");
  assert.match(actions, /member_handle_availability/);
  assert.match(actions, /availability !== "available"/);
  assert.match(actions, /isValidHandle\(handle\)/);
  assert.match(forms, /verifyHandleBeforeContinue\(values\.handle\)/);
  assert.match(forms, /result === "taken"/);
  assert.match(forms, /result === "taken" \?/);
});
test("profile completion requires verified email and uses scoped bootstrap RPC only", async () => {
  const dashboard = await readFile(new URL("dashboard/page.tsx", root), "utf8");
  const entry = await readFile(new URL("../apps/main/lib/member-entry.ts", import.meta.url), "utf8");
  assert.match(dashboard, /email_confirmed_at/);
  assert.match(dashboard, /rpc\("bootstrap_verified_member_profile"\)/);
  assert.doesNotMatch(dashboard, /from\("profiles"\)\.insert/);
  assert.match(dashboard, /created === true/);
  assert.match(dashboard, /Profile setup needs attention/);
  assert.match(entry, /if \(!input\.emailConfirmed\) return \{ kind: "unverified" \}/);
});

test("a verified provider user with no display name is sent to editable profile completion", () => {
  const decision = decideMemberEntry({
    emailConfirmed: true,
    profile: null,
    bootstrap: "failed",
    displayName: "",
    rawHandle: "",
    rawHandleValid: false,
    handleAvailability: "unavailable",
  });
  assert.equal(decision.kind, "needs-handle");
});

test("Google OAuth uses Supabase and carries a safe destination through profile onboarding", async () => {
  const actions = await readFile(new URL("auth/actions.ts", root), "utf8");
  const forms = await readFile(new URL("auth/auth-forms.tsx", root), "utf8");
  const completion = await readFile(new URL("dashboard/handle-completion-form.tsx", root), "utf8");
  assert.match(actions, /signInWithOAuth\(\{[\s\S]*?provider: "google"/);
  assert.match(actions, /safeAuthNext\(field\(data, "next"\) \|\| null\)/);
  assert.match(actions, /redirectTo: authCallbackUrl\(dashboardDestination\)/);
  assert.match(forms, /formAction=\{signInWithGoogle\}/);
  assert.match(forms, /Continue with Google/);
  assert.match(completion, /name="displayName"/);
  assert.match(completion, /name="handle"/);
  assert.match(actions, /data: \{ handle, display_name: displayName \}/);
  assert.doesNotMatch(actions, /client_secret|GOCSPX/i);
});
test("bootstrap handles duplicate races with unique constraint and audits only insert", async () => {
  const migration = await readFile(new URL("../../backend/supabase/migrations/20261114190000_member_handle_and_verified_bootstrap.sql", import.meta.url), "utf8");
  assert.match(migration, /on conflict \(user_id\) do nothing/);
  assert.match(migration, /exception when unique_violation/);
  assert.match(migration, /if v_inserted = 1 then[\s\S]*?audit_event/);
  assert.match(migration, /jsonb_build_object\('source', 'verified_auth_bootstrap'\)/);
  assert.doesNotMatch(migration, /jsonb_build_object\([^)]*(?:email|handle|display_name)/i);
});
test("recovery preserves exact anti-enumeration title, body and progress label", async () => {
  const actions = await readFile(new URL("auth/actions.ts", root), "utf8");
  const forms = await readFile(new URL("auth/auth-forms.tsx", root), "utf8");
  assert.match(forms, /title="Check your inbox"/);
  assert.match(forms, /progress="Step 2 of 2 · Recovery request"/);
  // One answer whether or not the address has an account (no enumeration).
  assert.match(actions, /If an account uses \$\{email\}, we’ve emailed it a reset link\. The link works once and expires in 30 minutes — check your spam folder too\./);
  assert.match(actions, /if \(account\) await sendPasswordReset\(db, \{ id: account\.id, email, name: account\.displayName \}\);\n    return notice;/);
});

test("completion UI offers recovery only for verified missing profiles with a correctable handle", async () => {
  const dashboard = await readFile(new URL("dashboard/page.tsx", root), "utf8");
  const entry = await readFile(new URL("../apps/main/lib/member-entry.ts", import.meta.url), "utf8");
  assert.match(dashboard, /if \(!profile\)/);
  assert.match(dashboard, /render|<HandleCompletionForm/);
  assert.match(entry, /if \(input\.rawHandleValid && input\.handleAvailability === "unavailable"\) return \{ kind: "setup-error" \}/);
  assert.match(entry, /if \(!displayNameValid \|\| !input\.rawHandleValid \|\| input\.handleAvailability === "taken"\)/);
  assert.match(dashboard, /if \(profile\.deleted_at\) redirect\("\/login"\)/);
  assert.match(dashboard, /checkHandleAvailability\(metadataHandle\)/);
});

test("completion action reauthenticates, checks DB availability, and mutates only user-selected handle", async () => {
  const actions = await readFile(new URL("auth/actions.ts", root), "utf8");
  const start = actions.indexOf("export async function completeVerifiedMemberHandle");
  const end = actions.indexOf("export async function signIn", start);
  const action = actions.slice(start, end);
  assert.match(action, /supabase\.auth\.getUser\(\)/);
  assert.match(action, /!user\.email_confirmed_at/);
  assert.match(action, /profiles"\)\.select/);
  assert.match(action, /existing\.deleted_at/);
  assert.match(action, /checkHandleAvailability\(handle\)/);
  assert.match(action, /availability !== "available"/);
  assert.match(action, /auth\.updateUser\(\{ data: \{ handle, display_name: displayName \} \}\)/);
  assert.match(action, /rpc\("bootstrap_verified_member_profile"\)/);
  assert.doesNotMatch(action, /email\s*:|password\s*:|role\s*:|is_verified\s*:/);
});
