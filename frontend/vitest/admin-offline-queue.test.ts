import { describe, expect, it, vi } from "vitest";
import { AdminOfflineQueue, cleanQueue, QUEUE_MAX_AGE_MS, QUEUE_MAX_ITEMS, queueReviewTarget, sendableFor, uncertainFor, validQueueInput, type QueuedItem, type QueueDocument, type QueueInput, type QueueOutcome } from "../apps/mobile/src/features/admin/offline-queue-core";

const A = "00000000-0000-4000-8000-000000000001";
const B = "00000000-0000-4000-8000-000000000002";
const NOW = 1_800_000_000_000;
const input: QueueInput = { kind: "action", name: "support.reply", args: { id: "synthetic-request", body: "Synthetic reply" } };
const entry = (overrides: Partial<QueuedItem> = {}): QueuedItem => ({ ...input, id: "fixture-1", owner: A, at: NOW, state: "queued", ...overrides });
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
function harness(initial: unknown = null) {
  let disk: unknown = structuredClone(initial);
  let user: string | null = A;
  let online = true;
  let id = 0;
  let now = NOW;
  let snapshot: QueuedItem[] = [];
  let lastConfirmedAt: number | null = null;
  const notice = vi.fn();
  const write = vi.fn(async (document: QueueDocument) => { disk = structuredClone(document); });
  const read = vi.fn(async () => structuredClone(disk));
  const owner = vi.fn(async () => user);
  const send = vi.fn(async (_item: QueuedItem): Promise<QueueOutcome> => "sent");
  const changed = vi.fn((items: QueuedItem[], _loaded: boolean, _flushing: boolean, confirmedAt: number | null) => { snapshot = items; lastConfirmedAt = confirmedAt; });
  const queue = new AdminOfflineQueue({ read, write, owner, send, online: () => online, changed, notice, now: () => now, id: () => `fixture-${++id}` });
  return { queue, read, write, send, owner, notice, changed, items: () => snapshot, lastConfirmedAt: () => lastConfirmedAt, disk: () => disk as QueueDocument, user: (value: string | null) => { user = value; }, online: (value: boolean) => { online = value; }, setNow: (value: number) => { now = value; } };
}

describe("strict bounded validation", () => {
  it.each([
    null, [], {}, { ...input, kind: "other" }, { ...input, name: "unsupported-operation" },
    { ...input, name: "live.start" }, { ...input, args: [] }, { ...input, args: { x: Infinity } },
    { ...input, args: { body: "x".repeat(33_000) } }, { ...input, args: JSON.parse('{"__proto__":{"x":1}}') },
    { ...input, args: { value: new Date() } }, { ...input, args: { callback: () => {} } },
  ])("rejects unsupported/malformed input %#", (value) => { expect(validQueueInput(value)).toBe(false); });
  it("rejects circular and deeply nested values", () => {
    const circular: Record<string, unknown> = {}; circular.self = circular;
    expect(validQueueInput({ ...input, args: circular })).toBe(false);
    let deep: Record<string, unknown> = {};
    for (let i = 0; i < 15; i++) deep = { child: deep };
    expect(validQueueInput({ ...input, args: deep })).toBe(false);
  });
  it("rejects malformed identities/times/states, expires only never-attempted entries and deduplicates ids", () => {
    const values = [entry(), entry(), entry({ id: "no-owner", owner: "a".repeat(36) }), entry({ id: "nan", at: NaN }), entry({ id: "future", at: NOW + 90_000 }), entry({ id: "expired", at: NOW - QUEUE_MAX_AGE_MS - 1 }), entry({ id: "review", at: NOW - 8 * QUEUE_MAX_AGE_MS, state: "uncertain" }), { ...entry({ id: "state" }), state: "sending" }];
    expect(cleanQueue(values, NOW).map((item) => item.id)).toEqual(["fixture-1", "review"]);
    expect(() => cleanQueue(Array.from({ length: 201 }, () => entry()), NOW)).toThrow(/invalid size/);
    expect(() => cleanQueue({}, NOW)).toThrow(/invalid size/);
  });
  it("never exposes or sends another account's entries, and uncertainty cannot be sent", () => {
    const items = [entry(), entry({ id: "other", owner: B }), entry({ id: "review", state: "uncertain" })];
    expect(sendableFor(items, A, NOW).map((item) => item.id)).toEqual(["fixture-1"]);
    expect(uncertainFor(items, A).map((item) => item.id)).toEqual(["review"]);
    expect(sendableFor(items, null, NOW)).toEqual([]);
    expect(uncertainFor(items, null)).toEqual([]);
  });
});

describe("durable serialized transitions", () => {
  it("loads exactly once during concurrent load/add/reconnect requests", async () => {
    const h = harness();
    await Promise.all([h.queue.load(), h.queue.load(), h.queue.add(input), h.queue.flush()]);
    expect(h.read).toHaveBeenCalledOnce();
    expect(h.items().length + h.send.mock.calls.length).toBe(1);
  });
  it("preserves 200 simultaneous additions and refuses the 201st without evicting work", async () => {
    const h = harness();
    const results = await Promise.all(Array.from({ length: 200 }, (_, i) => h.queue.add({ ...input, args: { index: i } })));
    expect(results.every(Boolean)).toBe(true);
    expect(h.disk().items).toHaveLength(QUEUE_MAX_ITEMS);
    expect(new Set(h.items().map((item) => item.id)).size).toBe(200);
    expect(await h.queue.add(input)).toBe(false);
    expect(h.items()[0].args).toEqual({ index: 0 });
    expect(h.notice).toHaveBeenCalledWith(expect.stringContaining("no earlier change was removed"));
  });
  it("snapshots the caller's JSON before awaiting a load", async () => {
    const gate = deferred<unknown>();
    const h = harness(); h.read.mockReturnValueOnce(gate.promise);
    const mutable = { ...input, args: { body: "before" } };
    const added = h.queue.add(mutable);
    mutable.args.body = "after";
    gate.resolve(null);
    expect(await added).toBe(true);
    expect(h.items()[0].args.body).toBe("before");
  });
  it("does not claim success, mutate memory, or send when addition cannot be persisted", async () => {
    const h = harness(); await h.queue.load();
    h.write.mockRejectedValueOnce(new Error("synthetic disk full"));
    await expect(h.queue.add(input)).rejects.toThrow(/disk full/);
    expect(h.items()).toEqual([]);
    expect(h.disk().items).toEqual([]);
    expect(h.send).not.toHaveBeenCalled();
    expect(await h.queue.add(input)).toBe(true); // rejection does not poison serialization
  });
  it.each([{ version: 9, items: [] }, { items: [] }, [], "invalid"])("never overwrites an unreadable or unknown queue %#", async (value) => {
    const h = harness(value);
    await expect(h.queue.load()).rejects.toThrow(/could not be read/);
    expect(h.write).not.toHaveBeenCalled();
    expect(h.send).not.toHaveBeenCalled();
  });
  it("does not replay or overwrite unreadable native storage", async () => {
    const h = harness(); h.read.mockRejectedValue(new Error("synthetic inaccessible file"));
    await expect(h.queue.flush()).rejects.toThrow(/inaccessible/);
    expect(h.write).not.toHaveBeenCalled(); expect(h.send).not.toHaveBeenCalled();
  });
  it("does not enqueue without an authenticated owner", async () => {
    const h = harness(); h.user(null);
    expect(await h.queue.add(input)).toBe(false);
    expect(h.items()).toEqual([]);
  });
  it("does not send when offline", async () => {
    const h = harness(); await h.queue.add(input); h.online(false);
    await h.queue.flush(); expect(h.send).not.toHaveBeenCalled();
    expect(h.items()[0].state).toBe("queued");
  });
  it("reports a confirmation time only after a confirmed send", async () => {
    const h = harness(); await h.queue.add(input);
    expect(h.lastConfirmedAt()).toBeNull();
    await h.queue.flush();
    expect(h.lastConfirmedAt()).toBe(NOW);
    h.setNow(NOW + 1000);
    h.send.mockResolvedValueOnce("network");
    await h.queue.add(input); await h.queue.flush();
    expect(h.lastConfirmedAt()).toBe(NOW);
    expect(h.items()[0].state).toBe("uncertain");
  });
  it("blocks dispatch when the write-ahead marker cannot be persisted", async () => {
    const h = harness(); await h.queue.add(input);
    h.write.mockRejectedValueOnce(new Error("synthetic marker failure"));
    await expect(h.queue.flush()).rejects.toThrow(/marker failure/);
    expect(h.send).not.toHaveBeenCalled();
    expect(h.disk().items[0].state).toBe("queued");
  });
  it.each(["network", "throw"])("retains uncertainty after %s and never replays on reconnect/restart", async (mode) => {
    const h = harness(); await h.queue.add(input);
    h.send.mockImplementationOnce(async () => {
      expect(h.disk().items[0].state).toBe("uncertain");
      if (mode === "throw") throw new Error("synthetic response loss");
      return "network";
    });
    await h.queue.flush();
    await Promise.all([h.queue.flush(), h.queue.flush()]);
    expect(h.send).toHaveBeenCalledOnce();
    expect(h.items()[0].state).toBe("uncertain");
    const restarted = harness(h.disk()); await restarted.queue.flush();
    expect(restarted.send).not.toHaveBeenCalled();
    expect(restarted.items()[0].state).toBe("uncertain");
  });
  it("preserves crash-after-dispatch uncertainty even if removing a confirmed result fails", async () => {
    const h = harness(); await h.queue.add(input);
    h.send.mockImplementationOnce(async () => { h.write.mockRejectedValueOnce(new Error("synthetic settlement failure")); return "sent"; });
    await expect(h.queue.flush()).rejects.toThrow(/settlement failure/);
    expect(h.disk().items[0].state).toBe("uncertain");
    await h.queue.flush(); expect(h.send).toHaveBeenCalledOnce();
  });
  it("serializes add/flush and ignores reconnect storms while preserving additions", async () => {
    const h = harness(); await h.queue.add(input);
    const gate = deferred<QueueOutcome>();
    const dispatched = deferred<void>();
    h.send.mockImplementationOnce(async () => { dispatched.resolve(); return gate.promise; });
    const flushing = h.queue.flush(); await dispatched.promise;
    await Promise.all([h.queue.add({ ...input, args: { body: "new reply" } }), ...Array.from({ length: 100 }, () => h.queue.flush())]);
    expect(h.send).toHaveBeenCalledOnce();
    gate.resolve("sent"); await flushing;
    expect(h.send).toHaveBeenCalledTimes(2);
    expect(h.items()).toEqual([]);
  });
  it("rechecks the live owner for each dispatch and leaves the former owner's entries waiting", async () => {
    const h = harness(); await h.queue.add(input); await h.queue.add(input);
    h.send.mockImplementationOnce(async () => { h.user(B); return "sent"; });
    await h.queue.flush(); expect(h.send).toHaveBeenCalledOnce();
    expect(h.items()).toHaveLength(1); expect(h.items()[0].owner).toBe(A);
    h.user(A); await h.queue.flush(); expect(h.items()).toEqual([]);
  });
  it("reverts to queued only when the sender explicitly confirms no dispatch", async () => {
    const h = harness(); await h.queue.add(input);
    h.send.mockResolvedValueOnce("not-dispatched");
    await h.queue.flush(); expect(h.items()[0].state).toBe("queued");
    await h.queue.flush(); expect(h.items()).toEqual([]);
  });
  it("drops a definitive refusal without retry and gives a redacted notice", async () => {
    const h = harness(); await h.queue.add(input);
    h.send.mockResolvedValueOnce({ refused: "synthetic-sensitive-server-detail" });
    await h.queue.flush(); await h.queue.flush();
    expect(h.send).toHaveBeenCalledOnce(); expect(h.items()).toEqual([]);
    expect(JSON.stringify(h.notice.mock.calls)).not.toContain("sensitive-server-detail");
  });
  it("allows only the owner to acknowledge uncertainty, never resends, and retains it on storage failure", async () => {
    const h = harness({ version: 3, items: [entry({ state: "uncertain" })] });
    h.user(B); expect(await h.queue.acknowledge("fixture-1")).toBe(false);
    h.user(A); h.write.mockRejectedValueOnce(new Error("load save failure"));
    await expect(h.queue.acknowledge("fixture-1")).rejects.toThrow();
    expect(h.items()).toHaveLength(1);
    expect(await h.queue.acknowledge("fixture-1")).toBe(true);
    expect(h.items()).toEqual([]); expect(h.send).not.toHaveBeenCalled();
  });
});


it("uses only allowlisted reconciliation destinations and UUID references", () => {
  expect(queueReviewTarget(entry({ args: { id: A } }))).toEqual({ path: `/admin/support/${A}`, reference: A });
  expect(queueReviewTarget(entry({ args: { id: "https://example.invalid", body: "private fixture" } }))).toEqual({ path: "/admin/support", reference: null });
  expect(queueReviewTarget(entry({ kind: "rpc", name: "staff_decide_appeal", args: { p_appeal_id: B } }))).toEqual({ path: "/admin/appeals", reference: B });
  expect(queueReviewTarget(entry({ name: "unknown", args: { path: "//example.invalid" } }))).toEqual({ path: "/admin", reference: null });
});
