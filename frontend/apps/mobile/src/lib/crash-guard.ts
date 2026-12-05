/**
 * App-wide safety net. A JavaScript error outside React rendering (a timer, a
 * native callback, an event handler) is fatal in release builds by default and
 * closes the app. Here non-fatal errors are swallowed, and a "fatal" one is
 * only passed on when it happens during startup (when there is nothing to
 * recover); after the first screen the error boundaries handle it and the app
 * stays open. Errors are kept in a small in-memory ring for the
 * "Send feedback or report a problem" screen, and passed to the crash reporter
 * (lib/error-reporter.ts), which sends a short, anonymous copy to the owner.
 */
type Handler = (error: unknown, isFatal?: boolean) => void;
type ErrorUtilsShape = { getGlobalHandler: () => Handler; setGlobalHandler: (handler: Handler) => void };

const recent: Array<{ at: number; where: string; message: string }> = [];
let installed = false;
type Listener = (report: { where: string; message: string; stack: string | null }) => void;
let listener: Listener | null = null;

/** The crash reporter registers here once the app has started. */
export function onErrorReported(next: Listener | null): void {
  listener = next;
}
let appStarted = false;

export function reportError(error: unknown, where: string): void {
  const message = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  recent.unshift({ at: Date.now(), where, message: message.slice(0, 300) });
  recent.splice(10);
  if (__DEV__) console.warn(`[${where}]`, message);
  try {
    listener?.({ where, message: message.slice(0, 400), stack: error instanceof Error && typeof error.stack === "string" ? error.stack.slice(0, 2000) : null });
  } catch {
    // Reporting must never cause a second error.
  }
}

export function recentErrors(): ReadonlyArray<{ at: number; where: string; message: string }> {
  return recent;
}

/** Called once the first screen is on view. */
export function markAppStarted(): void {
  appStarted = true;
}

export function installCrashGuard(): void {
  if (installed) return;
  installed = true;
  const utils = (globalThis as { ErrorUtils?: ErrorUtilsShape }).ErrorUtils;
  if (!utils?.getGlobalHandler || !utils.setGlobalHandler) return;
  const original = utils.getGlobalHandler();
  utils.setGlobalHandler((error, isFatal) => {
    reportError(error, isFatal ? "fatal" : "global");
    // Development keeps the red box; release builds stay open once started.
    if (__DEV__ || (isFatal && !appStarted)) original(error, isFatal);
  });
}
