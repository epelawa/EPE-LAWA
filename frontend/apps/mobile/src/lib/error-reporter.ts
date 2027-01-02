/**
 * Crash reporting. Errors the app catches (lib/crash-guard.ts) are sent to the
 * website in small batches, so the owner sees them in Admin → App problems.
 *
 * - Short and anonymous: where it happened, the error line, a trimmed stack, the
 *   app version and the screen. No name, email or account id is sent; the website
 *   removes anything that still looks personal.
 * - Kept on the phone first (up to 20), so an error that closes the app is sent on
 *   the next start. Repeated errors are throttled for five minutes, not forever.
 * - Nothing is sent from development builds.
 */
import { randomUUID } from "expo-crypto";
import { Platform } from "react-native";
import { onErrorReported } from "./crash-guard";
import { captureNativeError } from "./native-monitoring";
import { APP_VERSION } from "./config";
import { siteRequest } from "./http";
import { readJson, writeJson } from "./storage";

type Report = { platform: "android" | "ios"; version: string; place: string; message: string; stack: string | null; screen: string | null; eventId: string; at: number };

const FILE = "error-reports.v1";
const MAX_KEPT = 20;
const BATCH = 10;
const SEND_AFTER_MS = 5_000;
const REPORT_COOLDOWN_MS = 5 * 60_000;
const MAX_SEEN = 200;

let queue: Report[] = [];
let loading: Promise<void> | null = null;
let saving = Promise.resolve();
let timer: ReturnType<typeof setTimeout> | null = null;
let sending = false;
let screen: string | null = null;
const seen = new Map<string, number>();

/** The screen the person is on, so a report says where it happened. */
export function setReportScreen(path: string | null): void {
  screen = path ? path.slice(0, 120) : null;
}

function load(): Promise<void> {
  if (!loading) loading = (async () => {
    const saved = await readJson<Report[]>(FILE, []).catch(() => []);
    if (Array.isArray(saved)) queue = [
      ...saved.filter((r) => r && typeof r.message === "string" && Number.isFinite(r.at) && r.at > 0)
        .map((r) => ({ ...r, eventId: r.eventId || randomUUID() })),
      ...queue,
    ].slice(-MAX_KEPT);
    // Upgrade persisted v1 queue IDs before delivery, so retries/restarts reuse IDs.
    await save();
  })();
  return loading;
}

function save(): Promise<void> {
  const snapshot = [...queue];
  // Serialize writes: an earlier slow save cannot overwrite a newer queue.
  saving = saving.then(() => writeJson(FILE, snapshot)).catch(() => undefined);
  return saving;
}

function schedule(): void {
  if (timer) return;
  timer = setTimeout(() => {
    timer = null;
    void flush();
  }, SEND_AFTER_MS);
}

async function flush(): Promise<void> {
  if (sending) return;
  sending = true;
  try {
    await load();
    if (!queue.length) return;
    const batch = queue.slice(0, BATCH);
    const result = await siteRequest<{ ok?: boolean; retry?: unknown }>("/api/errors", {
      method: "POST",
      body: { reports: batch },
      timeoutMs: 10_000,
      source: "error_report",
    });
    // Sent, or refused as malformed: either way do not send these again, except the
    // ones the website says it could not save. Removal is by identity, so errors that
    // arrived while this request was out are never dropped by mistake.
    if (result.ok || (result.status >= 400 && result.status < 500 && result.status !== 429)) {
      const retry = Array.isArray(result.data?.retry) ? result.data.retry : [];
      const done = new Set(batch.filter((_report, index) => !retry.includes(index)));
      queue = queue.filter((report) => !done.has(report));
      save();
      if (queue.length && done.size) schedule();
    }
  } catch {
    // Offline or the website is busy: try again on the next start or error.
  } finally {
    sending = false;
  }
}

/**
 * Strips anything personal before a report is kept or sent (the website scrubs
 * again): email addresses, phone numbers, ids (uuids, long hex/base64 tokens,
 * JWTs), link query strings and quoted text, which may be a message someone typed.
 */
export function scrubReportText(text: string | null, max = 2000): string | null {
  if (text == null) return null;
  return text
    .replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, "[token]")
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[email]")
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, "[id]")
    .replace(/(?:\+?234|\b0)[789][01]\d{8}\b/g, "[phone]")
    .replace(/\+?\d[\d\s-]{9,}\d/g, "[number]")
    .replace(/\b[A-Za-z0-9+/_-]{32,}={0,2}/g, "[key]")
    .replace(/(https?:\/\/[^\s?#"']+)\?[^\s#"']*/g, "$1?[query]")
    .replace(/"[^"\n]{24,}"/g, "\"[text]\"")
    .slice(0, max);
}

/** Called once at startup: sends anything left from last time and starts listening. */
export function startErrorReporting(): void {
  if (__DEV__) return;
  onErrorReported(({ where, message, stack }) => {
    const clean = scrubReportText(message, 500) ?? "";
    const key = `${where}|${clean}`;
    const now = Date.now();
    const previous = seen.get(key);
    if (previous !== undefined && now >= previous && now - previous < REPORT_COOLDOWN_MS) return;
    seen.delete(key);
    seen.set(key, now);
    if (seen.size > MAX_SEEN) seen.delete(seen.keys().next().value!);
    const cleanStack = scrubReportText(stack, 4000);
    queue.push({ eventId: randomUUID(), platform: Platform.OS === "ios" ? "ios" : "android", version: APP_VERSION, place: where, message: clean, stack: cleanStack, screen: scrubReportText(screen, 120), at: now });
    queue = queue.slice(-MAX_KEPT);
    captureNativeError({ message: clean, stack: cleanStack });
    save();
    schedule();
  });
  void load().then(() => {
    if (queue.length) schedule();
  });
}
