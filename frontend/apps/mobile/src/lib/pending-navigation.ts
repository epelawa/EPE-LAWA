/**
 * Navigation requested before the app can navigate — a tapped notification
 * on a cold start, a deep link while the splash is still up — is queued here
 * and replayed once the screens are mounted. Each notification is handled
 * once: on a cold start Android reports the same tap twice (last response +
 * listener), which used to push the same story twice before the navigator
 * existed and left the launch screen stuck.
 */
import { router } from "expo-router";

let pending: string | null = null;
let ready = false;
const seen = new Set<string>();
let lastPush: { route: string; at: number } | null = null;

function push(route: string) {
  // Ignore an identical push within a second (double taps, duplicate events).
  const now = Date.now();
  if (lastPush && lastPush.route === route && now - lastPush.at < 1000) return;
  lastPush = { route, at: now };
  try {
    router.push(route as never);
  } catch {
    // Navigator not ready after all: keep it for the next flush.
    pending = route;
    ready = false;
  }
}

/** Queue (or perform) a navigation. `key` de-duplicates repeated events, e.g. a notification id. */
export function navigateWhenReady(route: string, key?: string): void {
  if (key) {
    if (seen.has(key)) return;
    seen.add(key);
    if (seen.size > 50) seen.delete(seen.values().next().value as string);
  }
  if (ready) push(route);
  else pending = route;
}

/** Called by the root layout once the navigator is mounted (and again if it remounts). */
export function setNavigationReady(value: boolean): void {
  ready = value;
  if (!value || !pending) return;
  const route = pending;
  pending = null;
  // Next frame: let the first screen (Home) settle so Back from the story goes Home.
  setTimeout(() => push(route), 50);
}

/** For tests only. */
export function __resetPendingNavigation(): void {
  pending = null;
  ready = false;
  seen.clear();
  lastPush = null;
}
