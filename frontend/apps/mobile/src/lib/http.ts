/**
 * Website API client. Uses only the configured canonical origin, the sanctioned
 * app header and credentials:omit. JSON requests bound headers AND body reads.
 * Only GET may retry automatically; a lost write response is not proof of failure.
 */
import { fetch as expoFetch } from "expo/fetch";
import { SITE_ORIGIN } from "./config";
import { AppError, toAppError } from "./errors";

export const APP_HEADER = { "x-epelawa-app": "mobile" } as const;
const DEFAULT_TIMEOUT_MS = 15_000;
const MAX_TIMEOUT_MS = 120_000;
const MAX_GET_RETRIES = 2;

export type SiteRequestOptions = {
  method?: "GET" | "POST" | "DELETE";
  body?: unknown;
  accessToken?: string | null;
  /** A full Authorization header value; takes precedence over accessToken. */
  authorization?: string;
  /** Per-attempt deadline, including JSON body reads. Default 15 s; capped at 120 s. */
  timeoutMs?: number;
  /** GET only: extra transient-failure attempts, capped at two. Writes never retry. */
  retries?: number;
  signal?: AbortSignal;
  source?: string;
  /** Raw streaming response: keep caller cancellation wired after headers. Release when done. */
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
  const timer = setTimeout(() => { expired = true; controller.abort(); }, timeoutMs);
  const onAbort = () => controller.abort();
  if (outer) {
    if (outer.aborted) controller.abort();
    else outer.addEventListener("abort", onAbort, { once: true });
  }
  return {
    signal: controller.signal,
    clear: () => { clearTimeout(timer); outer?.removeEventListener("abort", onAbort); },
    clearTimer: () => clearTimeout(timer),
    timedOut: () => expired,
  };
}

/** Cancellation ends backoff immediately; the request loop checks before dispatch. */
export function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const finish = () => { clearTimeout(timer); signal?.removeEventListener("abort", finish); resolve(); };
    const timer = setTimeout(finish, ms);
    if (signal?.aborted) finish();
    else signal?.addEventListener("abort", finish, { once: true });
  });
}

function aborted(): Error {
  const error = new Error("The operation was aborted");
  error.name = "AbortError";
  return error;
}

/** Stop waiting even if a native fetch/body reader fails to honor AbortSignal. */
function whileActive<T>(work: () => Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(aborted());
  return new Promise((resolve, reject) => {
    const onAbort = () => { signal.removeEventListener("abort", onAbort); reject(aborted()); };
    signal.addEventListener("abort", onAbort, { once: true });
    // Invoke synchronously inside try so a pre-dispatch serialization failure
    // cannot become a detached/unhandled promise rejection.
    try {
      work().then(
        (value) => { signal.removeEventListener("abort", onAbort); resolve(value); },
        (error: unknown) => { signal.removeEventListener("abort", onAbort); reject(error); },
      );
    } catch (error) { signal.removeEventListener("abort", onAbort); reject(error); }
  });
}

async function readJson(response: Response, signal: AbortSignal): Promise<unknown> {
  try { return await whileActive(() => response.json(), signal); }
  catch (error) {
    // Empty/malformed JSON retains the existing null response contract. A
    // timeout or transport failure must not masquerade as an empty success.
    if (!signal.aborted && error instanceof SyntaxError) return null;
    throw error;
  }
}

function retryAfter(response: Response): number | undefined {
  const raw = response.headers.get("retry-after");
  if (!raw) return undefined;
  const seconds = Number(raw);
  return Number.isFinite(seconds) && seconds >= 0 ? Math.min(seconds, 120) * 1000 : undefined;
}

const streamCleanup = new WeakMap<Response, () => void>();
/** Detach caller cancellation after a raw stream has finished or been abandoned. */
export function releaseSiteResponse(response: Response): void {
  streamCleanup.get(response)?.();
  streamCleanup.delete(response);
}

async function request<T>(
  path: string,
  options: SiteRequestOptions,
  consume: (response: Response, signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const { method = "GET", body, accessToken, authorization, signal, source = path, stream = false } = options;
  const requestedTimeout = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const timeoutMs = Number.isFinite(requestedTimeout) && requestedTimeout > 0
    ? Math.max(1, Math.min(MAX_TIMEOUT_MS, Math.floor(requestedTimeout))) : DEFAULT_TIMEOUT_MS;
  const requestedRetries = options.retries ?? 0;
  const retries = method === "GET" && Number.isFinite(requestedRetries)
    ? Math.max(0, Math.min(MAX_GET_RETRIES, Math.floor(requestedRetries))) : 0;
  for (let attempt = 0; ; attempt += 1) {
    if (signal?.aborted) throw new AppError("unknown", source, { code: "aborted" });
    const timer = deadline(timeoutMs, signal);
    let streaming = false;
    let dispatched = false;
    try {
      const headers: Record<string, string> = { accept: "application/json", ...APP_HEADER };
      if (body !== undefined) headers["content-type"] = "application/json";
      if (authorization) headers.authorization = authorization;
      else if (accessToken) headers.authorization = `Bearer ${accessToken}`;
      const serialized = body === undefined ? undefined : JSON.stringify(body);
      const response = (await whileActive(() => {
        dispatched = true;
        return expoFetch(`${SITE_ORIGIN}${path}`, { method, headers, body: serialized, credentials: "omit", signal: timer.signal });
      }, timer.signal)) as unknown as Response;
      if (response.status === 503 || response.status === 429 || response.status >= 500) {
        const data = await readJson(response, timer.signal) as { error?: unknown } | null;
        const message = typeof data?.error === "string" ? data.error : undefined;
        if (response.status === 503 && (!message || message === "temporarily_unavailable")) {
          throw new AppError("maintenance", source, { status: 503, retryAfterMs: retryAfter(response) });
        }
        throw new AppError(response.status === 429 ? "rate_limited" : "server", source, {
          status: response.status, serverMessage: message, retryAfterMs: retryAfter(response),
        });
      }
      const result = await consume(response, timer.signal);
      if (stream) {
        timer.clearTimer();
        streamCleanup.set(response, timer.clear);
        streaming = true;
      }
      return result;
    } catch (error) {
      let appError = signal?.aborted
        ? new AppError("unknown", source, { code: "aborted" })
        : timer.timedOut() ? new AppError("timeout", source)
          : error instanceof AppError ? error : toAppError(error, source);
      if (method !== "GET" && dispatched && (appError.kind === "offline" || appError.kind === "timeout" || appError.kind === "unknown" || signal?.aborted)) {
        // The server may have committed the write before its response was lost.
        appError = new AppError(appError.kind, source, { code: "outcome_unknown", cause: appError });
      }
      const transient = appError.kind === "offline" || appError.kind === "timeout" || (appError.kind === "server" && !appError.serverMessage);
      if (!transient || attempt >= retries || signal?.aborted) throw appError;
    } finally {
      if (!streaming) timer.clear();
    }
    await sleep(Math.min(4_000, 600 * 2 ** attempt), signal);
  }
}

/** Raw response. Nonstream calls bound headers; streaming callers release the response when done. */
export function siteFetch(path: string, options: SiteRequestOptions = {}): Promise<Response> {
  return request(path, options, async (response) => response);
}

/** Headers and JSON body share one attempt deadline. 4xx JSON is returned to explain. */
export function siteRequest<T>(path: string, options: SiteRequestOptions = {}): Promise<SiteResponse<T>> {
  return request(path, { ...options, stream: false }, async (response, signal) => ({
    status: response.status, ok: response.ok, data: await readJson(response, signal) as T | null, response,
  }));
}
