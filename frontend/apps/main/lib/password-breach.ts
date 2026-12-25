import "server-only";
import { createHash } from "node:crypto";
import { PASSWORD_MAX, PASSWORD_MIN } from "./password-policy";

export const BREACHED_PASSWORD_MESSAGE = "This password appears in known breach lists. Choose a different, unique password. This does not mean your EPE LAWA account was breached.";
export const PASSWORD_CHECK_UNAVAILABLE = "We couldn’t check this password against known breach lists. No new password was saved. Please try again shortly.";
const MAX_RANGE_BYTES = 256 * 1024;
const DEADLINE_MS = 4000;

type BreachResult = "listed" | "not-listed" | "unavailable";

/**
 * HIBP's padded k-anonymity range API. SHA-1 is ONLY this provider's lookup
 * protocol, never password storage. Only five digest characters leave the server;
 * the full digest and candidate suffix are compared here and never logged/cached.
 * No email, account identifier, password or full digest is sent to HIBP.
 * A missing listing is NOT a guarantee that a password is safe.
 */
export async function checkPasswordBreach(password: string): Promise<BreachResult> {
  if (typeof password !== "string" || password.length < PASSWORD_MIN || password.length > PASSWORD_MAX) return "unavailable";
  const digest = createHash("sha1").update(password, "utf8").digest("hex").toUpperCase();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), DEADLINE_MS);
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  try {
    const response = await fetch(`https://api.pwnedpasswords.com/range/${digest.slice(0, 5)}`, {
      signal: controller.signal,
      cache: "no-store",
      credentials: "omit",
      redirect: "error",
      headers: { "Add-Padding": "true", Accept: "text/plain" },
    });
    if (!response.ok || !response.body) return "unavailable";
    const declared = response.headers.get("content-length");
    if (declared && (!/^\d+$/.test(declared) || Number(declared) > MAX_RANGE_BYTES)) return "unavailable";
    reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let bytes = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > MAX_RANGE_BYTES) return "unavailable";
      chunks.push(value);
    }
    const joined = new Uint8Array(bytes);
    let offset = 0;
    for (const chunk of chunks) { joined.set(chunk, offset); offset += chunk.byteLength; }
    const lines = new TextDecoder("utf-8", { fatal: true }).decode(joined).trim().split(/\r?\n/);
    let listed = false;
    let realRows = 0;
    for (const line of lines) {
      const match = /^([A-F0-9]{35}):(\d{1,12})$/.exec(line);
      if (!match) return "unavailable"; // HTML/error/truncated ranges must not become clean results.
      if (Number(match[2]) > 0) {
        realRows += 1;
        if (match[1] === digest.slice(5)) listed = true;
      }
    }
    return realRows ? listed ? "listed" : "not-listed" : "unavailable";
  } catch {
    // Deliberately do not surface/log fetch errors: they may contain the prefix URL.
    return "unavailable";
  } finally {
    controller.abort();
    clearTimeout(timer);
    await reader?.cancel().catch(() => undefined);
    reader?.releaseLock();
  }
}

/** Refuse setting a new password if the range check could not be completed. */
export async function newPasswordBreachProblem(password: string): Promise<string | null> {
  const result = await checkPasswordBreach(password);
  return result === "listed" ? BREACHED_PASSWORD_MESSAGE : result === "unavailable" ? PASSWORD_CHECK_UNAVAILABLE : null;
}
