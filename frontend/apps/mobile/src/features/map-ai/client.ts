/**
 * Client for the website's map assistant endpoint (POST /api/map/assistant).
 * The endpoint streams NDJSON — one JSON event per line: a status line first,
 * then the answer word by word, then the full structured reply with places,
 * fares and follow-ups. Weak networks see words instead of a long spinner.
 *
 * Transport: `siteFetch` (lib/http.ts) — `expo/fetch`, the only fetch in React
 * Native that exposes a streaming body (`getReader()`), with
 * `credentials: "omit"` so no cookie is ever sent. The request carries the
 * `"x-epelawa-app": "mobile"` marker the endpoint accepts from sanctioned
 * native clients (no cookies, no browser CSRF surface). The origin is the
 * public site (EXPO_PUBLIC_SITE_URL / app.json publicConfig, apex only). No
 * privileged credentials are involved or stored.
 */

import { siteUrl } from "../../lib/config";
import { AppError } from "../../lib/errors";
import { releaseSiteResponse, siteFetch, siteRequest } from "../../lib/http";
import type { AssistantEvent, AssistantTurn } from "./types";
import type { DestinationContext, LocationContext } from "./location";

export { siteUrl };

export type AskOptions = {
  turns: AssistantTurn[];
  location: LocationContext | null;
  /** The place picked under "To"; the server answers about it. */
  destination?: DestinationContext | null;
  onEvent: (event: AssistantEvent) => void;
  signal?: AbortSignal;
};

function messageFor(error: unknown): string {
  if (error instanceof AppError) {
    switch (error.kind) {
      case "rate_limited":
        return error.serverMessage ?? "You have asked several questions in a row. Please wait a little before asking again.";
      case "maintenance":
        return "EPE LAWA is being updated right now. Please try again in a few minutes.";
      case "timeout":
        return "The assistant is taking too long to respond. Check your connection and try again.";
      case "offline":
        return "You appear to be offline. Reconnect and try again.";
      case "server":
        return "The assistant could not answer just now. Please try again.";
      default:
        break;
    }
  }
  return "The assistant could not be reached from this device. Check your connection and try again.";
}

/** Until the server's first bytes arrive (it sends them at once, before any lookup). */
export const CONNECT_TIMEOUT_MS = 25_000;
/** Once streaming, give up only if nothing at all (not even a keep-alive) arrives for this long. */
export const STALL_TIMEOUT_MS = 30_000;
/** Hard cap for one answer; the server stops trying models well before this. */
export const ANSWER_TIMEOUT_MS = 75_000;

export async function askMapAssistant({ turns, location, destination, onEvent, signal }: AskOptions): Promise<void> {
  // Our own abort switch, so a stalled stream can be stopped without the
  // person's "stop" (the outer signal) being involved.
  const local = new AbortController();
  const onOuterAbort = () => local.abort();
  if (signal?.aborted) return;
  signal?.addEventListener("abort", onOuterAbort);
  let stalled = false;
  let watchdog: ReturnType<typeof setTimeout> | null = null;
  const armWatchdog = (ms: number) => {
    if (watchdog) clearTimeout(watchdog);
    watchdog = setTimeout(() => {
      stalled = true;
      local.abort();
    }, ms);
  };
  const started = Date.now();
  try {
    await streamAnswer({ turns, location, destination, onEvent, signal }, local.signal, () => armWatchdog(Math.min(STALL_TIMEOUT_MS, Math.max(1000, ANSWER_TIMEOUT_MS - (Date.now() - started)))), () => stalled);
  } finally {
    if (watchdog) clearTimeout(watchdog);
    signal?.removeEventListener("abort", onOuterAbort);
  }
}

async function streamAnswer(
  { turns, location, destination, onEvent, signal }: AskOptions,
  localSignal: AbortSignal,
  heardFromServer: () => void,
  stalled: () => boolean,
): Promise<void> {
  let response: Response;
  try {
    response = await siteFetch("/api/map/assistant", {
      method: "POST",
      body: { turns, location, destination: destination ?? undefined },
      timeoutMs: CONNECT_TIMEOUT_MS,
      signal: localSignal,
      stream: true,
      source: "map_assistant",
    });
  } catch (error) {
    if (signal?.aborted) return;
    onEvent({ type: "error", error: messageFor(error) });
    return;
  }
  heardFromServer();
  if (!response.ok || !response.body) {
    releaseSiteResponse(response);
    const message =
      response.status === 403
        ? "The assistant could not be reached from this device. Please update the app and try again."
        : response.status === 400 || response.status === 413
          ? "That question could not be sent. Try a shorter question."
          : "The assistant could not answer just now. Please try again.";
    onEvent({ type: "error", error: message });
    return;
  }

  // Read line by line; each complete line is one JSON event.
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let sawReply = false;
  const emit = (line: string) => {
    try {
      const event = JSON.parse(line) as AssistantEvent;
      if (event.type === "reply" || event.type === "error") sawReply = true;
      onEvent(event);
    } catch {
      // A malformed line is never fatal; the next one may still be fine.
    }
  };
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      heardFromServer();
      buffer += decoder.decode(value, { stream: true });
      let newline = buffer.indexOf("\n");
      while (newline !== -1) {
        const line = buffer.slice(0, newline).trim();
        buffer = buffer.slice(newline + 1);
        if (line) emit(line);
        newline = buffer.indexOf("\n");
      }
    }
    const tail = (buffer + decoder.decode()).trim();
    if (tail) emit(tail);
  } catch {
    if (signal?.aborted) return;
    if (!sawReply) {
      onEvent({
        type: "error",
        error: stalled()
          ? "The assistant is busy right now and stopped responding. Please ask again in a moment."
          : "The connection dropped before the answer finished. Please try again.",
      });
    }
    return;
  } finally {
    reader.releaseLock();
    releaseSiteResponse(response);
  }
  if (!sawReply && !signal?.aborted) {
    onEvent({ type: "error", error: "The assistant stopped before answering. Please try again." });
  }
}

/** Satisfies the source contract: the public origin env var is EXPO_PUBLIC_SITE_URL (read in lib/config.ts). */
export const SITE_URL_ENV = "EXPO_PUBLIC_SITE_URL";

export type AnswerReportReason = "offensive" | "wrong";

/**
 * In-app flag for a Map AI answer (Google Play AI-generated content policy:
 * users must be able to report offensive AI output without leaving the app).
 * Reuses the website's private, human-reviewed correction queue
 * (POST /api/map/corrections → admin › Map corrections), so no new table or
 * endpoint is involved. Nothing identifying the member is sent.
 */
export async function reportMapAnswer(question: string, answer: string, reason: AnswerReportReason): Promise<{ ok: boolean; message: string }> {
  const label = reason === "offensive" ? "Offensive or harmful" : "Wrong or misleading";
  const place = question.replace(/\s+/g, " ").trim().slice(0, 150) || "Map AI answer";
  const details = `[App report: ${label}] ${answer.replace(/\s+/g, " ").trim()}`.slice(0, 1990);
  try {
    const result = await siteRequest<{ message?: string; error?: string }>("/api/map/corrections", {
      method: "POST",
      body: { place_name: place.length >= 2 ? place : "Map AI answer", details: details.length >= 10 ? details : `${details} (no text)`, directions_query: null, source_note: "Reported from the EPE LAWA app", source_url: null },
      timeoutMs: 10_000,
      source: "map_answer_report",
    });
    if (result.ok) return { ok: true, message: "Thanks — a person will review this answer." };
    return { ok: false, message: result.data?.error ?? "The report could not be sent. Please try again." };
  } catch {
    return { ok: false, message: "The report could not be sent. Check your connection and try again." };
  }
}
