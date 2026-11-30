import { formAdminClient, formRateAllowance, formRateMessage } from "../../../../lib/form-server";
import { answerMapQuestionStream, type AssistantEvent, type AssistantOrigin, type AssistantTurn } from "../../../../lib/ai/map-assistant";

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

function parseOrigin(value: unknown): AssistantOrigin | null {
  const record = value && typeof value === "object" ? (value as Record<string, unknown>) : null;
  const latitude = Number(record?.latitude), longitude = Number(record?.longitude);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180 || Math.abs(latitude) < 0.01 || Math.abs(longitude) < 0.01) return null;
  return { latitude, longitude };
}

export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) return reply(403, { error: "Requests must come from this site." });
  const raw = await request.text().catch(() => "");
  if (!raw || raw.length > MAX_BYTES) return reply(400, { error: "Ask a shorter question." });
  let parsed: { turns?: unknown; origin?: unknown } | null = null;
  try { parsed = JSON.parse(raw) as { turns?: unknown; origin?: unknown }; } catch { parsed = null; }
  const turns = parsed ? parseTurns(parsed.turns) : null;
  if (!turns) return reply(400, { error: "Ask a question about a place or route in Epe Division." });
  const deviceOrigin = parsed ? parseOrigin(parsed.origin) : null;
  if (!(await formRateAllowance("map_assistant", PER_NETWORK_PER_HOUR))) return reply(429, { error: await formRateMessage() });
  let db;
  try { db = formAdminClient(); } catch { return reply(503, { error: "The assistant is unavailable right now." }); }
  // Streamed as one JSON event per line (NDJSON): a status line goes out at
  // once, then the answer text word by word, then the full reply with places,
  // fares and follow-ups. Weak networks see words instead of a long spinner.
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: AssistantEvent) => {
        try { controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`)); } catch { /* the visitor left */ }
      };
      try {
        await answerMapQuestionStream(db, turns, deviceOrigin, send);
      } catch {
        send({ type: "error", error: "The assistant could not answer just now. Please try again." });
      } finally {
        try { controller.close(); } catch { /* already closed */ }
      }
    },
  });
  return new Response(stream, {
    status: 200,
    headers: { ...NO_STORE, "content-type": "application/x-ndjson; charset=utf-8", "x-accel-buffering": "no" },
  });
}
