import { beforeEach, expect, it, vi } from "vitest";
import { AppError, errorCopy, isRetryable } from "../apps/mobile/src/lib/errors";

const io = vi.hoisted(() => ({
  request: vi.fn(), add: vi.fn(), rpc: vi.fn(), announce: vi.fn(), session: vi.fn(), online: true,
  sender: null as null | ((item: Record<string, unknown>) => Promise<unknown>),
}));
vi.mock("../apps/mobile/src/lib/http", () => ({ siteRequest: (...args: unknown[]) => io.request(...args) }));
vi.mock("../apps/mobile/src/lib/supabase", () => ({ supabase: () => ({ auth: { getSession: () => io.session() }, rpc: (...args: unknown[]) => io.rpc(...args) }) }));
vi.mock("../apps/mobile/node_modules/@tanstack/react-query", () => ({ onlineManager: { isOnline: () => io.online } }));
vi.mock("../apps/mobile/src/features/admin/offline-queue", () => ({
  QUEUEABLE_ACTIONS: new Set(["support.reply"]), QUEUEABLE_RPCS: new Set(["staff_support_update"]),
  announceQueued: (...args: unknown[]) => io.announce(...args), isNetworkFailure: (error: { message?: string }) => /network|timeout/i.test(error?.message ?? ""),
  registerActionSender: (sender: (item: Record<string, unknown>) => Promise<unknown>) => { io.sender = sender; }, useOfflineQueue: { getState: () => ({ add: (...args: unknown[]) => io.add(...args) }) },
}));
import { adminAction, staffRpc } from "../apps/mobile/src/features/admin/api";

beforeEach(() => {
  vi.clearAllMocks();
  io.online = true;
  io.session.mockResolvedValue({ data: { session: { access_token: "synthetic-access", user: { id: "synthetic-staff" } } } });
  io.add.mockResolvedValue(true);
});

it.each(["offline", "timeout", "unknown"] as const)("never queues an uncertain %s website action for automatic resend", async (kind) => {
  io.request.mockRejectedValue(new AppError(kind, "synthetic-admin", { code: "outcome_unknown" }));
  await expect(adminAction("support.reply", { body: "synthetic reply" })).rejects.toThrow(/Refresh and check.*not queued/);
  expect(io.request).toHaveBeenCalledOnce();
  expect(io.add).not.toHaveBeenCalled();
  expect(io.announce).not.toHaveBeenCalled();
});

it("does not depend on the uncertainty code to prevent post-attempt queueing", async () => {
  io.request.mockRejectedValue(new AppError("offline", "synthetic-admin"));
  await expect(adminAction("support.reply")).rejects.toThrow(/not queued/);
  expect(io.add).not.toHaveBeenCalled();
});

it("preserves explicit pre-dispatch offline queue behavior without sending a request", async () => {
  io.online = false;
  expect(await adminAction("support.reply", { body: "synthetic reply" })).toMatchObject({ ok: true, queued: true });
  expect(io.add).toHaveBeenCalledExactlyOnceWith({ kind: "action", name: "support.reply", args: { body: "synthetic reply" } });
  expect(io.request).not.toHaveBeenCalled();
});

it("does not fabricate a queued success when pre-dispatch queueing refuses", async () => {
  io.online = false;
  io.add.mockResolvedValue(false);
  await expect(adminAction("support.reply")).rejects.toThrow(/could not be saved offline/);
  expect(io.request).not.toHaveBeenCalled();
  expect(io.announce).not.toHaveBeenCalled();
});

it("preserves successful server results and the member bearer token", async () => {
  io.request.mockResolvedValue({ status: 200, data: { ok: true, status: "sent" } });
  expect(await adminAction("support.reply", { body: "synthetic reply" })).toEqual({ ok: true, status: "sent" });
  expect(io.request).toHaveBeenCalledWith("/api/mobile/admin", expect.objectContaining({ method: "POST", accessToken: "synthetic-access", body: { action: "support.reply", body: "synthetic reply" } }));
  expect(io.add).not.toHaveBeenCalled();
});

it("does not send a request without a signed-in session", async () => {
  io.session.mockResolvedValue({ data: { session: null } });
  await expect(adminAction("support.reply")).rejects.toThrow(/Sign in again/);
  expect(io.request).not.toHaveBeenCalled();
  expect(io.add).not.toHaveBeenCalled();
});

it("explains uncertainty without presenting a failed or successful write as proven", () => {
  const copy = errorCopy(new AppError("offline", "synthetic", { code: "outcome_unknown" }));
  expect(copy.title).toBe("Check whether your change was saved");
  expect(copy.note).toContain("check before trying again");
});


it("does not let the shared query retry policy replay cancellation or an uncertain write", () => {
  expect(isRetryable(new AppError("offline", "synthetic", { code: "outcome_unknown" }))).toBe(false);
  expect(isRetryable(new AppError("unknown", "synthetic", { code: "aborted" }))).toBe(false);
  expect(isRetryable(new AppError("offline", "synthetic-read"))).toBe(true);
});


it.each(["resolved-error", "throw"])("never automatically queues an attempted RPC with a lost answer: %s", async (mode) => {
  if (mode === "throw") io.rpc.mockRejectedValue(new Error("Network request failed"));
  else io.rpc.mockResolvedValue({ data: null, error: { message: "Network request failed" } });
  await expect(staffRpc("staff_support_update", { id: "synthetic" })).rejects.toThrow(/not queued for automatic resend/);
  expect(io.rpc).toHaveBeenCalledOnce();
  expect(io.add).not.toHaveBeenCalled();
});

it("queues a supported RPC only before any dispatch while offline", async () => {
  io.online = false;
  await staffRpc("staff_support_update", { id: "synthetic" });
  expect(io.rpc).not.toHaveBeenCalled();
  expect(io.add).toHaveBeenCalledExactlyOnceWith({ kind: "rpc", name: "staff_support_update", args: { id: "synthetic" } });
});


it("carries the durable identity for queued website replies, overriding any stored identity field", async () => {
  io.request.mockResolvedValue({ status: 200, data: { ok: true } });
  expect(await io.sender!({ owner: "synthetic-staff", id: "saved-operation", name: "support.reply", args: { body: "synthetic reply", operationId: "ignored-stored-field" } })).toBe("sent");
  expect(io.request).toHaveBeenCalledWith("/api/mobile/admin", expect.objectContaining({ body: { action: "support.reply", body: "synthetic reply", operationId: "saved-operation" } }));
});
it("does not discard a queued website reply while its server migration is unavailable", async () => {
  io.request.mockResolvedValue({ status: 200, data: { ok: false, code: "queue_not_ready" } });
  expect(await io.sender!({ owner: "synthetic-staff", id: "saved-operation", name: "support.reply", args: {} })).toBe("not-dispatched");
});
