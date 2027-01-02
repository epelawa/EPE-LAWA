import { beforeEach, expect, it, vi } from "vitest";
const io = vi.hoisted(() => ({ files: new Map<string, string>(), calls: [] as string[], fail: "", deletion: null as Promise<void> | null }));
vi.mock("../apps/mobile/node_modules/expo-file-system", () => ({
  Paths: { document: "private-fixture-document" },
  File: class {
    uri: string;
    constructor(_directory: string, name: string) { this.uri = name; }
    get exists() { return io.files.has(this.uri); }
    get size() { return Buffer.byteLength(io.files.get(this.uri) ?? "", "utf8"); }
    async text() { io.calls.push(`read:${this.uri}`); return io.files.get(this.uri)!; }
    async create() { io.calls.push("create"); if (io.fail === "create") throw new Error("synthetic create failure"); io.files.set(this.uri, ""); }
    async write(value: string) { io.calls.push("write"); if (io.fail === "write") throw new Error("synthetic write failure"); io.files.set(this.uri, value); }
    async move(target: { uri: string }, options: { overwrite: boolean }) {
      io.calls.push("move"); expect(options.overwrite).toBe(true);
      if (io.fail === "move") throw new Error("synthetic move failure");
      io.files.set(target.uri, io.files.get(this.uri)!); io.files.delete(this.uri); this.uri = target.uri;
    }
    async delete() {
      io.calls.push(`delete:${this.uri}`);
      if (io.deletion) await io.deletion;
      if (io.fail === this.uri) throw new Error("synthetic deletion failure");
      io.files.delete(this.uri);
    }
  },
}));
import { readOfflineSnapshot, removeLegacySnapshots, removeOfflineSnapshots, writeOfflineSnapshot } from "../apps/mobile/src/lib/offline-snapshot-store";
import { isPersistableKey } from "../apps/mobile/src/lib/snapshot-core";
import { WEATHER_PLACES } from "../apps/mobile/src/features/weather/places";
import { forecastQueryKey } from "../apps/mobile/src/features/weather/core";
const file = "epelawa-offline-cache-v3.json";
beforeEach(() => { io.files.clear(); io.calls = []; io.fail = ""; io.deletion = null; });
it.each(["create", "write", "move"])("propagates %s failure and preserves the committed snapshot", async (stage) => {
  io.files.set(file, "old"); io.fail = stage;
  await expect(writeOfflineSnapshot('{"fixture":"new"}')).rejects.toThrow(/synthetic/);
  expect(io.files.get(file)).toBe("old");
});
it("bounds UTF-8 reads before parsing and bounds writes before any file operation", async () => {
  io.files.set(file, "á".repeat(1_300_000));
  await expect(readOfflineSnapshot()).rejects.toThrow(/budget/);
  await expect(writeOfflineSnapshot("á".repeat(1_300_000))).rejects.toThrow(/budget/);
  expect(io.calls).toEqual([]);
});
it("rejects invalid JSON and preserves a successful exact replacement", async () => {
  io.files.set(file, "{malformed"); await expect(readOfflineSnapshot()).rejects.toThrow();
  await writeOfflineSnapshot('{"fixture":"new"}');
  expect(io.calls.slice(-3)).toEqual(["create", "write", "move"]);
  expect(await readOfflineSnapshot()).toEqual({ fixture: "new" });
});
it("clears only the explicit snapshot allowlist, including older private-copy formats", async () => {
  for (const name of [file, "epelawa-offline-cache-v3.pending.json", "epelawa-offline-cache-v2.json", "epelawa-offline-cache-v1.json", "epelawa-admin-offline-queue.v3.json", "epelawa-saved-stories.json", "picker-fixture.jpg"]) io.files.set(name, "fixture");
  await removeOfflineSnapshots();
  expect([...io.files.keys()]).toEqual(["epelawa-admin-offline-queue.v3.json", "epelawa-saved-stories.json", "picker-fixture.jpg"]);
});
it("awaits native deletion and reports any failure only after all allowed files were attempted", async () => {
  let release!: () => void;
  io.deletion = new Promise<void>((resolve) => { release = resolve; });
  io.files.set(file, "fixture"); io.files.set("epelawa-offline-cache-v2.json", "old");
  io.fail = file;
  const clearing = removeOfflineSnapshots();
  const outcome = clearing.catch(() => "incomplete");
  expect(io.calls).toEqual([`delete:${file}`]);
  release(); expect(await outcome).toBe("incomplete");
  expect(io.files.has("epelawa-offline-cache-v2.json")).toBe(false);
  expect(io.files.has(file)).toBe(true);
});
it("legacy cleanup never removes the current snapshot", async () => {
  io.files.set(file, "current"); io.files.set("epelawa-offline-cache-v2.json", "old");
  await removeLegacySnapshots(); expect([...io.files.keys()]).toEqual([file]);
});
it.each([
  ["square", "blocks", "fixture-member"], ["square", "unread"], ["thread", "fixture"],
  ["home", "future-private-subkey"], ["article", "fixture", "private"], ["article", "fixture", "body", {}],
  ["weather", "forecast-v2", "me", "latitude=6.580&longitude=3.980"],
  ["weather", "forecast-v2", "epe", "latitude=0.000&longitude=0.000"],
  ["weather", "forecast-v2", "none"], ["legal", "future-private-page"], ["radio", "private"],
  ["auth", "session"], ["account", "private"], ["news", "categories", "private"],
])("denies unreviewed/private query shape %#", (key) => { expect(isPersistableKey(key)).toBe(false); });
it("retains the reviewed public shape set, including every configured town but never device coordinates", () => {
  for (const key of [["home", "latest"], ["home", "trending"], ["news", "feed", "community", "week", "search"], ["discover", "businesses", "fixture", "food"], ["article", "fixture", "body", "fixture-id"], ["business", "fixture", "related", null], ["person", "fixture"], ["radio", "schedule"], ["legal", "edit", "privacy"], ["weather", "epe-v2"]]) expect(isPersistableKey(key), JSON.stringify(key)).toBe(true);
  for (const place of WEATHER_PLACES) expect(isPersistableKey(forecastQueryKey(place)), place.id).toBe(true);
});
