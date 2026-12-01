import { beforeEach, describe, expect, it, vi } from "vitest";

const sends = vi.hoisted(() => ({
  lookup: vi.fn(),
  verify: vi.fn(),
  existing: vi.fn(),
  reset: vi.fn(),
  welcome: vi.fn(),
  changed: vi.fn(),
}));

vi.mock("../apps/main/lib/auth-email/service", () => ({
  authAdmin: () => ({ service: true }),
  lookupAccount: sends.lookup,
  sendSignupVerification: sends.verify,
  sendExistingAccountNotice: sends.existing,
  sendPasswordReset: sends.reset,
  sendWelcome: sends.welcome,
  sendPasswordChanged: sends.changed,
}));

import { flushAuthEmailQueue, queueRow, sendQueued } from "../apps/main/lib/auth-email/queue";

const account = { id: "00000000-0000-4000-8000-000000000001", confirmed: false, displayName: "Ada", hasPassword: true };

beforeEach(() => {
  sends.lookup.mockResolvedValue(account);
  sends.verify.mockResolvedValue({ status: "sent" });
  sends.reset.mockResolvedValue({ status: "sent" });
  sends.welcome.mockResolvedValue(true);
});

describe("auth email queue rows", () => {
  it("accepts only known kinds with an id and address", () => {
    expect(queueRow({ id: 4, kind: "reset", email: "a@b.co", attempts: 2 })).toEqual({ id: 4, kind: "reset", email: "a@b.co", attempts: 2 });
    expect(queueRow({ id: 4, kind: "magic", email: "a@b.co" })).toBeNull();
    expect(queueRow({ id: "x", kind: "reset", email: "a@b.co" })).toBeNull();
    expect(queueRow(null)).toBeNull();
  });
});

describe("sending one queued email", () => {
  it("issues a fresh verification and marks it sent, without re-queueing", async () => {
    await expect(sendQueued({ id: 1, kind: "verify", email: "a@b.co", attempts: 1 })).resolves.toBe("sent");
    expect(sends.verify).toHaveBeenCalledWith(expect.anything(), { id: account.id, email: "a@b.co", name: "Ada" }, { fromQueue: true });
  });
  it("drops a verification once the account is confirmed, and anything for a deleted account", async () => {
    sends.lookup.mockResolvedValueOnce({ ...account, confirmed: true });
    await expect(sendQueued({ id: 1, kind: "verify", email: "a@b.co", attempts: 1 })).resolves.toBe("superseded");
    sends.lookup.mockResolvedValueOnce(null);
    await expect(sendQueued({ id: 2, kind: "reset", email: "a@b.co", attempts: 1 })).resolves.toBe("cancelled");
    expect(sends.verify).not.toHaveBeenCalled();
    expect(sends.reset).not.toHaveBeenCalled();
  });
  it("keeps it queued when the provider still refuses or the lookup fails", async () => {
    sends.reset.mockResolvedValueOnce({ status: "failed" });
    await expect(sendQueued({ id: 3, kind: "invite", email: "a@b.co", attempts: 1 })).resolves.toBe("retry");
    expect(sends.reset).toHaveBeenCalledWith(expect.anything(), expect.anything(), true, { fromQueue: true });
    sends.lookup.mockRejectedValueOnce(new Error("down"));
    await expect(sendQueued({ id: 4, kind: "welcome", email: "a@b.co", attempts: 1 })).resolves.toBe("retry");
  });
});

describe("flushing the queue", () => {
  it("claims through the operator, sends, and settles each row", async () => {
    const rpc = vi.fn(async (name: string) => name === "auth_email_queue_claim"
      ? { data: [{ id: 1, kind: "verify", email: "a@b.co", attempts: 1 }, { id: 2, kind: "welcome", email: "c@d.co", attempts: 3 }], error: null }
      : { data: null, error: null });
    sends.welcome.mockResolvedValueOnce(false);
    const summary = await flushAuthEmailQueue({ rpc } as never, { limit: 10 });
    expect(summary).toEqual({ claimed: 2, sent: 1, retry: 1, cancelled: 0, superseded: 0 });
    expect(rpc).toHaveBeenCalledWith("auth_email_queue_claim", { p_limit: 10 });
    expect(rpc).toHaveBeenCalledWith("auth_email_queue_finish", { p_id: 1, p_result: "sent", p_error: null });
    expect(rpc).toHaveBeenCalledWith("auth_email_queue_finish", { p_id: 2, p_result: "retry", p_error: "send_failed" });
  });
  it("reports a refused operator as forbidden and sends nothing", async () => {
    const rpc = vi.fn(async () => ({ data: null, error: { message: "email_queue_forbidden" } }));
    await expect(flushAuthEmailQueue({ rpc } as never)).rejects.toThrow("email_queue_forbidden");
    expect(sends.verify).not.toHaveBeenCalled();
  });
  it("hands rows back untouched once the deadline has passed", async () => {
    const rpc = vi.fn(async (name: string) => name === "auth_email_queue_claim" ? { data: [{ id: 9, kind: "verify", email: "a@b.co", attempts: 1 }], error: null } : { data: null, error: null });
    const summary = await flushAuthEmailQueue({ rpc } as never, { deadline: Date.now() - 1 });
    expect(summary.retry).toBe(1);
    expect(sends.verify).not.toHaveBeenCalled();
  });
});
