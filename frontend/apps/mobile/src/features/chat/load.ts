/**
 * How a chat screen loads its messages: every attempt has a deadline, one failed
 * attempt is retried quietly, and only then does the screen show "Couldn't load
 * messages" with a Retry button. Leaving the screen aborts whatever is in flight.
 */
import { reportError } from "../../lib/crash-guard";
import { toAppError } from "../../lib/errors";
import { isAbort, sleep, withDeadline } from "../../lib/with-timeout";

/** One attempt (request + decrypting the page) gets this long. */
export const LOAD_TIMEOUT_MS = 12_000;
/** The quiet second attempt waits this long first (a flaky signal often recovers). */
export const RETRY_DELAY_MS = 1_500;
/** "Connecting…" appears when an attempt is still running after this long. */
export const SLOW_AFTER_MS = 2_500;
/**
 * Whatever happens (chat details never arrive, keys never get ready…), a screen
 * with nothing to show stops waiting after this long and offers Retry.
 */
export const WATCHDOG_MS = LOAD_TIMEOUT_MS * 2 + RETRY_DELAY_MS + 2_000;
/** Setting up encryption keys on a phone for the first time is slower than a page load. */
export const DEVICE_TIMEOUT_MS = 30_000;

export type Attempt<T> = (signal: AbortSignal, attempt: number) => Promise<T>;

/**
 * Runs `work` with a deadline; on failure waits and runs it once more. Throws the
 * last error, or an AbortError when `signal` aborts (the caller ignores those).
 */
export async function loadWithRetry<T>(
  work: Attempt<T>,
  options: { signal: AbortSignal; label: string; timeoutMs?: number; retries?: number; retryDelayMs?: number; onRetry?: (error: unknown) => void },
): Promise<T> {
  const { signal, label, timeoutMs = LOAD_TIMEOUT_MS, retries = 1, retryDelayMs = RETRY_DELAY_MS } = options;
  let lastError: unknown = null;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    if (signal.aborted) throw abortError();
    try {
      return await withDeadline(work(signal, attempt), timeoutMs, label, signal);
    } catch (error) {
      if (signal.aborted || isAbort(error)) throw abortError();
      lastError = error;
      // Retrying can't fix "you're not allowed" or "it doesn't exist".
      const kind = toAppError(error).kind;
      if (kind === "forbidden" || kind === "not_found" || kind === "invalid" || kind === "config") break;
      if (attempt < retries) {
        options.onRetry?.(error);
        await sleep(retryDelayMs, signal);
      }
    }
  }
  throw lastError;
}

function abortError(): Error {
  const error = new Error("Aborted");
  error.name = "AbortError";
  return error;
}

/**
 * Logs a chat loading problem with what failed, where, and on which try. It goes
 * to the console in development and to Admin → App problems in release builds.
 * No message text or account id is included.
 */
export function logChatError(step: string, error: unknown, context: { chat: string; e2ee?: boolean; attempt?: number; cached?: boolean }): void {
  if (isAbort(error)) return;
  const app = toAppError(error, step);
  // Being offline is the phone's state, not an app fault: the screen already shows the
  // saved copy and the offline badge, so it is not sent to App problems.
  if (app.kind === "offline") {
    if (__DEV__) console.info(`[chat] ${step} offline (chat ${context.chat.slice(0, 8)})`);
    return;
  }
  const detail = [
    `step=${step}`,
    `kind=${app.kind}`,
    app.code ? `code=${app.code}` : null,
    `chat=${context.chat.slice(0, 8)}`,
    context.e2ee === undefined ? null : `e2ee=${context.e2ee ? 1 : 0}`,
    context.attempt === undefined ? null : `attempt=${context.attempt + 1}`,
    context.cached === undefined ? null : `cached=${context.cached ? 1 : 0}`,
  ].filter(Boolean).join(" ");
  const original = error instanceof Error ? error.message : String(error);
  const wrapped = new Error(`${detail} · ${original}`.slice(0, 380));
  wrapped.name = "ChatLoadError";
  if (error instanceof Error && error.stack) wrapped.stack = error.stack;
  reportError(wrapped, `chat.${step}`);
}
