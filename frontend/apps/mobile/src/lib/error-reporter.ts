/**
 * Crash reporting. Errors the app catches (lib/crash-guard.ts) are sent to the
 * website in small batches, so the owner sees them in Admin → App problems.
 *
 * - Short and anonymous: where it happened, the error line, a trimmed stack, the
 *   app version and the screen. No name, email or account id is sent; the website
 *   removes anything that still looks personal.
 * - Kept on the phone first (up to 20), so an error that closes the app is sent on
 *   the next start. The same error is sent once per start, not in a loop.
 * - Nothing is sent from development builds.
 */
import { Platform } from "react-native";
import { onErrorReported } from "./crash-guard";
import { APP_VERSION } from "./config";
import { siteRequest } from "./http";
import { readJson, writeJson } from "./storage";

type Report = { platform: "android" | "ios"; version: string; place: string; message: string; stack: string | null; screen: string | null; at: number };

const FILE = "error-reports.v1";
const MAX_KEPT = 20;
const BATCH = 10;
const SEND_AFTER_MS = 5_000;

let queue: Report[] = [];
let loaded = false;
let timer: ReturnType<typeof setTimeout> | null = null;
let sending = false;
let screen: string | null = null;
const seen = new Set<string>();

/** The screen the person is on, so a report says where it happened. */
export function setReportScreen(path: string | null): void {
  screen = path ? path.slice(0, 120) : null;
}

async function load(): Promise<void> {
  if (loaded) return;
  loaded = true;
  const saved = await readJson<Report[]>(FILE, []).catch(() => []);
  if (Array.isArray(saved)) queue = [...saved.filter((r) => r && typeof r.message === "string"), ...queue].slice(-MAX_KEPT);
}

function save(): void {
  void writeJson(FILE, queue).catch(() => undefined);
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
  await load();
  if (!queue.length) return;
  sending = true;
  const batch = queue.slice(0, BATCH);
  try {
    const result = await siteRequest<{ ok?: boolean; retry?: unknown }>("/api/errors", {
      method: "POST",
      body: { reports: batch.map(({ at: _at, ...rest }) => rest) },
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

/** Called once at startup: sends anything left from last time and starts listening. */
export function startErrorReporting(): void {
  if (__DEV__) return;
  onErrorReported(({ where, message, stack }) => {
    const key = `${where}|${message}`;
    if (seen.has(key)) return;
    seen.add(key);
    queue.push({ platform: Platform.OS === "ios" ? "ios" : "android", version: APP_VERSION, place: where, message, stack, screen, at: Date.now() });
    queue = queue.slice(-MAX_KEPT);
    save();
    schedule();
  });
  void load().then(() => {
    if (queue.length) schedule();
  });
}
