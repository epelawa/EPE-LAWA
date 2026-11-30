/**
 * Streams the map assistant's answer while the model is still writing.
 *
 * The model writes the plain-text answer first, then a marker line, then one
 * JSON object with places, fares and follow-ups. Text before the marker is
 * forwarded to the visitor as it arrives; anything that could be the start of
 * the marker is held back until it is certain. A model that ignores the format
 * and answers with JSON from the start is not streamed (the visitor would see
 * raw JSON); its reply is parsed whole at the end instead.
 */

export const DATA_MARKER = "<<<DATA>>>";

export class AnswerStreamSplitter {
  private raw = "";
  private sent = 0;
  private markerAt = -1;
  private jsonOnly: boolean | null = null;

  /** Feed a chunk; returns the new visible answer text (possibly empty). */
  push(chunk: string): string {
    if (!chunk) return "";
    this.raw += chunk;
    if (this.jsonOnly === null) {
      const start = this.raw.trimStart();
      if (!start) return "";
      this.jsonOnly = start.startsWith("{") || start.startsWith("`");
    }
    if (this.jsonOnly || this.markerAt >= 0) return "";
    const found = this.raw.indexOf(DATA_MARKER);
    let safeEnd: number;
    if (found >= 0) {
      this.markerAt = found;
      safeEnd = found;
    } else {
      // Hold back a tail that might be the beginning of the marker.
      safeEnd = this.raw.length;
      for (let keep = Math.min(DATA_MARKER.length - 1, this.raw.length); keep > 0; keep -= 1) {
        if (DATA_MARKER.startsWith(this.raw.slice(-keep))) { safeEnd = this.raw.length - keep; break; }
      }
    }
    if (safeEnd <= this.sent) return "";
    let piece = this.raw.slice(this.sent, safeEnd);
    if (this.sent === 0) piece = piece.replace(/^\s+/, "");
    this.sent = safeEnd;
    return piece;
  }

  /** True once any visible text has been handed out. */
  get streamed(): boolean {
    return this.sent > 0;
  }

  /** The whole reply split into the answer text and the raw data part. */
  finish(): { answer: string; data: string; jsonOnly: boolean } {
    if (this.jsonOnly) return { answer: "", data: this.raw, jsonOnly: true };
    const at = this.raw.indexOf(DATA_MARKER);
    if (at < 0) return { answer: this.raw.trim(), data: "", jsonOnly: false };
    return { answer: this.raw.slice(0, at).trim(), data: this.raw.slice(at + DATA_MARKER.length).trim(), jsonOnly: false };
  }
}

/** Parses one server-sent-events chunk stream into `data:` payloads. */
export class SseLineReader {
  private buffer = "";

  push(chunk: string): string[] {
    this.buffer += chunk;
    const lines = this.buffer.split(/\r?\n/);
    this.buffer = lines.pop() ?? "";
    return lines.flatMap((line) => (line.startsWith("data:") ? [line.slice(5).trim()] : []));
  }

  flush(): string[] {
    const rest = this.buffer;
    this.buffer = "";
    return rest.startsWith("data:") ? [rest.slice(5).trim()] : [];
  }
}

/** The text delta inside one OpenAI-compatible streaming payload. */
export function deltaText(payload: string): { text: string; done: boolean; error?: string } {
  if (payload === "[DONE]") return { text: "", done: true };
  try {
    const value = JSON.parse(payload) as { choices?: { delta?: { content?: unknown }; finish_reason?: unknown }[]; error?: { message?: unknown } | string };
    if (value.error) return { text: "", done: true, error: typeof value.error === "string" ? value.error : String(value.error.message ?? "provider error") };
    const content = value.choices?.[0]?.delta?.content;
    return { text: typeof content === "string" ? content : "", done: false };
  } catch {
    return { text: "", done: false };
  }
}
