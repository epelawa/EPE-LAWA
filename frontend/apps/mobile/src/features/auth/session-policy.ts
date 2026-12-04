/**
 * Enforces session-policy-core on this phone: on launch, a session unused for
 * more than 7 days is signed out (on this phone only); while the app is open
 * the "last active" time is renewed. Supabase refresh tokens otherwise never
 * expire, so this is what makes inactive sessions end.
 */
import { AppState } from "react-native";
import { readJson, writeJson } from "../../lib/storage";
import { isInactive, shouldTouch } from "./session-policy-core";

const FILE = "last-active.v1";
let lastWritten: number | null = null;
let watching = false;

export async function lastActiveAt(): Promise<number | null> {
  const saved = await readJson<{ at?: number }>(FILE, {});
  return typeof saved.at === "number" ? saved.at : null;
}

export function touchActive(now = Date.now()): void {
  if (!shouldTouch(lastWritten, now)) return;
  lastWritten = now;
  void writeJson(FILE, { at: now });
}

/** True when a stored session should be signed out because it went unused for 7 days. */
export async function sessionExpiredByInactivity(now = Date.now()): Promise<boolean> {
  return isInactive(await lastActiveAt(), now);
}

export function watchActivity(): void {
  if (watching) return;
  watching = true;
  AppState.addEventListener("change", (state) => {
    if (state === "active") touchActive();
  });
}
