import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient, hashKey } from "../apps/mobile/node_modules/@tanstack/react-query";

const io = vi.hoisted(() => ({
  backgrounds: new Set<(state: string) => void>(), disk: null as unknown,
  write: vi.fn(), remove: vi.fn(), read: vi.fn(), legacy: vi.fn(), image: vi.fn(),
}));
vi.mock("../apps/mobile/node_modules/react-native", () => ({ AppState: { addEventListener: (_: string, fn: (state: string) => void) => {
  io.backgrounds.add(fn); return { remove: () => io.backgrounds.delete(fn) };
} } }));
vi.mock("../apps/mobile/node_modules/expo-image", () => ({ Image: { clearDiskCache: (...args: unknown[]) => io.image(...args) } }));
vi.mock("../apps/mobile/src/lib/config", () => ({ APP_BUILD_ID: "snapshot-test-build" }));
vi.mock("../apps/mobile/src/lib/offline-snapshot-store", () => ({
  offlineSnapshotBytes: () => 0,
  readOfflineSnapshot: () => io.read(), removeLegacySnapshots: () => io.legacy(),
  writeOfflineSnapshot: (...args: unknown[]) => io.write(...args), removeOfflineSnapshots: () => io.remove(),
}));
const NOW = 1_800_000_000_000;
const MAX_BYTES = 2_500_000;
const clients: QueryClient[] = [];
const stops: (() => void)[] = [];
let cache: typeof import("../apps/mobile/src/lib/offline-cache");
function client() { const value = new QueryClient({ defaultOptions: { queries: { retry: false } } }); clients.push(value); return value; }
function persist(value: QueryClient) { const stop = cache.persistOfflineCache(value); stops.push(stop); return stop; }
function background() { for (const fn of io.backgrounds) fn("background"); }
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}
function query(data: unknown, at = NOW, queryKey = ["article", "fixture"]) {
  return { queryKey, queryHash: hashKey(queryKey), state: { data, status: "success", dataUpdatedAt: at } };
}
function snapshot(queries = [query("public")]) { return { savedAt: NOW, version: "snapshot-test-build", state: { queries, mutations: [{ private: "never restore" }] } }; }
async function tick() { await new Promise((resolve) => setTimeout(resolve, 0)); }
beforeEach(async () => {
  vi.resetModules(); vi.clearAllMocks(); io.backgrounds.clear(); io.disk = null;
  vi.spyOn(Date, "now").mockReturnValue(NOW);
  io.read.mockImplementation(async () => io.disk);
  io.legacy.mockResolvedValue(undefined);
  io.write.mockImplementation(async (text: string) => { io.disk = JSON.parse(text); });
  io.remove.mockImplementation(async () => { io.disk = null; });
  io.image.mockResolvedValue(true);
  cache = await import("../apps/mobile/src/lib/offline-cache");
});
afterEach(() => { stops.splice(0).forEach((stop) => stop()); clients.splice(0).forEach((value) => value.clear()); vi.useRealTimers(); });

describe("public snapshot delivery and restoration", () => {
  it("skips an oversized single query and removes an older snapshot instead", async () => {
    const value = client(); value.setQueryData(["article", "fixture"], "x".repeat(MAX_BYTES + 1));
    persist(value); background();
    await vi.waitFor(() => expect(io.remove).toHaveBeenCalledOnce());
    expect(io.write).not.toHaveBeenCalled();
  });
  it("bounds Unicode bytes and keeps a smaller read when the newest query does not fit", async () => {
    const value = client();
    value.setQueryData(["article", "large"], "á".repeat(1_300_000));
    value.setQueryData(["article", "small"], "small public story");
    persist(value); background();
    await vi.waitFor(() => expect(io.write).toHaveBeenCalledOnce());
    const text = io.write.mock.calls[0][0];
    expect(Buffer.byteLength(text, "utf8")).toBeLessThanOrEqual(MAX_BYTES);
    expect(JSON.parse(text).state.queries.map((q: { state: { data: unknown } }) => q.state.data)).toEqual(["small public story"]);
    expect(JSON.parse(text).state.mutations).toEqual([]);
  });
  it("does not persist personal block lists, GPS data, mutations, unknown subkeys or query metadata", async () => {
    const value = client();
    for (const key of [["square", "blocks", "synthetic-member"], ["square", "unread"], ["thread", "private"], ["home", "private"], ["weather", "forecast-v2", "me", "private-location"], ["account", "fixture"]]) value.setQueryData(key, { private: true });
    await value.fetchQuery({ queryKey: ["article", "fixture"], queryFn: async () => "public", meta: { privateMetadata: "fixture" } });
    persist(value); background();
    await vi.waitFor(() => expect(io.write).toHaveBeenCalledOnce());
    const written = JSON.parse(io.write.mock.calls[0][0]);
    expect(written.state.queries).toHaveLength(1);
    expect(JSON.stringify(written)).not.toContain("private");
    expect(written.state.queries[0].meta).toBeUndefined();
  });
  it("derives query identity from an allowed key, strips metadata/errors and never restores mutations", async () => {
    const value = client();
    io.disk = snapshot([{ ...query("public"), queryHash: hashKey(["account", "fixture"]), meta: { private: "fixture" }, promise: "invalid" }]);
    expect(await cache.restoreOfflineCache(value)).toBe(true);
    expect(value.getQueryData(["article", "fixture"])).toBe("public");
    expect(value.getQueryData(["account", "fixture"])).toBeUndefined();
    expect(value.getQueryCache().getAll()[0].meta).toBeUndefined();
    expect(value.getQueryCache().getAll()[0].state).toMatchObject({ fetchStatus: "idle", error: null, isInvalidated: true });
    expect(value.getMutationCache().getAll()).toEqual([]);
  });
  it.each([NaN, Infinity, 0, NOW + 90_000, NOW - 8 * 24 * 60 * 60 * 1000])("rejects an invalid or stale envelope timestamp %s", async (at) => {
    io.disk = { ...snapshot(), savedAt: at };
    const value = client(); expect(await cache.restoreOfflineCache(value)).toBe(false);
    expect(value.getQueryCache().getAll()).toEqual([]);
  });
  it("never extends stale query lifetime simply by writing a fresh envelope", async () => {
    io.disk = snapshot([query("stale", NOW - 8 * 24 * 60 * 60 * 1000)]);
    const value = client(); expect(await cache.restoreOfflineCache(value)).toBe(false);
  });
  it("restores no data after a launch deadline cancels the read", async () => {
    const gate = deferred<unknown>(); io.read.mockReturnValueOnce(gate.promise);
    const value = client(); const abort = new AbortController();
    const reading = cache.restoreOfflineCache(value, abort.signal);
    await vi.waitFor(() => expect(io.read).toHaveBeenCalledOnce());
    abort.abort(); gate.resolve(snapshot());
    expect(await reading).toBe(false); expect(value.getQueryCache().getAll()).toEqual([]);
  });
  it("does not issue storage work for a restore already cancelled", async () => {
    const abort = new AbortController(); abort.abort();
    expect(await cache.restoreOfflineCache(client(), abort.signal)).toBe(false);
    expect(io.read).not.toHaveBeenCalled(); expect(io.legacy).not.toHaveBeenCalled();
  });
  it("does not erase newer live data when restoring a same-build snapshot", async () => {
    const value = client(); value.setQueryData(["article", "fixture"], "newer live", { updatedAt: NOW });
    io.disk = snapshot([query("old cached", NOW - 1000)]);
    await cache.restoreOfflineCache(value);
    expect(value.getQueryData(["article", "fixture"])).toBe("newer live");
  });
});

describe("snapshot clear/save lifecycle", () => {
  it("waits for a dispatched save and removes its result before clear returns", async () => {
    const gate = deferred<void>();
    io.write.mockImplementationOnce(async (text: string) => { await gate.promise; io.disk = JSON.parse(text); });
    const value = client(); value.setQueryData(["article", "fixture"], "old cached");
    persist(value); background(); await vi.waitFor(() => expect(io.write).toHaveBeenCalledOnce());
    let cleared = false;
    const clearing = cache.dropOfflineSnapshot(value).then(() => { cleared = true; });
    await tick(); expect(cleared).toBe(false);
    gate.resolve(); await clearing;
    expect(io.disk).toBe(null);
    background(); await tick();
    expect(io.write).toHaveBeenCalledOnce(); // old data on screen is quarantined
  });
  it("does not undo clear from a delayed timer or a manual optimistic cache update", async () => {
    const value = client(); persist(value);
    value.setQueryData(["article", "fixture"], "before");
    await cache.dropOfflineSnapshot(value);
    value.setQueryData(["article", "fixture"], "manual update");
    background(); await tick();
    expect(io.write).not.toHaveBeenCalled(); expect(io.disk).toBe(null);
    await value.fetchQuery({ queryKey: ["article", "fixture"], queryFn: async () => "fresh server read", staleTime: 0 });
    background(); await vi.waitFor(() => expect(io.write).toHaveBeenCalledOnce());
    expect(JSON.parse(io.write.mock.calls[0][0]).state.queries[0].state.data).toBe("fresh server read");
  });
  it("cancels a restore already reading when clear is requested", async () => {
    const gate = deferred<unknown>(); io.read.mockReturnValueOnce(gate.promise);
    const value = client(); const reading = cache.restoreOfflineCache(value);
    await vi.waitFor(() => expect(io.read).toHaveBeenCalledOnce());
    const clearing = cache.dropOfflineSnapshot(value);
    gate.resolve(snapshot());
    expect(await reading).toBe(false); await clearing;
    expect(value.getQueryCache().getAll()).toEqual([]); expect(io.disk).toBe(null);
  });
  it("does not run a queued save after its subscriber stops", async () => {
    const gate = deferred<unknown>(); io.read.mockReturnValueOnce(gate.promise);
    const value = client(); value.setQueryData(["article", "fixture"], "public");
    const reading = cache.restoreOfflineCache(value);
    await vi.waitFor(() => expect(io.read).toHaveBeenCalledOnce());
    const stop = persist(value); background(); stop();
    gate.resolve(null); await reading; await tick();
    expect(io.write).not.toHaveBeenCalled();
  });
  it("coalesces 100 background events while a disk write is in progress", async () => {
    const gate = deferred<void>(); io.write.mockImplementationOnce(async () => gate.promise);
    const value = client(); value.setQueryData(["article", "fixture"], "public"); persist(value);
    background(); await vi.waitFor(() => expect(io.write).toHaveBeenCalledOnce());
    for (let i = 0; i < 100; i++) background();
    expect(io.write).toHaveBeenCalledOnce();
    vi.useFakeTimers(); vi.setSystemTime(NOW);
    gate.resolve(); await vi.advanceTimersByTimeAsync(0);
    // One delayed coalesced save, not a hundred queued native writes.
    await vi.advanceTimersByTimeAsync(5001);
    expect(io.write).toHaveBeenCalledTimes(2);
  });
  it("reports a partial clear honestly, does not refetch immediately and preserves private data/mutations", async () => {
    const value = client(); value.setQueryData(["article", "fixture"], "public"); value.setQueryData(["account", "fixture"], "private");
    const mutation = value.getMutationCache().build(value, { mutationFn: async () => "fixture" });
    io.remove.mockRejectedValueOnce(new Error("synthetic cleanup failure"));
    expect(await cache.clearOfflineData(value)).toBe(false);
    expect(value.getQueryData(["account", "fixture"])).toBe("private");
    expect(value.getMutationCache().getAll()).toContain(mutation);
    expect(value.getQueryCache().find({ queryKey: ["article", "fixture"] })?.state.isInvalidated).toBe(true);
  });
  it("a storage rejection does not poison future serialized saves", async () => {
    io.write.mockRejectedValueOnce(new Error("synthetic full disk"));
    const value = client(); value.setQueryData(["article", "fixture"], "public"); persist(value);
    background(); await vi.waitFor(() => expect(io.write).toHaveBeenCalledOnce()); await tick();
    background(); await vi.waitFor(() => expect(io.write).toHaveBeenCalledTimes(2));
  });
});


it("an abandoned native read cannot block clear or later saves", async () => {
  const gate = deferred<unknown>(); io.read.mockReturnValueOnce(gate.promise);
  const value = client(); const abort = new AbortController();
  const reading = cache.restoreOfflineCache(value, abort.signal);
  await vi.waitFor(() => expect(io.read).toHaveBeenCalledOnce());
  abort.abort();
  await cache.dropOfflineSnapshot(value); // finishes without releasing the old read
  await value.fetchQuery({ queryKey: ["article", "fixture"], queryFn: async () => "new public read" });
  persist(value); background(); await vi.waitFor(() => expect(io.write).toHaveBeenCalledOnce());
  gate.resolve(snapshot()); expect(await reading).toBe(false);
  expect(value.getQueryData(["article", "fixture"])).toBe("new public read");
});
