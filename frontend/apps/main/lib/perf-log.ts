/**
 * Lightweight, privacy-safe timing lines for the few server paths that do real work
 * (image resizing, scheduled jobs). One JSON line per event in the Vercel runtime log:
 *
 *   {"perf":1,"route":"/api/media/thumb","op":"resize","ms":43,"outcome":"ok","cache":"miss","cid":"cdg1::abc"}
 *
 * Never logged: query strings, keys, URLs, user ids, IPs, tokens, message or article text.
 * `category` is a short fixed word (for example "upstream", "decode", "not_smaller").
 * `cid` is Vercel's own request id (x-vercel-id), so a line can be matched to the
 * platform's request log without any personal data.
 */
export type PerfOutcome = "ok" | "fallback" | "skipped" | "error";

export type PerfEntry = {
  route: string;
  op: string;
  ms: number;
  outcome: PerfOutcome;
  /** "miss" when the function ran because the CDN did not have the answer. */
  cache?: "miss" | "bypass";
  category?: string;
  cid?: string | null;
};

const SAFE_WORD = /^[a-z0-9_.:/-]{1,96}$/i;

function safe(value: string | null | undefined): string | undefined {
  return value && SAFE_WORD.test(value) ? value : undefined;
}

/** Builds the line (exported for tests); returns null for malformed input instead of throwing. */
export function perfLine(entry: PerfEntry): string | null {
  const route = safe(entry.route);
  const op = safe(entry.op);
  if (!route || !op || !Number.isFinite(entry.ms)) return null;
  return JSON.stringify({
    perf: 1,
    route,
    op,
    ms: Math.max(0, Math.round(entry.ms)),
    outcome: entry.outcome,
    ...(entry.cache ? { cache: entry.cache } : {}),
    ...(safe(entry.category) ? { category: safe(entry.category) } : {}),
    ...(safe(entry.cid) ? { cid: safe(entry.cid) } : {}),
  });
}

export function perfLog(entry: PerfEntry): void {
  if (process.env.PERF_LOG === "off") return;
  const line = perfLine(entry);
  if (line) console.info(line);
}

/** Vercel's request id, e.g. "cdg1::iad1::abc123-1700000000000-0123456789ab". */
export function correlationId(headers: Headers): string | null {
  const id = headers.get("x-vercel-id");
  return id && SAFE_WORD.test(id) ? id : null;
}
