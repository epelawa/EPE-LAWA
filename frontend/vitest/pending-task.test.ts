import { afterEach, describe, expect, it, vi } from "vitest";
import { observePendingTask, singleFlight } from "../apps/mobile/src/lib/pending-task";

afterEach(() => vi.useRealTimers());
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
describe("non-cancelling setup lifecycle", () => {
  it("reports the deadline but recovers when the same setup eventually succeeds", async () => {
    vi.useFakeTimers();
    const job = deferred<number>();
    const callbacks = { timeoutMs: 30_000, onTimeout: vi.fn(), onSuccess: vi.fn(), onError: vi.fn() };
    observePendingTask(job.promise, callbacks);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(callbacks.onTimeout).toHaveBeenCalledOnce();
    job.resolve(7);
    await job.promise;
    expect(callbacks.onSuccess).toHaveBeenCalledWith(7);
    expect(callbacks.onError).not.toHaveBeenCalled();
  });
  it("never changes UI after leaving/changing account, and clears the timer", async () => {
    vi.useFakeTimers();
    const job = deferred<number>();
    const callbacks = { timeoutMs: 30, onTimeout: vi.fn(), onSuccess: vi.fn(), onError: vi.fn() };
    observePendingTask(job.promise, callbacks)();
    job.resolve(9);
    await vi.runAllTimersAsync();
    expect(callbacks.onSuccess).not.toHaveBeenCalled();
    expect(callbacks.onTimeout).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });
  it("coalesces retries per identity, not across identities, and allows retry after failure", async () => {
    const job = deferred<number>();
    const work = vi.fn((id: string) => id === "a" ? job.promise : Promise.resolve(2));
    const run = singleFlight(work);
    const first = run("a");
    expect(run("a")).toBe(first);
    expect(await run("b")).toBe(2);
    job.reject(new Error("offline"));
    await expect(first).rejects.toThrow("offline");
    work.mockResolvedValueOnce(3);
    expect(await run("a")).toBe(3);
    expect(work).toHaveBeenCalledTimes(3);
  });
  it("settles before the deadline with no spurious timeout", async () => {
    vi.useFakeTimers();
    const callbacks = { timeoutMs: 30, onTimeout: vi.fn(), onSuccess: vi.fn(), onError: vi.fn() };
    observePendingTask(Promise.reject(new Error("forbidden")), callbacks);
    await vi.runAllTimersAsync();
    expect(callbacks.onError).toHaveBeenCalledOnce();
    expect(callbacks.onTimeout).not.toHaveBeenCalled();
  });
});
