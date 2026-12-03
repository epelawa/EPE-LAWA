/**
 * Website API client (signup, map assistant, push registration).
 *
 * Every request:
 *  - targets the canonical apex origin from config (never `www`, which
 *    redirects and would drop a POST body);
 *  - goes through `expo/fetch` with `credentials: "omit"`, so OkHttp sends no
 *    cookie header — the website only accepts the sanctioned app when the
 *    request carries `x-epelawa-app: mobile` and no cookie / sec-fetch-site;
 *  - has a hard timeout, and a bounded retry with backoff for idempotent calls;
 *  - converts 503 maintenance, 429 rate limits, 5xx and transport failures
 *    into a typed `AppError` instead of a generic "network error".
 */
import { fetch as expoFetch } from "expo/fetch";
import { SITE_ORIGIN } from "./config";
import { AppError, toAppError } from "./errors";

export const APP_HEADER = { "x-epelawa-app": "mobile" } as const;

export type SiteRequestOptions = {
  method?: "GET" | "POST" | "DELETE";
  body?: unknown;
  accessToken?: string | null;
  /** A full Authorization header value; takes precedence over accessToken. */
  authorization?: string;
  /** Abort after this many milliseconds (default 15 s). */
  timeoutMs?: number;
  /** Extra attempts for transport failures / 5xx. Only for idempotent calls. */
  retries?: number;
  signal?: AbortSignal;
  source?: string;
  /** Streaming body: keep the caller's abort signal wired after headers arrive. */
  stream?: boolean;
};

export type SiteResponse<T> = { status: number; ok: boolean; data: T | null; response: Response };

/** An AbortSignal that fires on timeout or when `outer` aborts. */
export function deadline(
  timeoutMs: number,
  outer?: AbortSignal,
): { signal: AbortSignal; clear: () => void; clearTimer: () => void; timedOut: () => boolean } {
  const controller = new AbortController();
  let expired = false;
  const timer = setTimeout(() => {
    expired = true;
    controller.abort();
  }, timeoutMs);
  const onAbort = () => controller.abort();
  if (outer) {
    if (outer.aborted) controller.abort();
    else outer.addEventListener("abort", onAbort);
  }
  return {
    signal: controller.signal,
    clear: () => {
      clearTimeout(timer);
      outer?.removeEventListener("abort", onAbort);
    },
    clearTimer: () => clearTimeout(timer),
    timedOut: () => expired,
  };
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function retryAfter(response: Response): number | undefined {
  const raw = response.headers.get("retry-after");
  if (!raw) return undefined;
  const seconds = Number(raw);
  return Number.isFinite(seconds) ? Math.min(seconds, 120) * 1000 : undefined;
}

/**
 * Open a request to the website and return the raw response (used by the
 * streaming map assistant). Status-based errors (503/429/5xx) are thrown.
 */
export async function siteFetch(path: string, options: SiteRequestOptions = {}): Promise<Response> {
  const { method = "GET", body, accessToken, authorization, timeoutMs = 15_000, retries = 0, signal, source = path, stream = false } = options;
  let attempt = 0;
  for (;;) {
    const timer = deadline(timeoutMs, signal);
    let streaming = false;
    try {
      const headers: Record<string, string> = { accept: "application/json", ...APP_HEADER };
      if (body !== undefined) headers["content-type"] = "application/json";
      if (authorization) headers.authorization = authorization;
      else if (accessToken) headers.authorization = `Bearer ${accessToken}`;
      const response = (await expoFetch(`${SITE_ORIGIN}${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        credentials: "omit",
        signal: timer.signal,
      })) as unknown as Response;
      if (response.status === 503) {
        // Maintenance mode answers {error:"temporarily_unavailable"}; other 503s
        // carry a user-safe explanation (e.g. "verification is unavailable").
        const data = (await response.json().catch(() => null)) as { error?: string } | null;
        const message = typeof data?.error === "string" ? data.error : undefined;
        if (!message || message === "temporarily_unavailable") {
          throw new AppError("maintenance", source, { status: 503, retryAfterMs: retryAfter(response) });
        }
        throw new AppError("server", source, { status: 503, serverMessage: message });
      }
      if (response.status === 429) {
        const data = (await response.json().catch(() => null)) as { error?: string } | null;
        throw new AppError("rate_limited", source, {
          status: 429,
          retryAfterMs: retryAfter(response),
          serverMessage: typeof data?.error === "string" ? data.error : undefined,
        });
      }
      if (response.status >= 500) {
        const data = (await response.json().catch(() => null)) as { error?: string } | null;
        throw new AppError("server", source, { status: response.status, serverMessage: typeof data?.error === "string" ? data.error : undefined });
      }
      if (stream) {
        // Headers arrived: the stream may outlive the connect timeout, but a
        // person pressing "stop" must still cancel it.
        timer.clearTimer();
        streaming = true;
      }
      return response;
    } catch (error) {
      const appError =
        error instanceof AppError
          ? error
          : signal?.aborted
            ? new AppError("unknown", source, { code: "aborted" })
            : timer.timedOut()
              ? new AppError("timeout", source)
              : toAppError(error, source);
      const transient = appError.kind === "offline" || appError.kind === "timeout" || (appError.kind === "server" && !appError.serverMessage);
      if (!transient || attempt >= retries || signal?.aborted) throw appError;
      attempt += 1;
      await sleep(Math.min(4_000, 600 * 2 ** (attempt - 1)));
    } finally {
      if (!streaming) timer.clear();
    }
  }
}

/** JSON request to the website. 4xx responses are returned (with their JSON) for the caller to explain. */
export async function siteRequest<T>(path: string, options: SiteRequestOptions = {}): Promise<SiteResponse<T>> {
  const response = await siteFetch(path, options);
  const data = (await response.json().catch(() => null)) as T | null;
  return { status: response.status, ok: response.ok, data, response };
}
