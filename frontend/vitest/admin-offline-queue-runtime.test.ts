import { afterEach, beforeEach, expect, it, vi } from "vitest";
const io = vi.hoisted(() => ({
  read: vi.fn(), write: vi.fn(), rpc: vi.fn(), session: vi.fn(), toast: vi.fn(), online: false,
}));
vi.mock("../apps/mobile/src/features/admin/offline-queue-storage", () => ({ readAdminQueue: (...args: unknown[]) => io.read(...args), writeAdminQueue: (...args: unknown[]) => io.write(...args) }));
vi.mock("../apps/mobile/src/lib/supabase", () => ({ supabase: () => ({ auth: { getSession: () => io.session(), onAuthStateChange: vi.fn() }, rpc: (...args: unknown[]) => io.rpc(...args) }) }));
vi.mock("../apps/mobile/src/components/ui/dialog", () => ({ showToast: (...args: unknown[]) => io.toast(...args) }));
vi.mock("../apps/mobile/node_modules/@tanstack/react-query", () => ({ onlineManager: { isOnline: () => io.online, subscribe: vi.fn() } }));
const A = "00000000-0000-4000-8000-000000000001";
const B = "00000000-0000-4000-8000-000000000002";
const rpc = { kind: "rpc" as const, name: "staff_support_update", args: { id: "synthetic-ticket" } };
beforeEach(() => {
  vi.resetModules(); vi.clearAllMocks(); io.online = false;
  io.read.mockResolvedValue(null); io.write.mockResolvedValue(undefined);
  io.session.mockResolvedValue({ data: { session: { user: { id: A } } } });
  io.rpc.mockResolvedValue({ error: null });
});
afterEach(() => { vi.useRealTimers(); });

it("waits for confirmed native persistence before telling a caller its change is queued", async () => {
  const { useOfflineQueue } = await import("../apps/mobile/src/features/admin/offline-queue");
  await useOfflineQueue.getState().load();
  io.write.mockRejectedValueOnce(new Error("synthetic-full-disk"));
  expect(await useOfflineQueue.getState().add(rpc)).toBe(false);
  expect(useOfflineQueue.getState().items).toEqual([]);
  expect(useOfflineQueue.getState().error).toMatch(/could not be saved/);
  expect(io.rpc).not.toHaveBeenCalled();
  expect(JSON.stringify(io.toast.mock.calls)).not.toContain("synthetic-full-disk");
});
it("writes uncertainty before an RPC and does not replay a lost response", async () => {
  const { useOfflineQueue } = await import("../apps/mobile/src/features/admin/offline-queue");
  await useOfflineQueue.getState().add(rpc);
  io.rpc.mockImplementationOnce(async () => {
    expect(io.write.mock.calls.at(-1)?.[0].items[0].state).toBe("uncertain");
    throw new Error("synthetic lost response");
  });
  io.online = true;
  await useOfflineQueue.getState().flush(); await useOfflineQueue.getState().flush();
  expect(io.rpc).toHaveBeenCalledOnce();
  expect(useOfflineQueue.getState().items[0].state).toBe("uncertain");
});
it("rechecks the owner at dispatch, not just when the entry was added", async () => {
  const { useOfflineQueue } = await import("../apps/mobile/src/features/admin/offline-queue");
  await useOfflineQueue.getState().add(rpc);
  io.session.mockResolvedValueOnce({ data: { session: { user: { id: A } } } });
  io.session.mockResolvedValue({ data: { session: { user: { id: B } } } });
  io.online = true;
  await useOfflineQueue.getState().flush();
  expect(io.rpc).not.toHaveBeenCalled();
  expect(useOfflineQueue.getState().items[0]).toMatchObject({ owner: A, state: "queued" });
});
it("does not discard website actions while their sender is unavailable", async () => {
  const { useOfflineQueue } = await import("../apps/mobile/src/features/admin/offline-queue");
  await useOfflineQueue.getState().add({ kind: "action", name: "support.reply", args: {} });
  io.online = true;
  await useOfflineQueue.getState().flush();
  expect(useOfflineQueue.getState().items[0].state).toBe("queued");
});
it("bounds a stuck RPC wait without claiming it failed or allowing automatic replay", async () => {
  vi.useFakeTimers();
  const { useOfflineQueue } = await import("../apps/mobile/src/features/admin/offline-queue");
  await useOfflineQueue.getState().add(rpc);
  io.rpc.mockReturnValueOnce(new Promise(() => {}));
  io.online = true;
  const flushing = useOfflineQueue.getState().flush();
  await vi.waitFor(() => expect(io.rpc).toHaveBeenCalledOnce());
  await vi.advanceTimersByTimeAsync(25_001);
  await flushing;
  expect(useOfflineQueue.getState().flushing).toBe(false);
  expect(useOfflineQueue.getState().items[0].state).toBe("uncertain");
  await useOfflineQueue.getState().flush(); expect(io.rpc).toHaveBeenCalledOnce();
});
it("a server refusal removes a queued RPC but does not leak its private message", async () => {
  const { useOfflineQueue } = await import("../apps/mobile/src/features/admin/offline-queue");
  await useOfflineQueue.getState().add(rpc);
  io.rpc.mockResolvedValueOnce({ error: { code: "42501", message: "synthetic-private-error" } });
  io.online = true;
  await useOfflineQueue.getState().flush();
  expect(useOfflineQueue.getState().items).toEqual([]);
  expect(JSON.stringify(io.toast.mock.calls)).not.toContain("private-error");
});
