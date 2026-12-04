/**
 * Session policy (pure, unit-tested): a member stays signed in on this phone
 * until they have not opened the app for 7 days. Using the app (or playing
 * audio from it) renews the 7 days; there is no fixed maximum lifetime.
 */
export const INACTIVITY_LIMIT_MS = 7 * 24 * 60 * 60 * 1000;
/** Last-active is written at most this often (one tiny local file write). */
export const TOUCH_EVERY_MS = 15 * 60 * 1000;

export function isInactive(lastActive: number | null | undefined, now: number): boolean {
  if (typeof lastActive !== "number" || !Number.isFinite(lastActive) || lastActive <= 0) return false; // unknown: never sign out
  if (lastActive > now + 60_000) return false; // clock moved backwards: be lenient
  return now - lastActive > INACTIVITY_LIMIT_MS;
}

export function shouldTouch(lastWritten: number | null | undefined, now: number): boolean {
  return typeof lastWritten !== "number" || now - lastWritten >= TOUCH_EVERY_MS || lastWritten > now;
}
