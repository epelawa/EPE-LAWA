/** Coalesce callers without cancelling the shared work when one screen times out. */
export function singleFlight<K, T>(work: (key: K) => Promise<T>): (key: K) => Promise<T> {
  const pending = new Map<K, Promise<T>>();
  return (key) => {
    const existing = pending.get(key);
    if (existing) return existing;
    const task = Promise.resolve().then(() => work(key)).finally(() => {
      if (pending.get(key) === task) pending.delete(key);
    });
    pending.set(key, task);
    return task;
  };
}

/**
 * A UI deadline isn't a cancellation of storage/network/registration work.
 * Show the deadline error, but accept eventual success on the same live screen.
 * Detaching on unmount/identity change suppresses every later UI callback.
 */
export function observePendingTask<T>(
  work: Promise<T>,
  options: { timeoutMs: number; onTimeout: () => void; onSuccess: (value: T) => void; onError: (error: unknown) => void },
): () => void {
  let live = true;
  const timer = setTimeout(() => { if (live) options.onTimeout(); }, options.timeoutMs);
  void work.then(
    (value) => { clearTimeout(timer); if (live) options.onSuccess(value); },
    (error: unknown) => { clearTimeout(timer); if (live) options.onError(error); },
  );
  return () => { live = false; clearTimeout(timer); };
}
