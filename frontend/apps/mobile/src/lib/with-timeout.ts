/**
 * Startup must never hang on a slow phone or a bad network: every step that
 * gates the first screen is raced against a deadline and falls back.
 */
export function withTimeout<T>(work: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise<T>((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve(fallback);
      }
    }, ms);
    work.then(
      (value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(value);
      },
      () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(fallback);
      },
    );
  });
}

/** Raised by withDeadline: the work took longer than its budget. */
export class DeadlineError extends Error {
  readonly kind = "timeout" as const;
  constructor(readonly label: string, readonly ms: number) {
    // "timed out" makes toAppError classify it as a timeout (errors.ts).
    super(`${label} timed out after ${Math.round(ms / 1000)}s`);
    this.name = "DeadlineError";
  }
}

/**
 * Like withTimeout, but fails instead of falling back, so the caller can show an
 * error, retry, or log what was slow. An abort signal ends the wait early too.
 * The work itself is not cancelled (a promise can't be); the caller ignores its result.
 */
export function withDeadline<T>(work: Promise<T>, ms: number, label: string, signal?: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const done = () => {
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
    };
    const onAbort = () => {
      if (settled) return;
      done();
      reject(new DOMExceptionLike("Aborted", "AbortError"));
    };
    const timer = setTimeout(() => {
      if (settled) return;
      done();
      reject(new DeadlineError(label, ms));
    }, ms);
    if (signal?.aborted) {
      onAbort();
      return;
    }
    signal?.addEventListener("abort", onAbort);
    work.then(
      (value) => { if (!settled) { done(); resolve(value); } },
      (error: unknown) => { if (!settled) { done(); reject(error); } },
    );
  });
}

class DOMExceptionLike extends Error {
  constructor(message: string, name: string) {
    super(message);
    this.name = name;
  }
}

export function isAbort(error: unknown): boolean {
  return error instanceof Error && error.name === "AbortError";
}

export function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => { clearTimeout(timer); resolve(); }, { once: true });
  });
}

/**
 * Hands the JS thread back to React Native for one turn of the event loop.
 * Long chains of awaited pure-JS work (key generation, decryption) otherwise run
 * as one unbroken microtask chain: taps, typing and the back button wait until
 * the whole chain is done, and the screen looks frozen.
 */
export function yieldToUi(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}
