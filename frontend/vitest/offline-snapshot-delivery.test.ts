import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const io = vi.hoisted(() => ({
  background: null as null | ((state: string) => void),
  queries: [] as unknown[],
  stored: null as unknown,
  bytes: 0,
  write: vi.fn(), remove: vi.fn(), hydrate: vi.fn(),
}));
vi.mock("../apps/mobile/node_modules/react-native", () => ({ AppState: { addEventListener: (_: string, fn: (state: string) => void) => {
  io.background = fn;
  return { remove: vi.fn() };
} } }));
vi.mock("../apps/mobile/node_modules/expo-image", () => ({ Image: { clearDiskCache: vi.fn() } }));
vi.mock("../apps/mobile/src/lib/config", () => ({ APP_BUILD_ID: "snapshot-test-build" }));
vi.mock("../apps/mobile/src/lib/storage", () => ({
  fileSize: () => io.bytes, readJson: async () => io.stored,
  writeJson: (...args: unknown[]) => io.write(...args), removeJson: (...args: unknown[]) => io.remove(...args),
}));
vi.mock("../apps/mobile/node_modules/@tanstack/react-query", () => ({
  dehydrate: () => ({ queries: io.queries, mutations: [] }), hydrate: (...args: unknown[]) => io.hydrate(...args),
}));
import { persistOfflineCache, restoreOfflineCache } from "../apps/mobile/src/lib/offline-cache";

const query = (data: unknown, at = 1) => ({ queryKey: ["article", String(at)], queryHash: `article-${at}`,
  state: { data, status: "success", dataUpdatedAt: at } });
const client = { getQueryCache: () => ({ subscribe: () => () => {} }) };
const MAX_BYTES = 2_500_000;

describe("mobile offline snapshot delivery", () => {
  beforeEach(() => { io.queries = []; io.stored = null; io.bytes = 0; vi.clearAllMocks(); });
  afterEach(() => { io.background = null; });

  it("does not write a single over-limit public query", async () => {
    io.queries = [query("x".repeat(MAX_BYTES + 1))];
    const stop = persistOfflineCache(client as never);
    io.background!("background");
    await Promise.resolve();
    expect(io.write).not.toHaveBeenCalled();
    expect(io.remove).toHaveBeenCalledWith("offline-cache-v2");
    stop();
  });

  it("measures serialized Unicode in bytes, skips an oversized query, and keeps smaller public reads", async () => {
    io.queries = [query("á".repeat(1_300_000), 2), query("small public story", 1)];
    const stop = persistOfflineCache(client as never);
    io.background!("background");
    await Promise.resolve();
    expect(io.write).toHaveBeenCalledOnce();
    const saved = io.write.mock.calls[0][1];
    expect(Buffer.byteLength(JSON.stringify(saved), "utf8")).toBeLessThanOrEqual(MAX_BYTES);
    expect(saved.state.queries.map((q: { state: { data: unknown } }) => q.state.data)).toEqual(["small public story"]);
    expect(saved.state.mutations).toEqual([]);
    stop();
  });

  it("refuses an oversized existing file before hydrating it", async () => {
    io.bytes = MAX_BYTES + 1;
    io.stored = { version: "snapshot-test-build", savedAt: Date.now(), state: { queries: [query("public")], mutations: [] } };
    expect(await restoreOfflineCache(client as never)).toBe(false);
    expect(io.hydrate).not.toHaveBeenCalled();
    expect(io.remove).toHaveBeenCalledWith("offline-cache-v2");
  });
});
