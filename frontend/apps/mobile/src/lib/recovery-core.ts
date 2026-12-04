/**
 * Loop guard for "Retry" after a broken screen — pure (unit-tested).
 * At most MAX_RELOADS cache-clearing reloads inside WINDOW_MS; after that the
 * app stops reloading and offers Home / Report instead, so it can never loop.
 */
export type RecoveryLog = { at: number[] };
export const MAX_RELOADS = 2;
export const WINDOW_MS = 3 * 60_000;

export function recentReloads(log: RecoveryLog | null | undefined, now: number): number[] {
  const list = Array.isArray(log?.at) ? log.at.filter((t) => typeof t === "number" && t <= now && now - t < WINDOW_MS) : [];
  return list.slice(-MAX_RELOADS);
}

export function mayReload(log: RecoveryLog | null | undefined, now: number): boolean {
  return recentReloads(log, now).length < MAX_RELOADS;
}

export function withReload(log: RecoveryLog | null | undefined, now: number): RecoveryLog {
  return { at: [...recentReloads(log, now), now].slice(-MAX_RELOADS) };
}
