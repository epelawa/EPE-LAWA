import { parseAssistantLanguage } from "../../../../lib/map-language";
import { formAdminClient, formRateAllowance, formRateMessage } from "../../../../lib/form-server";
import { answerMapQuestionStream, type AssistantEvent, type AssistantTurn } from "../../../../lib/ai/map-assistant";
import { parseDestination, parseLocationContext, type LocationContext } from "../../../../lib/map-location";
import { insideEpeDivision } from "../../../../lib/epe-area";

export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * Map assistant (owner brief, turn 26): Epe Division places and directions only.
 * No account needed; each network gets 20 questions an hour (and the site 100)
 * so visitors cannot drain the free AI allowance the newsroom depends on.
 */

const MAX_BYTES = 8 * 1024;
const NO_STORE = { "cache-control": "no-store" };
const PER_NETWORK_PER_HOUR = 20;
/** Bytes of blank padding sent first so buffering proxies pass the stream on at once. */
const FLUSH_PADDING = 2048;
const KEEP_ALIVE_MS = 4000;

function reply(status: number, body: Record<string, unknown>) {
  return Response.json(body, { status, headers: NO_STORE });
}

function parseTurns(value: unknown): AssistantTurn[] | null {
  if (!Array.isArray(value) || !value.length || value.length > 12) return null;
  const turns: AssistantTurn[] = [];
  for (const item of value) {
    const record = item && typeof item === "object" ? (item as Record<string, unknown>) : null;
    const role = record?.role === "user" || record?.role === "assistant" ? record.role : null;
    const text = typeof record?.text === "string" ? record.text.replace(/\s+/g, " ").trim().slice(0, 500) : "";
    if (!role || !text) return null;
    turns.push({ role, text });
  }
  return turns.at(-1)?.role === "user" ? turns : null;
}

/** `location` (typed area or rounded GPS); older pages send a bare GPS `origin`. Both end up coarse. */
function parseLocation(location: unknown, legacyOrigin: unknown): LocationContext | null {
  return parseLocationContext(location)
    ?? (legacyOrigin && typeof legacyOrigin === "object" ? parseLocationContext({ ...(legacyOrigin as Record<string, unknown>), source: "gps" }) : null);
}

/** Browsers always send Origin (or Sec-Fetch-Site) on a same-site fetch POST; anything else is a script elsewhere.
 *  The Android app is the one sanctioned non-browser client: its fetches carry the
 *  `x-epelawa-app` marker, no cookies and no Sec-Fetch-Site header. A browser cannot
 *  forge this combination — a cross-site fetch with a custom header would trigger a CORS
 *  preflight this endpoint never answers — and this route uses no ambient credentials
 *  (service-role internally, sessions never), so CSRF is not applicable to it. */
function sameSite(request: Request): boolean {
  if (request.headers.get("x-epelawa-app") === "mobile"
    && request.headers.get("cookie") === null
    && request.headers.get("sec-fetch-site") === null) return true;
  const origin = request.headers.get("origin");
  if (origin) return origin === new URL(request.url).origin;
  const site = request.headers.get("sec-fetch-site");
  return site === "same-origin";
}

export async function POST(request: Request) {
  if (!sameSite(request)) return reply(403, { error: "Requests must come from this site." });
  const raw = await request.text().catch(() => "");
  if (!raw || raw.length > MAX_BYTES) return reply(400, { error: "Ask a shorter question." });
  let parsed: { turns?: unknown; origin?: unknown; location?: unknown; destination?: unknown; language?: unknown } | null = null;
  try { parsed = JSON.parse(raw) as { turns?: unknown; origin?: unknown; location?: unknown; destination?: unknown; language?: unknown }; } catch { parsed = null; }
  if (parsed?.language !== undefined && parsed.language !== null && !parseAssistantLanguage(parsed.language)) return reply(400, { error: "Choose English, Nigerian Pidgin or Yorùbá, or omit the language for automatic selection." });
  const language = parseAssistantLanguage(parsed?.language);
  const turns = parsed ? parseTurns(parsed.turns) : null;
  if (!turns) return reply(400, { error: "Ask a question about a place or route in Epe Division." });
  const location = parsed ? parseLocation(parsed.location, parsed.origin) : null;
  // The destination the visitor picked ("To"); older apps and pages do not send one.
  const destination = parsed ? parseDestination(parsed.destination, insideEpeDivision) : null;
  if (!(await formRateAllowance("map_assistant", PER_NETWORK_PER_HOUR))) return reply(429, { error: await formRateMessage() });
  let db;
  try { db = formAdminClient(); } catch { return reply(503, { error: "The assistant is unavailable right now." }); }
  // Streamed as one JSON event per line (NDJSON): a status line goes out at
  // once, then the answer text word by word, then the full reply with places,
  // fares and follow-ups. Weak networks see words instead of a long spinner.
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let lastWrite = Date.now();
      const write = (text: string) => {
        lastWrite = Date.now();
        try { controller.enqueue(encoder.encode(text)); } catch { /* the visitor left */ }
      };
      const send = (event: AssistantEvent) => write(`${JSON.stringify(event)}\n`);
      // The first bytes go out at once, before any lookup: a blank padding line
      // (clients skip blank lines) pushes the headers past any proxy buffer, so
      // the app sees the answer start within a second instead of timing out.
      write(`${" ".repeat(FLUSH_PADDING)}\n`);
      send({ type: "status", text: "Reading your question…" });
      // While the AI works, a blank line every few seconds keeps slow mobile
      // networks and proxies from closing a quiet connection.
      const keepAlive = setInterval(() => { if (Date.now() - lastWrite >= KEEP_ALIVE_MS) write("\n"); }, 1000);
      try {
        await answerMapQuestionStream(db, turns, location, send, destination, language);
      } catch {
        send({ type: "error", error: "The assistant could not answer just now. Please try again." });
      } finally {
        clearInterval(keepAlive);
        try { controller.close(); } catch { /* already closed */ }
      }
    },
  });
  return new Response(stream, {
    status: 200,
    // no-transform + identity: proxies and the CDN must not gzip (and so buffer) the stream.
    headers: { "cache-control": "no-store, no-transform", "content-encoding": "identity", "content-type": "application/x-ndjson; charset=utf-8", "x-accel-buffering": "no" },
  });
}
