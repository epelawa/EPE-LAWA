import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const io = vi.hoisted(() => ({ fetch: vi.fn() }));
vi.mock("../apps/mobile/node_modules/expo/build/winter/fetch/index.js", () => ({ fetch: io.fetch }));
vi.mock("../apps/mobile/src/lib/config", () => ({ SITE_ORIGIN: "https://mobile-http.example.invalid" }));
import { releaseSiteResponse, siteFetch, siteRequest } from "../apps/mobile/src/lib/http";

function observe<T>(work: Promise<T>) {
  const result = { settled: false, value: undefined as T | undefined, error: undefined as unknown };
  void work.then((value) => { result.value = value; result.settled = true; }, (error) => { result.error = error; result.settled = true; });
  return result;
}
const ok = () => new Response(JSON.stringify({ ok: true }), { headers: { "content-type": "application/json" } });

beforeEach(() => { vi.useFakeTimers(); io.fetch.mockReset(); });
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); });

describe("mobile HTTP attempt bounds", () => {
  it("bounds a successful response whose JSON body never finishes", async () => {
    io.fetch.mockResolvedValue({ status: 200, ok: true, json: () => new Promise(() => {}) });
    const result = observe(siteRequest("/api/synthetic", { timeoutMs: 100 }));
    await vi.advanceTimersByTimeAsync(101);
    expect(result.settled).toBe(true);
    expect(result.error).toMatchObject({ kind: "timeout" });
  });

  it("bounds fetch even when the native transport ignores abort", async () => {
    io.fetch.mockImplementation(() => new Promise(() => {}));
    const result = observe(siteFetch("/api/synthetic", { timeoutMs: 100 }));
    await vi.advanceTimersByTimeAsync(101);
    expect(result.settled).toBe(true);
    expect(result.error).toMatchObject({ kind: "timeout" });
  });

  it("never dispatches an already cancelled request", async () => {
    io.fetch.mockResolvedValue(ok());
    const abort = new AbortController();
    abort.abort();
    const result = observe(siteRequest("/api/synthetic", { signal: abort.signal }));
    await vi.advanceTimersByTimeAsync(0);
    expect(result.error).toMatchObject({ code: "aborted" });
    expect(io.fetch).not.toHaveBeenCalled();
  });

  it("does not retry a POST after an ambiguous transport failure", async () => {
    io.fetch.mockRejectedValueOnce(new TypeError("Failed to fetch")).mockResolvedValue(ok());
    const result = observe(siteRequest("/api/synthetic", { method: "POST", retries: 2, body: { synthetic: true } }));
    await vi.advanceTimersByTimeAsync(2_000);
    expect(io.fetch).toHaveBeenCalledTimes(1);
    expect(result.error).toMatchObject({ kind: "offline", code: "outcome_unknown" });
  });
});


describe("mobile HTTP retry, cancellation and response contracts", () => {
  it("keeps the configured origin, app marker, JSON and cookie omission", async () => {
    io.fetch.mockResolvedValue(ok());
    const response = await siteRequest("/api/synthetic", { method: "POST", body: { synthetic: true }, accessToken: "synthetic-access" });
    expect(response.data).toEqual({ ok: true });
    expect(io.fetch).toHaveBeenCalledWith("https://mobile-http.example.invalid/api/synthetic", expect.objectContaining({
      method: "POST", body: '{"synthetic":true}', credentials: "omit",
      headers: { accept: "application/json", "content-type": "application/json", "x-epelawa-app": "mobile", authorization: "Bearer synthetic-access" },
    }));
    expect(vi.getTimerCount()).toBe(0);
  });

  it("keeps explicit authorization precedence without sending cookies", async () => {
    io.fetch.mockResolvedValue(ok());
    await siteRequest("/api/synthetic", { accessToken: "synthetic-access", authorization: "Bearer synthetic-override" });
    expect(io.fetch.mock.calls[0][1].headers.authorization).toBe("Bearer synthetic-override");
    expect(io.fetch.mock.calls[0][1].credentials).toBe("omit");
  });

  it("caps GET retries at two with finite backoff and clears every timer", async () => {
    io.fetch.mockRejectedValue(new TypeError("Failed to fetch"));
    const result = observe(siteRequest("/api/synthetic", { retries: 999 }));
    await vi.advanceTimersByTimeAsync(5_000);
    expect(io.fetch).toHaveBeenCalledTimes(3);
    expect(result.error).toMatchObject({ kind: "offline" });
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each([NaN, Infinity, -1, 0.9])("does not turn invalid retry count %s into an unbounded loop", async (retries) => {
    io.fetch.mockRejectedValue(new TypeError("Failed to fetch"));
    const result = observe(siteRequest("/api/synthetic", { retries }));
    await vi.advanceTimersByTimeAsync(5_000);
    expect(io.fetch).toHaveBeenCalledTimes(1);
    expect(result.error).toMatchObject({ kind: "offline" });
  });

  it.each(["POST", "DELETE"] as const)("does not retry %s on a server failure", async (method) => {
    io.fetch.mockImplementation(async () => new Response("{}", { status: 500 }));
    const result = observe(siteRequest("/api/synthetic", { method, retries: 2 }));
    await vi.advanceTimersByTimeAsync(5_000);
    expect(io.fetch).toHaveBeenCalledTimes(1);
    expect(result.error).toMatchObject({ kind: "server", status: 500 });
  });

  it("stops immediately when cancelled during GET backoff", async () => {
    io.fetch.mockRejectedValue(new TypeError("Failed to fetch"));
    const abort = new AbortController();
    const result = observe(siteRequest("/api/synthetic", { retries: 2, signal: abort.signal }));
    await vi.advanceTimersByTimeAsync(1);
    abort.abort();
    await vi.advanceTimersByTimeAsync(0);
    expect(result.error).toMatchObject({ code: "aborted" });
    expect(io.fetch).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("aborts an in-flight read and does not retry cancellation", async () => {
    io.fetch.mockImplementation(() => new Promise(() => {}));
    const abort = new AbortController();
    const result = observe(siteRequest("/api/synthetic", { retries: 2, signal: abort.signal }));
    abort.abort();
    await vi.advanceTimersByTimeAsync(0);
    expect(result.error).toMatchObject({ code: "aborted" });
    expect(io.fetch.mock.calls[0][1].signal.aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("marks a cancelled in-flight write as uncertain rather than safe to replay", async () => {
    io.fetch.mockImplementation(() => new Promise(() => {}));
    const abort = new AbortController();
    const result = observe(siteRequest("/api/synthetic", { method: "DELETE", signal: abort.signal }));
    abort.abort();
    await vi.advanceTimersByTimeAsync(0);
    expect(result.error).toMatchObject({ code: "outcome_unknown" });
    expect(io.fetch).toHaveBeenCalledTimes(1);
  });

  it("shares one deadline across header and JSON waits", async () => {
    io.fetch.mockImplementation(() => new Promise((resolve) => setTimeout(() => resolve({ status: 200, ok: true, json: () => new Promise(() => {}) }), 60)));
    const result = observe(siteRequest("/api/synthetic", { method: "POST", timeoutMs: 100 }));
    await vi.advanceTimersByTimeAsync(101);
    expect(result.error).toMatchObject({ kind: "timeout", code: "outcome_unknown" });
    expect(io.fetch.mock.calls[0][1].signal.aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each([429, 500, 503])("also bounds the error JSON body for HTTP %s", async (status) => {
    io.fetch.mockResolvedValue({ status, json: () => new Promise(() => {}) });
    const result = observe(siteRequest("/api/synthetic", { timeoutMs: 100 }));
    await vi.advanceTimersByTimeAsync(101);
    expect(result.error).toMatchObject({ kind: "timeout" });
  });

  it("returns 4xx data once instead of retrying a refusal", async () => {
    io.fetch.mockResolvedValue(new Response('{"error":"synthetic refusal"}', { status: 403 }));
    const result = await siteRequest("/api/synthetic", { retries: 2 });
    expect(result).toMatchObject({ status: 403, ok: false, data: { error: "synthetic refusal" } });
    expect(io.fetch).toHaveBeenCalledTimes(1);
  });

  it("retains null for malformed JSON, but never converts transport failure to empty success", async () => {
    io.fetch.mockResolvedValueOnce(new Response("not JSON"));
    expect((await siteRequest("/api/synthetic")).data).toBeNull();
    io.fetch.mockResolvedValueOnce({ status: 200, ok: true, json: async () => { throw new TypeError("Failed to fetch"); } });
    await expect(siteRequest("/api/synthetic", { method: "POST" })).rejects.toMatchObject({ kind: "offline", code: "outcome_unknown" });
  });

  it("retries a transient GET body failure within the same finite policy", async () => {
    io.fetch.mockResolvedValueOnce({ status: 200, ok: true, json: async () => { throw new TypeError("Failed to fetch"); } }).mockResolvedValueOnce(ok());
    const result = observe(siteRequest("/api/synthetic", { retries: 1 }));
    await vi.advanceTimersByTimeAsync(601);
    expect(result.value?.data).toEqual({ ok: true });
    expect(io.fetch).toHaveBeenCalledTimes(2);
  });

  it("does not retry rate limiting or maintenance and bounds Retry-After", async () => {
    io.fetch.mockResolvedValueOnce(new Response("{}", { status: 429, headers: { "retry-after": "999" } }));
    await expect(siteRequest("/api/synthetic", { retries: 2 })).rejects.toMatchObject({ kind: "rate_limited", retryAfterMs: 120_000 });
    io.fetch.mockResolvedValueOnce(new Response("{}", { status: 503, headers: { "retry-after": "-5" } }));
    await expect(siteRequest("/api/synthetic", { retries: 2 })).rejects.toMatchObject({ kind: "maintenance", retryAfterMs: undefined });
    expect(io.fetch).toHaveBeenCalledTimes(2);
  });

  it.each([NaN, Infinity, -1])("uses the finite default for invalid timeout %s", async (timeoutMs) => {
    io.fetch.mockImplementation(() => new Promise(() => {}));
    const result = observe(siteFetch("/api/synthetic", { timeoutMs }));
    await vi.advanceTimersByTimeAsync(14_999);
    expect(result.settled).toBe(false);
    await vi.advanceTimersByTimeAsync(2);
    expect(result.error).toMatchObject({ kind: "timeout" });
  });

  it("caps an oversized timeout at 120 seconds", async () => {
    io.fetch.mockImplementation(() => new Promise(() => {}));
    const result = observe(siteFetch("/api/synthetic", { timeoutMs: 10 ** 12 }));
    await vi.advanceTimersByTimeAsync(120_001);
    expect(result.error).toMatchObject({ kind: "timeout" });
  });

  it("handles a late native rejection after timeout without changing the result", async () => {
    let lateReject!: (reason: unknown) => void;
    io.fetch.mockImplementation(() => new Promise((_resolve, reject) => { lateReject = reject; }));
    const result = observe(siteFetch("/api/synthetic", { timeoutMs: 100 }));
    await vi.advanceTimersByTimeAsync(101);
    expect(result.error).toMatchObject({ kind: "timeout" });
    lateReject(new Error("late synthetic rejection"));
    await vi.advanceTimersByTimeAsync(0);
    expect(result.error).toMatchObject({ kind: "timeout" });
  });

  it("keeps streaming caller cancellation after headers without the connect timer", async () => {
    io.fetch.mockResolvedValue(ok());
    const abort = new AbortController();
    const response = await siteFetch("/api/synthetic", { stream: true, timeoutMs: 100, signal: abort.signal });
    const nativeSignal = io.fetch.mock.calls[0][1].signal as AbortSignal;
    await vi.advanceTimersByTimeAsync(1_000);
    expect(nativeSignal.aborted).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
    abort.abort();
    expect(nativeSignal.aborted).toBe(true);
    releaseSiteResponse(response);
  });

  it("detaches a completed stream's caller listener with idempotent release", async () => {
    io.fetch.mockResolvedValue(ok());
    const abort = new AbortController();
    const remove = vi.spyOn(abort.signal, "removeEventListener");
    const response = await siteFetch("/api/synthetic", { stream: true, signal: abort.signal });
    const nativeSignal = io.fetch.mock.calls[0][1].signal as AbortSignal;
    releaseSiteResponse(response); releaseSiteResponse(response);
    expect(remove).toHaveBeenCalledOnce();
    abort.abort();
    expect(nativeSignal.aborted).toBe(false);
  });

  it("never disables the JSON-body deadline when a caller passes stream:true", async () => {
    io.fetch.mockResolvedValue({ status: 200, ok: true, json: () => new Promise(() => {}) });
    const result = observe(siteRequest("/api/synthetic", { stream: true, timeoutMs: 100 }));
    await vi.advanceTimersByTimeAsync(101);
    expect(result.error).toMatchObject({ kind: "timeout" });
  });
});
