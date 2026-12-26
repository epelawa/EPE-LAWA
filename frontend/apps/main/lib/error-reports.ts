/**
 * Crash and error reports from the app and the website, cleaned before they are stored.
 * Things that look personal or secret (emails, phone numbers, long numbers, tokens,
 * passwords and keys, web addresses with query strings, ids) are replaced. Free text
 * such as a name inside an error line cannot be detected, so the privacy notice says
 * we remove what looks personal rather than promising there is none.
 */
export type ErrorReport = {
  /** Position in the request's list, so the response can say which ones to send again. */
  index: number;
  occurredAt: string | null;
  eventId: string | null;
  platform: "android" | "ios" | "web";
  version: string;
  place: string;
  message: string;
  stack: string | null;
  screen: string | null;
};

const MAX_REPORTS = 10;

// Quoted keys, as in JSON: "password":"…", 'token': '…', "api_key": 1234
const QUOTED_SECRET = /(["'])(authorization|access_token|refresh_token|id_token|token|api[_-]?key|apikey|key|secret|password|passwd|pwd|otp)\1(\s*[:=]\s*)(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[^\s,}\]]+)/gi;

export function scrub(text: string): string {
  return text
    .replace(QUOTED_SECRET, "$1$2$1$3\"[secret]\"")
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[email]")
    .replace(/\b(?:eyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]{10,})\b/g, "[token]")
    .replace(/\b(?:bearer|token|key|secret|password)[=:\s]+\S+/gi, "[secret]")
    .replace(/(https?:\/\/[^\s?#]+)[?#][^\s]*/gi, "$1")
    .replace(/\+?\d[\d\s-]{8,}\d/g, "[number]")
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, "[id]");
}

function text(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const clean = scrub(value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "")).trim();
  return clean ? clean.slice(0, max) : null;
}

/** Reads a request body into at most ten clean reports; anything malformed is skipped. */
export function parseReports(body: unknown): ErrorReport[] {
  const list = Array.isArray((body as { reports?: unknown } | null)?.reports) ? (body as { reports: unknown[] }).reports : [];
  const out: ErrorReport[] = [];
  for (const [index, item] of list.slice(0, MAX_REPORTS).entries()) {
    if (!item || typeof item !== "object") continue;
    const raw = item as Record<string, unknown>;
    const platform = raw.platform === "android" || raw.platform === "ios" || raw.platform === "web" ? raw.platform : null;
    const message = text(raw.message, 400);
    if (!platform || !message) continue;
    out.push({
      index,
      occurredAt: typeof raw.at === "number" && Number.isFinite(raw.at) && raw.at > 0 && raw.at <= 8.64e15 ? new Date(raw.at).toISOString() : null,
      eventId: typeof raw.eventId === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(raw.eventId) ? raw.eventId : null,
      platform,
      version: text(raw.version, 40) ?? "?",
      place: text(raw.place, 80) ?? "?",
      message,
      stack: text(raw.stack, 2000),
      screen: text(raw.screen, 120),
    });
  }
  return out;
}
