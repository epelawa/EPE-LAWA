/**
 * One error type for every network-facing call in the app.
 *
 * Supabase (PostgREST/Auth), the website's JSON APIs and plain transport
 * failures are all converted into an `AppError` with a `kind`. Screens never
 * show raw provider text: they pick honest, human copy from the kind, and the
 * query client decides from the kind whether a retry can possibly help.
 */

export type ErrorKind =
  | "offline" // transport unavailable / DNS / TLS; a write may still have reached the server
  | "timeout" // the server did not answer in time
  | "maintenance" // the website answered 503 temporarily_unavailable
  | "rate_limited" // 429 — wait, then try again
  | "auth" // the session is missing or expired
  | "forbidden" // RLS / permission refused this action
  | "not_found"
  | "conflict" // unique violation, e.g. already reported
  | "invalid" // the server rejected the input
  | "config" // the app build is missing its public configuration
  | "server" // 5xx or an unexpected server failure
  | "unknown";

export class AppError extends Error {
  readonly kind: ErrorKind;
  readonly source: string;
  readonly status?: number;
  readonly code?: string;
  /** Server-supplied, already user-safe message (website APIs only). */
  readonly serverMessage?: string;
  readonly retryAfterMs?: number;

  constructor(
    kind: ErrorKind,
    source: string,
    options: { status?: number; code?: string; serverMessage?: string; retryAfterMs?: number; cause?: unknown } = {},
  ) {
    super(`${source}:${kind}${options.code ? `:${options.code}` : ""}`);
    this.name = "AppError";
    this.kind = kind;
    this.source = source;
    this.status = options.status;
    this.code = options.code;
    this.serverMessage = options.serverMessage;
    this.retryAfterMs = options.retryAfterMs;
  }
}

export function isAppError(value: unknown): value is AppError {
  return value instanceof AppError;
}

const NETWORK_TEXT = /network request failed|failed to fetch|network ?error|unable to resolve host|could not connect|connection (?:refused|reset|abort)|internet connection appears to be offline|ssl|socket/i;
const TIMEOUT_TEXT = /timeout|timed out|aborterror|the operation was aborted/i;

type PostgrestLike = { code?: string | null; message?: string | null; details?: string | null; hint?: string | null; status?: number };

/** Map a Supabase (PostgREST / RPC / Auth) error object to an AppError. */
export function fromSupabase(error: PostgrestLike, source: string, status?: number): AppError {
  const code = (error.code ?? "").toString();
  const text = `${error.message ?? ""} ${error.details ?? ""}`;
  const httpStatus = status ?? error.status;
  const kind: ErrorKind = (() => {
    if (TIMEOUT_TEXT.test(text) || code === "57014") return "timeout";
    if (!code && NETWORK_TEXT.test(text)) return "offline";
    if (code === "PGRST301" || code === "PGRST302" || code === "PGRST303" || /jwt/i.test(text) || httpStatus === 401) return "auth";
    if (code === "42501" || httpStatus === 403) return "forbidden";
    if (code === "PGRST116" || httpStatus === 404) return "not_found";
    if (code === "23505" || httpStatus === 409) return "conflict";
    if (/^(22|23)/.test(code) || code === "P0001" || code === "PGRST204" || httpStatus === 400) return "invalid";
    if (httpStatus === 429) return "rate_limited";
    if (httpStatus === 503) return "maintenance";
    if (code.startsWith("PGRST0") || (httpStatus && httpStatus >= 500)) return "server";
    if (!code && !httpStatus) return "offline";
    return "unknown";
  })();
  return new AppError(kind, source, { code: code || undefined, status: httpStatus });
}

/** Normalise anything thrown into an AppError. */
export function toAppError(error: unknown, source = "request"): AppError {
  if (error instanceof AppError) return error;
  if (error && typeof error === "object" && ("code" in error || "details" in error || "hint" in error)) {
    return fromSupabase(error as PostgrestLike, source);
  }
  const text = error instanceof Error ? `${error.name} ${error.message}` : String(error ?? "");
  if (/SupabaseConfigurationError|configuration is missing/i.test(text)) return new AppError("config", source);
  if (TIMEOUT_TEXT.test(text)) return new AppError("timeout", source);
  if (NETWORK_TEXT.test(text) || error instanceof TypeError) return new AppError("offline", source);
  return new AppError("unknown", source);
}

/** Whether repeating the same request could reasonably succeed. */
export function isRetryable(error: unknown): boolean {
  const appError = toAppError(error);
  if (appError.code === "aborted" || appError.code === "outcome_unknown") return false;
  const kind = appError.kind;
  return kind === "offline" || kind === "timeout" || kind === "server" || kind === "unknown";
}

export type ErrorCopy = { title: string; note: string; icon: "cloud-offline-outline" | "time-outline" | "construct-outline" | "hourglass-outline" | "lock-closed-outline" | "alert-circle-outline" | "search-outline" | "settings-outline" };

/** Honest, human copy for each kind. Raw provider text never reaches the UI. */
export function errorCopy(error: unknown): ErrorCopy {
  const appError = toAppError(error);
  if (appError.code === "outcome_unknown") return {
    title: "Check whether your change was saved",
    note: "The connection ended before we could confirm the result. Refresh and check before trying again.",
    icon: "alert-circle-outline",
  };
  switch (appError.kind) {
    case "offline":
      return { title: "You're offline", note: "Check your mobile data or Wi-Fi, then try again.", icon: "cloud-offline-outline" };
    case "timeout":
      return { title: "This is taking too long", note: "The connection is slow right now. Try again in a moment.", icon: "time-outline" };
    case "maintenance":
      return { title: "EPE LAWA is being updated", note: "Some services are briefly paused for maintenance. Please try again shortly.", icon: "construct-outline" };
    case "rate_limited":
      return { title: "Please slow down a little", note: appError.serverMessage ?? "Too many requests in a short time. Wait a moment, then try again.", icon: "hourglass-outline" };
    case "auth":
      return { title: "Please sign in again", note: "Your session has ended. Sign in to continue.", icon: "lock-closed-outline" };
    case "forbidden":
      return { title: "Not available to your account", note: "Your account can't do this right now. An active member profile may be required.", icon: "lock-closed-outline" };
    case "not_found":
      return { title: "We couldn't find that", note: "It may have been moved or removed.", icon: "search-outline" };
    case "config":
      return { title: "App setup is incomplete", note: "This build is missing its public connection settings. Please update the app.", icon: "settings-outline" };
    case "conflict":
      return { title: "Already done", note: appError.serverMessage ?? "This has already been recorded.", icon: "alert-circle-outline" };
    case "invalid":
      return { title: "Check what you entered", note: appError.serverMessage ?? "Something in the request wasn't accepted.", icon: "alert-circle-outline" };
    default:
      return { title: "Something went wrong", note: "We couldn't load this just now. Please try again.", icon: "alert-circle-outline" };
  }
}

/** Short one-line message for inline form errors and toasts. */
export function errorMessage(error: unknown): string {
  const appError = toAppError(error);
  if (appError.serverMessage) return appError.serverMessage;
  const copy = errorCopy(appError);
  return `${copy.title}. ${copy.note}`;
}
