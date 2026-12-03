/**
 * Client for the website's map assistant endpoint (POST /api/map/assistant).
 * The endpoint streams NDJSON — one JSON event per line: a status line first,
 * then the answer word by word, then the full structured reply with places,
 * fares and follow-ups. Weak networks see words instead of a long spinner.
 *
 * The request carries the `x-epelawa-app: mobile` marker the endpoint accepts
 * from sanctioned native clients (no cookies, no browser CSRF surface). No
 * privileged credentials are involved or stored.
 */

import type { AssistantEvent, AssistantTurn } from "./types";
import type { LocationContext } from "./location";

/** Public website origin the assistant lives on. */
export function siteUrl(): string {
  const raw = process.env.EXPO_PUBLIC_SITE_URL || "https://epelawa.com";
  return raw.replace(/\/+$/, "");
}

export type AskOptions = {
  turns: AssistantTurn[];
  location: LocationContext | null;
  onEvent: (event: AssistantEvent) => void;
  signal?: AbortSignal;
};

export async function askMapAssistant({ turns, location, onEvent, signal }: AskOptions): Promise<void> {
  let response: Response;
  try {
    response = await fetch(`${siteUrl()}/api/map/assistant`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-epelawa-app": "mobile",
      },
      body: JSON.stringify({ turns, location }),
      signal: signal ?? AbortSignal.timeout(20_000),
    });
  } catch {
    if (signal?.aborted) return;
    onEvent({
      type: "error",
      error: "You appear to be offline, or the EPE LAWA site cannot be reached from this device. Check your connection and try again.",
    });
    return;
  }
  if (!response.ok || !response.body) {
    const message =
      response.status === 429
        ? "You have asked several questions in a row. Please wait a little before asking again."
        : response.status === 403
          ? "The assistant could not be reached from this device. Please try again."
          : "The assistant could not answer just now. Please try again.";
    onEvent({ type: "error", error: message });
    return;
  }

  // Read line by line; each complete line is one JSON event.
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let newline = buffer.indexOf("\n");
    while (newline !== -1) {
      const line = buffer.slice(0, newline).trim();
      buffer = buffer.slice(newline + 1);
      if (line) {
        try {
          onEvent(JSON.parse(line) as AssistantEvent);
        } catch {
          // A malformed line is never fatal; the next one may still be fine.
        }
      }
      newline = buffer.indexOf("\n");
    }
  }
}
