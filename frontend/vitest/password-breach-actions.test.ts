import { beforeEach, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({
  breach: vi.fn(), rate: vi.fn(), client: vi.fn(), stateless: vi.fn(), admin: vi.fn(), lookup: vi.fn(), consume: vi.fn(),
  send: vi.fn(), update: vi.fn(), create: vi.fn(), getUser: vi.fn(), verify: vi.fn(), signOut: vi.fn(), rpc: vi.fn(), peek: vi.fn(), link: vi.fn(),
}));
vi.mock("../apps/main/lib/password-breach", () => ({ newPasswordBreachProblem: m.breach, PASSWORD_CHECK_UNAVAILABLE: "Check unavailable. No new password was saved." }));
vi.mock("../apps/main/lib/form-server", () => ({ formRateAllowance: m.rate, formRateMessage: async () => "Rate limited", formRateUnavailableMessage: async () => "Unavailable" }));
vi.mock("../apps/main/lib/supabase", () => ({ createClient: m.client, publicConfig: () => ({ url: "https://synthetic.invalid", key: "synthetic" }) }));
vi.mock("../apps/main/node_modules/@supabase/supabase-js", () => ({ createClient: m.stateless }));
vi.mock("next/headers", () => ({ cookies: vi.fn() }));
vi.mock("../apps/admin/lib/signin-throttle", () => ({
  admitSigninAttempt: vi.fn(), normaliseSigninEmail: (v: string) => v, recordSigninOutcome: async () => {},
  signinBusyMessage: "busy", signinLockExitAllowed: vi.fn(), signinLockedMessage: "locked",
}));
vi.mock("../apps/main/lib/auth-email/service", () => ({
  authAdmin: m.admin, lookupAccount: m.lookup, consumeResetCode: m.consume, sendSignupVerification: m.send,
  revokeSessions: async () => {}, sendPasswordChanged: async () => {}, peekLink: m.peek, consumeLink: m.link,
}));
import { signUp, updatePassword, completePasswordReset } from "../apps/main/app/auth/actions";
import { changeMemberPassword } from "../apps/main/app/dashboard/security-actions";
import { POST } from "../apps/main/app/api/auth/mobile/route";
const password = "Synthetic-choice-lagoon-7!";
const listed = "Listed password. Choose a unique one.";
const unavailable = "Check unavailable. No new password was saved.";
function form(values: Record<string, string>) { const f = new FormData(); for (const [k, v] of Object.entries(values)) f.set(k, v); return f; }
function mobile(intent: string, values: Record<string, string>) {
  return POST(new Request("https://synthetic.invalid/api/auth/mobile", { method: "POST", headers: { "x-epelawa-app": "mobile", authorization: `Bearer ${"x".repeat(30)}` }, body: JSON.stringify({ intent, ...values }) }));
}
const signup = { email: "member@example.invalid", password, handle: "local_reader", displayName: "Local Reader" };
beforeEach(() => {
  vi.clearAllMocks();
  m.breach.mockResolvedValue(listed);
  m.rate.mockResolvedValue(true);
  m.peek.mockResolvedValue("ok");
  m.getUser.mockResolvedValue({ data: { user: { id: "synthetic-user", email: signup.email, email_confirmed_at: "2026-11-26", user_metadata: {} } }, error: null });
  m.verify.mockResolvedValue({ data: {}, error: null });
  m.signOut.mockResolvedValue({ error: null });
  m.update.mockResolvedValue({ error: null });
  m.rpc.mockResolvedValue({ data: "available", error: null });
  const client = { rpc: m.rpc, auth: { getUser: m.getUser, signInWithPassword: m.verify, updateUser: m.update, signOut: m.signOut, admin: { createUser: m.create, updateUserById: m.update } } };
  m.client.mockResolvedValue(client);
  m.stateless.mockReturnValue(client);
  m.admin.mockReturnValue(client);
});
it.each([listed, unavailable])("web signup refuses before creating/staging/sending on %s", async (problem) => {
  m.breach.mockResolvedValue(problem);
  expect(await signUp({ status: "idle", message: "" }, form(signup))).toMatchObject({ status: "error", fieldErrors: { password: problem } });
  expect(m.lookup).not.toHaveBeenCalled(); expect(m.create).not.toHaveBeenCalled(); expect(m.send).not.toHaveBeenCalled();
});
it.each([listed, unavailable])("web reset refuses before update/session effects on %s", async (problem) => {
  m.breach.mockResolvedValue(problem);
  expect(await updatePassword({ status: "idle", message: "" }, form({ password }))).toMatchObject({ status: "error", message: problem });
  expect(m.update).not.toHaveBeenCalled(); expect(m.signOut).not.toHaveBeenCalled();
});
it("web change verifies the current password and refuses a listed new choice before update", async () => {
  expect(await changeMemberPassword({ status: "idle", message: "" }, form({ currentPassword: "Old-choice-8!", newPassword: password, confirmPassword: password }))).toMatchObject({ status: "error", message: listed });
  expect(m.verify).toHaveBeenCalled(); expect(m.update).not.toHaveBeenCalled();
});
it("web change proceeds on a completed not-listed check, but still needs the current password", async () => {
  m.breach.mockResolvedValue(null);
  const input = form({ currentPassword: "Old-choice-8!", newPassword: password, confirmPassword: password });
  expect(await changeMemberPassword({ status: "idle", message: "" }, input)).toMatchObject({ status: "success" });
  expect(m.update).toHaveBeenCalledWith({ password });
  vi.clearAllMocks(); m.verify.mockResolvedValue({ error: { code: "invalid_credentials" } });
  expect(await changeMemberPassword({ status: "idle", message: "" }, input)).toMatchObject({ status: "error" });
  expect(m.breach).not.toHaveBeenCalled(); expect(m.update).not.toHaveBeenCalled();
});
it.each([listed, unavailable])("mobile signup refuses before staging/sending and distinguishes outages: %s", async (problem) => {
  m.breach.mockResolvedValue(problem);
  const result = await mobile("signup", signup);
  expect(result.status).toBe(problem === unavailable ? 503 : 400);
  expect(await result.json()).toMatchObject({ error: problem, field: "password" });
  expect(m.lookup).not.toHaveBeenCalled(); expect(m.create).not.toHaveBeenCalled(); expect(m.send).not.toHaveBeenCalled();
});
it.each([listed, unavailable])("mobile reset refuses before spending a valid-shaped code: %s", async (problem) => {
  m.breach.mockResolvedValue(problem);
  const result = await mobile("reset_complete", { email: signup.email, token: "123456", password });
  expect(result.status).toBe(problem === unavailable ? 503 : 400);
  expect(m.consume).not.toHaveBeenCalled(); expect(m.update).not.toHaveBeenCalled();
});
it.each([listed, unavailable])("mobile authenticated change refuses before update: %s", async (problem) => {
  m.breach.mockResolvedValue(problem);
  const result = await mobile("change_password", { currentPassword: "Old-choice-8!", newPassword: password });
  expect(result.status).toBe(problem === unavailable ? 503 : 400);
  expect(await result.json()).toMatchObject({ error: problem, field: "newPassword" });
  expect(m.verify).toHaveBeenCalled(); expect(m.update).not.toHaveBeenCalled();
});
it("rate refusal, invalid password and unverified sessions never reach the range service", async () => {
  m.rate.mockResolvedValue(false);
  await signUp({ status: "idle", message: "" }, form(signup));
  expect(m.breach).not.toHaveBeenCalled();
  m.rate.mockResolvedValue(true);
  await mobile("reset_complete", { email: signup.email, token: "123456", password: "short" });
  expect(m.breach).not.toHaveBeenCalled();
  m.getUser.mockResolvedValue({ data: { user: null }, error: null });
  expect((await mobile("change_password", { currentPassword: "Old-choice-8!", newPassword: password })).status).toBe(401);
  expect(m.breach).not.toHaveBeenCalled();
});

it.each([["reset", listed], ["reset", unavailable], ["invite", listed], ["invite", unavailable]])("web %s link refuses before spending the link when %s", async (purpose, problem) => {
  m.breach.mockResolvedValue(problem);
  expect(await completePasswordReset({ status: "idle", message: "" }, form({ token: "synthetic-link", invite: purpose === "invite" ? "1" : "0", password, confirm: password }))).toMatchObject({ status: "error", fieldErrors: { password: problem } });
  expect(m.peek).toHaveBeenCalled(); expect(m.link).not.toHaveBeenCalled(); expect(m.update).not.toHaveBeenCalled();
});
it("an invalid web reset link never reaches the breach service", async () => {
  m.peek.mockResolvedValue("invalid");
  expect(await completePasswordReset({ status: "idle", message: "" }, form({ token: "invalid", password, confirm: password }))).toMatchObject({ status: "error" });
  expect(m.breach).not.toHaveBeenCalled(); expect(m.link).not.toHaveBeenCalled();
});
