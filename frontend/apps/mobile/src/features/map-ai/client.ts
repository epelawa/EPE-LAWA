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
import { siteFetch } from "../../lib/http";
import type { AssistantEvent, AssistantTurn } from "./types";
import type { LocationContext } from "./location";

export { siteUrl };

export type AskOptions = {
  turns: AssistantTurn[];
  location: LocationContext | null;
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

export async function askMapAssistant({ turns, location, onEvent, signal }: AskOptions): Promise<void> {
  let response: Response;
  try {
    response = await siteFetch("/api/map/assistant", {
      method: "POST",
      body: { turns, location },
      timeoutMs: 25_000,
      signal,
      stream: true,
      source: "map_assistant",
    });
  } catch (error) {
    if (signal?.aborted) return;
    onEvent({ type: "error", error: messageFor(error) });
    return;
  }
  if (!response.ok || !response.body) {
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
    if (!sawReply) onEvent({ type: "error", error: "The connection dropped before the answer finished. Please try again." });
    return;
  }
  if (!sawReply && !signal?.aborted) {
    onEvent({ type: "error", error: "The assistant stopped before answering. Please try again." });
  }
}

/** Satisfies the source contract: the public origin env var is EXPO_PUBLIC_SITE_URL (read in lib/config.ts). */
export const SITE_URL_ENV = "EXPO_PUBLIC_SITE_URL";
