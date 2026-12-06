/**
 * Every server-side Supabase client gets a time limit. The database already
 * stops slow statements (anon 3 s, authenticated and authenticator 8 s, plus
 * an 8 s lock wait), but a stalled connection to the API itself would
 * otherwise keep a Vercel function open until the platform kills it. With
 * this, a stuck call fails after DB_FETCH_TIMEOUT_MS and the page shows its
 * normal "could not load" state instead.
 *
 * The limit is a bit longer than the database's 8 s so a statement the
 * database cancels still comes back as a normal database error.
 */
export const DB_FETCH_TIMEOUT_MS = 10_000;
/** Scheduled jobs and digests run larger reads in the background. */
export const DB_JOB_FETCH_TIMEOUT_MS = 25_000;

export function timedFetch(timeoutMs: number = DB_FETCH_TIMEOUT_MS): typeof fetch {
  return (input, init) => {
    const limit = AbortSignal.timeout(timeoutMs);
    const signal = init?.signal ? AbortSignal.any([init.signal, limit]) : limit;
    return fetch(input, { ...init, signal });
  };
}

/** `global` options for createClient/createServerClient, with optional extra headers. */
export function timedGlobal(headers?: Record<string, string>, timeoutMs: number = DB_FETCH_TIMEOUT_MS): { fetch: typeof fetch; headers?: Record<string, string> } {
  return headers ? { fetch: timedFetch(timeoutMs), headers } : { fetch: timedFetch(timeoutMs) };
}
