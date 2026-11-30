import { test } from "node:test";
import assert from "node:assert/strict";
import { handleResendSignupVerification, handleVerifyEmailOtp, resendNoticeMessage } from "../apps/main/lib/auth-otp.ts";

function form(values) {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
}

function deps(overrides = {}) {
  const calls = { consume: [], confirm: [], session: [], resend: [] };
  return {
    calls,
    deps: {
      consume: async (email, code) => { calls.consume.push([email, code]); return overrides.consume ?? { status: "ok", userId: "u-1", email }; },
      confirm: async (id) => { calls.confirm.push(id); return overrides.confirm ?? true; },
      startSession: async (email) => { calls.session.push(email); return overrides.session ?? true; },
      resend: async (email) => { calls.resend.push(email); if (overrides.resendThrows) throw new Error("boom"); return overrides.resend ?? { status: "sent", retryAfter: 60 }; },
    },
  };
}

test("OTP rejects malformed email or code before contacting anything", async () => {
  const { calls, deps: d } = deps();
  const badEmail = await handleVerifyEmailOtp(form({ email: "not-an-email", token: "123456" }), d);
  const badToken = await handleVerifyEmailOtp(form({ email: "member@example.com", token: "12ab56" }), d);
  const eightDigits = await handleVerifyEmailOtp(form({ email: "member@example.com", token: "12345678" }), d);
  assert.equal(badEmail.status, "error");
  assert.equal(badToken.status, "error");
  assert.equal(eightDigits.status, "error");
  assert.equal(calls.consume.length, 0);
});

test("a valid code confirms the account, starts a session and returns only a fixed route", async () => {
  const { calls, deps: d } = deps();
  const outcome = await handleVerifyEmailOtp(form({ email: "Member@Example.com", token: "12 34 56" }), d);
  assert.deepEqual(outcome, { redirectTo: "/dashboard" });
  assert.deepEqual(calls.consume, [["member@example.com", "123456"]]);
  assert.deepEqual(calls.confirm, ["u-1"]);
  assert.deepEqual(calls.session, ["member@example.com"]);
});

test("a confirmed account without a session falls back to sign-in, never an open redirect", async () => {
  const { deps: d } = deps({ session: false });
  assert.deepEqual(await handleVerifyEmailOtp(form({ email: "member@example.com", token: "123456" }), d), { redirectTo: "/login?verified=1" });
});

test("wrong, expired and locked codes never redirect, never confirm, and never echo the code", async () => {
  for (const consume of [{ status: "invalid", remaining: 3 }, { status: "expired" }, { status: "locked" }, { status: "unavailable" }]) {
    const { calls, deps: d } = deps({ consume });
    const outcome = await handleVerifyEmailOtp(form({ email: "member@example.com", token: "654321" }), d);
    assert.equal(outcome.status, "error");
    assert.ok(!("redirectTo" in outcome));
    assert.equal(calls.confirm.length, 0);
    assert.doesNotMatch(JSON.stringify(outcome), /654321/);
  }
  const { deps: d } = deps({ consume: { status: "invalid", remaining: 1 } });
  assert.match((await handleVerifyEmailOtp(form({ email: "member@example.com", token: "654321" }), d)).message, /1 try left/);
});

test("resend looks identical whether or not an account is waiting (no enumeration)", async () => {
  const sent = await handleResendSignupVerification(form({ email: "member@example.com" }), deps({ resend: { status: "sent" } }).deps);
  const skipped = await handleResendSignupVerification(form({ email: "nobody@example.com" }), deps({ resend: { status: "skipped" } }).deps);
  assert.equal(sent.message, resendNoticeMessage);
  assert.equal(skipped.message, resendNoticeMessage);
  assert.equal(sent.resendIn, skipped.resendIn);
  assert.equal(sent.status, skipped.status);
});

test("resend cooldown, limits and failures are reported honestly without claiming delivery", async () => {
  const cooldown = await handleResendSignupVerification(form({ email: "member@example.com" }), deps({ resend: { status: "cooldown", retryAfter: 42 } }).deps);
  assert.equal(cooldown.resendIn, 42);
  assert.match(cooldown.message, /42 seconds/);
  const limited = await handleResendSignupVerification(form({ email: "member@example.com" }), deps({ resend: { status: "limited", retryAfter: 3600 } }).deps);
  assert.equal(limited.status, "error");
  const failed = await handleResendSignupVerification(form({ email: "member@example.com" }), deps({ resend: { status: "failed" } }).deps);
  assert.equal(failed.status, "error");
  assert.doesNotMatch(failed.message, /on its way|sent/i);
  const thrown = await handleResendSignupVerification(form({ email: "member@example.com" }), deps({ resendThrows: true }).deps);
  assert.equal(thrown.status, "error");
});

test("the verify form's resend intent goes to resend, not to code checking", async () => {
  const { calls, deps: d } = deps();
  const outcome = await handleVerifyEmailOtp(form({ email: "member@example.com", intent: "resend" }), d);
  assert.equal(outcome.status, "notice");
  assert.equal(calls.consume.length, 0);
  assert.deepEqual(calls.resend, ["member@example.com"]);
});
