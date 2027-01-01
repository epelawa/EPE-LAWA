import { beforeEach, expect, it, vi } from "vitest";
const io = vi.hoisted(() => ({
  files: new Map<string, string>(),
  fail: "" as string,
  calls: [] as string[],
  pendingWrite: null as Promise<void> | null,
}));
vi.mock("../apps/mobile/node_modules/expo-file-system", () => ({
  Paths: { document: "private-fixture-document" },
  File: class {
    uri: string;
    constructor(_directory: string, name: string) { this.uri = name; }
    get exists() { return io.files.has(this.uri); }
    get size() { return (io.files.get(this.uri)?.length ?? 0) * 3; }
    async text() {
      if (io.fail === "read") throw new Error("synthetic read failure");
      return io.files.get(this.uri) ?? "";
    }
    async create() {
      io.calls.push("create");
      if (io.fail === "create") throw new Error("synthetic create failure");
      io.files.set(this.uri, "");
    }
    async write(value: string) {
      io.calls.push("write");
      if (io.pendingWrite) await io.pendingWrite;
      if (io.fail === "write") throw new Error("synthetic write failure");
      io.files.set(this.uri, value);
    }
    async move(target: { uri: string }, options: { overwrite: boolean }) {
      io.calls.push("move");
      expect(options).toEqual({ overwrite: true });
      if (io.fail === "move") throw new Error("synthetic move failure");
      io.files.set(target.uri, io.files.get(this.uri)!);
      io.files.delete(this.uri);
      this.uri = target.uri;
    }
  },
}));
import { readAdminQueue, writeAdminQueue } from "../apps/mobile/src/features/admin/offline-queue-storage";
const current = "epelawa-admin-offline-queue.v3.json";
const legacy = "epelawa-admin-offline-queue.v2.json";
const document = { version: 3 as const, items: [] };
beforeEach(() => { io.files.clear(); io.calls = []; io.fail = ""; io.pendingWrite = null; });

it("distinguishes a missing queue from malformed or inaccessible storage", async () => {
  expect(await readAdminQueue()).toBe(null);
  io.files.set(current, "{malformed");
  await expect(readAdminQueue()).rejects.toThrow();
  io.fail = "read";
  await expect(readAdminQueue()).rejects.toThrow(/read failure/);
  expect(io.calls).toEqual([]);
});
it("does not treat a literal JSON null file as an absent queue", async () => {
  io.files.set(current, "null");
  await expect(readAdminQueue()).rejects.toThrow(/invalid/);
});
it("migrates owned legacy entries as uncertain, retains the old file, and gives v3 precedence", async () => {
  const old = { id: "fixture", owner: "00000000-0000-4000-8000-000000000001", state: "queued", kind: "action", name: "support.reply", args: {}, at: 1_800_000_000_000 };
  io.files.set(legacy, JSON.stringify([old]));
  expect(await readAdminQueue()).toEqual({ version: 3, items: [{ ...old, state: "uncertain" }] });
  await writeAdminQueue(document);
  expect(await readAdminQueue()).toEqual(document);
  expect(io.files.has(legacy)).toBe(true);
});
it("rejects malformed legacy storage instead of silently clearing it", async () => {
  io.files.set(legacy, JSON.stringify({ items: [] }));
  await expect(readAdminQueue()).rejects.toThrow(/could not be read/);
});
it.each(["create", "write", "move"])("propagates %s failure and preserves the last committed queue", async (stage) => {
  io.files.set(current, '{"version":3,"items":[],"fixture":"before"}');
  const before = io.files.get(current);
  io.fail = stage;
  await expect(writeAdminQueue(document)).rejects.toThrow(/synthetic/);
  expect(io.files.get(current)).toBe(before);
});
it("awaits writing before moving the replacement over the committed document", async () => {
  let release!: () => void;
  io.pendingWrite = new Promise<void>((resolve) => { release = resolve; });
  io.files.set(current, JSON.stringify({ fixture: "before" }));
  const write = writeAdminQueue(document);
  await vi.waitFor(() => expect(io.calls).toEqual(["create", "write"]));
  expect(io.files.get(current)).toContain("before");
  release(); await write;
  expect(io.calls).toEqual(["create", "write", "move"]);
  expect(await readAdminQueue()).toEqual(document);
});
it("bounds file reads and replacement writes", async () => {
  io.files.set(current, "x".repeat(3_000_000));
  await expect(readAdminQueue()).rejects.toThrow(/too large/);
  const oversized = { version: 3 as const, items: [], extra: "x".repeat(3_000_000) };
  await expect(writeAdminQueue(oversized)).rejects.toThrow(/storage budget/);
  expect(io.calls).toEqual([]);
});
