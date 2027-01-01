import { beforeEach, expect, it, vi } from "vitest";
import { QueryClient } from "../apps/mobile/node_modules/@tanstack/react-query";
const io = vi.hoisted(() => ({ client: null as QueryClient | null, drop: vi.fn(), read: vi.fn(), write: vi.fn(), memory: vi.fn(), disk: vi.fn(), flushing: false }));
vi.mock("../apps/mobile/src/lib/query-client", () => ({ get queryClient() { return io.client; } }));
vi.mock("../apps/mobile/src/lib/offline-cache", () => ({ dropOfflineSnapshot: (...args: unknown[]) => io.drop(...args) }));
vi.mock("../apps/mobile/src/lib/storage", () => ({ readJson: (...args: unknown[]) => io.read(...args), writeJson: (...args: unknown[]) => io.write(...args) }));
vi.mock("../apps/mobile/src/features/admin/offline-queue", () => ({ useOfflineQueue: { getState: () => ({ flushing: io.flushing }) } }));
vi.mock("../apps/mobile/node_modules/expo-image", () => ({ Image: { clearMemoryCache: () => io.memory(), clearDiskCache: () => io.disk() } }));
const NOW = 1_800_000_000_000;
beforeEach(() => {
  vi.resetModules(); vi.clearAllMocks(); io.flushing = false;
  io.client?.clear(); io.client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  vi.spyOn(Date, "now").mockReturnValue(NOW);
  io.drop.mockResolvedValue(undefined); io.read.mockResolvedValue(null); io.write.mockResolvedValue(undefined); io.memory.mockResolvedValue(true); io.disk.mockResolvedValue(true);
});
it("resets only reviewed public reads and never discards private cache entries or mutation tracking", async () => {
  const client = io.client!;
  const publicKeys = [["article", "fixture"], ["news", "categories"], ["weather", "epe-v2"]];
  const privateKeys = [["square", "blocks", "synthetic-member"], ["auth", "session"], ["draft", "fixture"], ["admin", "pending"], ["home", "private"]];
  for (const key of [...publicKeys, ...privateKeys]) client.setQueryData(key, { fixture: true });
  const mutation = client.getMutationCache().build(client, { mutationFn: async () => "synthetic" });
  const { recoverPublicReads } = await import("../apps/mobile/src/lib/recovery");
  expect(await recoverPublicReads()).toBe("recovered");
  for (const key of publicKeys) expect(client.getQueryData(key)).toBeUndefined();
  for (const key of privateKeys) expect(client.getQueryData(key)).toEqual({ fixture: true });
  expect(client.getMutationCache().getAll()).toContain(mutation);
  expect(io.drop).toHaveBeenCalledExactlyOnceWith(client);
});
it("does nothing to cache or tracking while a React Query write is pending", async () => {
  const client = io.client!;
  let complete!: (value: string) => void;
  const mutation = client.getMutationCache().build(client, { mutationFn: () => new Promise<string>((resolve) => { complete = resolve; }) });
  const sending = mutation.execute(undefined);
  await vi.waitFor(() => expect(complete).toBeTypeOf("function"));
  const { recoverPublicReads } = await import("../apps/mobile/src/lib/recovery");
  expect(await recoverPublicReads()).toBe("busy");
  expect(io.drop).not.toHaveBeenCalled(); expect(io.memory).not.toHaveBeenCalled();
  expect(client.getMutationCache().getAll()).toContain(mutation);
  complete("confirmed"); await sending;
});
it("does nothing while the durable staff queue is dispatching a change", async () => {
  io.flushing = true;
  const { recoverPublicReads } = await import("../apps/mobile/src/lib/recovery");
  expect(await recoverPublicReads()).toBe("busy");
  expect(io.drop).not.toHaveBeenCalled(); expect(io.disk).not.toHaveBeenCalled();
});
it("rechecks pending work after reading/writing the guard", async () => {
  io.write.mockImplementationOnce(async () => { io.flushing = true; });
  const { recoverPublicReads } = await import("../apps/mobile/src/lib/recovery");
  expect(await recoverPublicReads()).toBe("busy"); expect(io.drop).not.toHaveBeenCalled();
});
it("deduplicates simultaneous recovery requests rather than clearing twice", async () => {
  let release!: () => void;
  io.drop.mockReturnValueOnce(new Promise<void>((resolve) => { release = resolve; }));
  const { recoverPublicReads } = await import("../apps/mobile/src/lib/recovery");
  const first = recoverPublicReads(); const second = recoverPublicReads();
  expect(first).toBe(second);
  await vi.waitFor(() => expect(io.drop).toHaveBeenCalledOnce());
  release(); expect(await first).toBe("recovered"); expect(await second).toBe("recovered");
});
it("does not enter a retry loop if the guard file cannot record attempts", async () => {
  const { recoverPublicReads } = await import("../apps/mobile/src/lib/recovery");
  expect(await recoverPublicReads()).toBe("recovered");
  expect(await recoverPublicReads()).toBe("recovered");
  expect(await recoverPublicReads()).toBe("gave-up");
  expect(io.drop).toHaveBeenCalledTimes(2);
});
it.each(["snapshot", "memory", "disk", "guard"])("reports incomplete %s cleanup without claiming success", async (stage) => {
  if (stage === "snapshot") io.drop.mockRejectedValueOnce(new Error("private-fixture-error"));
  if (stage === "memory") io.memory.mockResolvedValueOnce(false);
  if (stage === "disk") io.disk.mockRejectedValueOnce(new Error("private-fixture-error"));
  if (stage === "guard") io.read.mockRejectedValueOnce(new Error("private-fixture-error"));
  const { recoverPublicReads, RECOVERY_COPY } = await import("../apps/mobile/src/lib/recovery");
  expect(await recoverPublicReads()).toBe("incomplete");
  expect(RECOVERY_COPY.incomplete).not.toContain("private-fixture-error");
});
