import { afterEach, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
const code = readFileSync(new URL("../apps/main/public/sw.js", import.meta.url), "utf8");
function worker() {
  const handlers = new Map();
  const deleted = vi.fn().mockResolvedValue(true);
  const match = vi.fn().mockResolvedValue(new Response("Explicitly saved offline copy"));
  const open = vi.fn().mockResolvedValue({ delete: deleted });
  const fetcher = vi.fn().mockResolvedValue(new Response("Current online story"));
  runInNewContext(code, {
    self: { addEventListener: (name: string, fn: unknown) => handlers.set(name, fn), location: { origin: "https://synthetic.invalid" } },
    caches: { match, open }, fetch: fetcher, URL, Response, AbortController, setTimeout, clearTimeout,
  });
  const request = (path = "/news/local-story", method = "GET", mode = "navigate") => {
    let result: Promise<Response> | undefined;
    handlers.get("fetch")({ request: { url: new URL(path, "https://synthetic.invalid").href, method, mode, signal: new AbortController().signal }, respondWith: (value: Promise<Response>) => { result = value; } });
    return result;
  };
  return { request, fetcher, match, open, deleted };
}
afterEach(() => vi.useRealTimers());
it("leaves private pages, assets, APIs, unsafe slugs, cross-origin and non-navigation/mutation requests alone", () => {
  const w = worker();
  for (const path of ["/dashboard", "/news", "/news/local-story/comments", "/news/local-story/cover", "/api/member", "/_next/static/a.js", "/news/Bad_Story", "https://elsewhere.invalid/news/local-story"]) expect(w.request(path)).toBeUndefined();
  expect(w.request("/news/local-story", "POST")).toBeUndefined();
  expect(w.request("/news/local-story", "GET", "cors")).toBeUndefined();
  expect(w.fetcher).not.toHaveBeenCalled(); expect(w.match).not.toHaveBeenCalled();
});
it("prefers current online text without opening/writing the offline cache", async () => {
  const w = worker();
  expect(await (await w.request())!.text()).toBe("Current online story");
  expect(w.match).not.toHaveBeenCalled(); expect(w.open).not.toHaveBeenCalled();
});
it.each([500, 502, 503])("uses only the explicitly saved copy for temporary %i, keyed by path not query", async (status) => {
  const w = worker(); w.fetcher.mockResolvedValue(new Response("unavailable", { status }));
  expect(await (await w.request("/news/local-story?utm_source=synthetic"))!.text()).toBe("Explicitly saved offline copy");
  expect(w.match).toHaveBeenCalledWith("/news/local-story", { cacheName: "epelawa-offline-stories-v1" });
  expect(w.open).not.toHaveBeenCalled();
});
it.each([401, 403, 429])("does not hide authoritative auth/rate refusal %i behind saved text", async (status) => {
  const w = worker(); w.fetcher.mockResolvedValue(new Response("refused", { status }));
  expect((await w.request())!.status).toBe(status); expect(w.match).not.toHaveBeenCalled();
});
it.each([404, 410])("removes the saved copy on online %i so it cannot reappear on the next offline visit", async (status) => {
  const w = worker(); w.fetcher.mockResolvedValue(new Response("removed", { status }));
  w.deleted.mockImplementation(async () => { w.match.mockResolvedValue(undefined); return true; });
  expect((await w.request())!.status).toBe(status); expect(w.deleted).toHaveBeenCalledWith("/news/local-story");
  w.fetcher.mockRejectedValue(new Error("offline"));
  const next = (await w.request())!;
  expect(next.status).toBe(503); expect(await next.text()).not.toContain("Explicitly saved offline copy");
});
it("does not turn denied/evicted browser storage into a blank screen or fabricate a successful saved story", async () => {
  const w = worker(); w.fetcher.mockRejectedValue(new Error("offline")); w.match.mockRejectedValue(new Error("storage denied"));
  const response = (await w.request())!;
  expect(response.status).toBe(503); expect(response.headers.get("cache-control")).toBe("no-store");
  expect(response.headers.get("content-security-policy")).toContain("default-src 'none'");
  expect(await response.text()).toContain("No saved copy could be opened");
});
it("still returns an online removal even if the browser cannot delete its stored copy", async () => {
  const w = worker(); w.fetcher.mockResolvedValue(new Response("removed", { status: 404 })); w.open.mockRejectedValue(new Error("denied"));
  expect((await w.request())!.status).toBe(404); expect(w.match).not.toHaveBeenCalled();
});
it("aborts hung network headers after eight seconds, serves the saved copy and clears timers", async () => {
  vi.useFakeTimers(); const w = worker();
  w.fetcher.mockImplementation(async (_request, options) => new Promise((_resolve, reject) => options.signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true })));
  const pending = w.request();
  await vi.advanceTimersByTimeAsync(8000);
  expect(await (await pending)!.text()).toBe("Explicitly saved offline copy");
  expect(w.fetcher.mock.calls[0][1].signal.aborted).toBe(true); expect(vi.getTimerCount()).toBe(0);
});
