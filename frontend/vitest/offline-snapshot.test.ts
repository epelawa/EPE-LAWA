import { describe, expect, it } from "vitest";
import { boundedOfflineSnapshot, utf8Bytes } from "../apps/mobile/src/lib/offline-snapshot";

const identity = { savedAt: 1_000, version: "isolated-test-build" };
const query = (data: string, at = 1) => ({ queryKey: ["article", String(at)], state: { data, dataUpdatedAt: at } });
const size = (value: unknown) => Buffer.byteLength(JSON.stringify(value), "utf8");

describe("offline snapshot byte budget", () => {
  it("matches UTF-8 for ASCII, combining marks, Yorùbá, astral and unpaired surrogates", () => {
    for (const text of ["", "abc", "àáẹ́ọ̀ṣù", "\u0000\n\"\\", "\ud83c\uddf3\ud83c\uddec", "\ud800", "\udc00", "\ud800x\udc00"]) {
      expect(utf8Bytes(text)).toBe(Buffer.byteLength(text, "utf8"));
      expect(utf8Bytes(JSON.stringify(text))).toBe(size(text));
    }
  });

  it("includes envelope, escaping, commas and multibyte text at an exact boundary", () => {
    const queries = [query("à\n\"\\", 2), query("\ud83d\ude00", 1)];
    const full = boundedOfflineSnapshot(queries, identity)!;
    expect(boundedOfflineSnapshot(queries, identity, size(full))).toEqual(full);
    const less = boundedOfflineSnapshot(queries, identity, size(full) - 1)!;
    expect(less.state.queries).toHaveLength(1);
    expect(size(less)).toBeLessThanOrEqual(size(full) - 1);
  });

  it("sorts newest-first without mutating query-cache order", () => {
    const queries = [query("old", 1), query("new", 3), query("middle", 2)];
    const before = JSON.stringify(queries);
    expect(boundedOfflineSnapshot(queries, identity)!.state.queries.map((q) => q.state.data)).toEqual(["new", "middle", "old"]);
    expect(JSON.stringify(queries)).toBe(before);
  });

  it("skips a too-large newest query while retaining smaller older reads", () => {
    const small = query("small", 1);
    const budget = size(boundedOfflineSnapshot([small], identity));
    const result = boundedOfflineSnapshot([small, query("x".repeat(1000), 2)], identity, budget)!;
    expect(result.state.queries).toEqual([small]);
    expect(size(result)).toBe(budget);
  });

  it("handles many mixed-size reads without exceeding the byte limit", () => {
    const queries = Array.from({ length: 300 }, (_, i) => query("ẹ".repeat(i), i));
    const result = boundedOfflineSnapshot(queries, identity, 8_000)!;
    expect(size(result)).toBeLessThanOrEqual(8_000);
    expect(result.state.queries.length).toBeGreaterThan(0);
    expect(result.state.queries.length).toBeLessThan(queries.length);
    expect(result.state.mutations).toEqual([]);
  });

  it("returns no file for empty, wholly oversized or unusable budgets", () => {
    expect(boundedOfflineSnapshot([], identity)).toBeNull();
    for (const limit of [0, -1, NaN, Infinity, 1]) {
      expect(boundedOfflineSnapshot([query("public")], identity, limit)).toBeNull();
    }
  });

  it("skips corrupt query metadata instead of failing the entire background save", () => {
    const corrupt = { ...query("public"), cyclic: null as unknown };
    corrupt.cyclic = corrupt;
    expect(boundedOfflineSnapshot([corrupt, query("good", 2)], identity)!.state.queries).toEqual([query("good", 2)]);
  });
});
