/**
 * Crash and error reports from the app and the website, cleaned before they are stored.
 * Anything that looks personal (emails, phone numbers, long numbers, tokens, web
 * addresses with query strings) is replaced, so a report never holds who it came from.
 */
export type ErrorReport = { platform: "android" | "ios" | "web"; version: string; place: string; message: string; stack: string | null; screen: string | null };

const MAX_REPORTS = 10;

export function scrub(text: string): string {
  return text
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
  for (const item of list.slice(0, MAX_REPORTS)) {
    if (!item || typeof item !== "object") continue;
    const raw = item as Record<string, unknown>;
    const platform = raw.platform === "android" || raw.platform === "ios" || raw.platform === "web" ? raw.platform : null;
    const message = text(raw.message, 400);
    if (!platform || !message) continue;
    out.push({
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
