/**
 * App update popup: pure rules (no React Native imports, so tests run in Node).
 *
 * Admin Settings → App updates sets `app.update` = { latest_version,
 * min_version, notes, ios_url }. The phone compares its own version name
 * ("1.1.0", what the Play Store shows) with them:
 * - older than min_version → "required": no "Remind me later";
 * - older than latest_version → "optional", unless "Remind me later" was
 *   tapped for that same latest version less than a day ago;
 * - otherwise nothing.
 * Anything unreadable (offline, empty, malformed) shows nothing: a broken
 * setting must never lock people out of the app.
 */

export const SNOOZE_MS = 24 * 60 * 60 * 1000;
export const NOTES_MAX = 500;
const VERSION = /^\d{1,4}(\.\d{1,5}){0,3}$/;

export type UpdateSettings = { latestVersion: string; minVersion: string; notes: string; iosUrl: string };
export type Snooze = { version: string; until: number } | null;
export type UpdateDecision = { kind: "none" } | { kind: "optional" | "required"; latest: string; notes: string };

export function parseVersion(value: unknown): number[] | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return VERSION.test(trimmed) ? trimmed.split(".").map(Number) : null;
}

/** -1 when a < b, 0 when equal (missing parts count as 0: 1.1 = 1.1.0), 1 when a > b. */
export function compareVersions(a: number[], b: number[]): number {
  for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
    const diff = (a[i] ?? 0) - (b[i] ?? 0);
    if (diff !== 0) return diff < 0 ? -1 : 1;
  }
  return 0;
}

/** Reads the public `app.update` row; unknown shapes become "no update". */
export function readUpdateSettings(value: unknown): UpdateSettings {
  const object = value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  const text = (key: string) => (typeof object[key] === "string" ? (object[key] as string).trim() : "");
  return { latestVersion: text("latest_version"), minVersion: text("min_version"), notes: text("notes").slice(0, NOTES_MAX), iosUrl: text("ios_url") };
}

export function decideUpdate(input: { current: string | null; settings: UpdateSettings; snooze: Snooze; now: number; platform: string }): UpdateDecision {
  const current = parseVersion(input.current);
  const latest = parseVersion(input.settings.latestVersion);
  if (!current || !latest) return { kind: "none" };
  // No App Store link yet (iOS is phase F): never point an iPhone at nothing.
  if (input.platform === "ios" && !/^https:\/\/apps\.apple\.com\//.test(input.settings.iosUrl)) return { kind: "none" };
  const minimum = parseVersion(input.settings.minVersion);
  const base = { latest: input.settings.latestVersion, notes: input.settings.notes };
  if (minimum && compareVersions(current, minimum) < 0) return { kind: "required", ...base };
  if (compareVersions(current, latest) >= 0) return { kind: "none" };
  if (input.snooze && input.snooze.version === input.settings.latestVersion && input.now < input.snooze.until) return { kind: "none" };
  return { kind: "optional", ...base };
}

/** "Remind me later": quiet for a day, for this latest version only (a newer one asks again). */
export function snoozeFor(latest: string, now: number): NonNullable<Snooze> {
  return { version: latest, until: now + SNOOZE_MS };
}

export function shouldAutoOpenUpdate(input: {
  platform: string;
  autoUpdate: boolean;
  decision: UpdateDecision;
  connection: string;
  expensive: boolean;
}): boolean {
  return input.platform === "android"
    && input.autoUpdate
    && input.decision.kind === "optional"
    && input.connection === "wifi"
    && !input.expensive;
}

export function storeLinks(platform: string, packageName: string, iosUrl: string): { primary: string; fallback: string } {
  if (platform === "ios") return { primary: iosUrl, fallback: iosUrl };
  return { primary: `market://details?id=${packageName}`, fallback: `https://play.google.com/store/apps/details?id=${packageName}` };
}

/** Admin Settings form check (the database checks the same rules again). Returns a plain message or null. */
export function updateFormProblem(form: UpdateSettings): string | null {
  const latest = form.latestVersion.trim();
  const minimum = form.minVersion.trim();
  if (latest && !parseVersion(latest)) return "Write the latest version like 1.1.0.";
  if (minimum && !parseVersion(minimum)) return "Write the minimum version like 1.0.5.";
  if (minimum && !latest) return "Set the latest version before a minimum.";
  if (minimum && latest && compareVersions(parseVersion(minimum)!, parseVersion(latest)!) > 0) return "The minimum can’t be newer than the latest version.";
  if (form.notes.trim().length > NOTES_MAX) return `Keep “What’s new” under ${NOTES_MAX} characters.`;
  if (form.iosUrl.trim() && !/^https:\/\/apps\.apple\.com\/[A-Za-z0-9/_.?=&-]{1,200}$/.test(form.iosUrl.trim())) return "The App Store link must start with https://apps.apple.com/.";
  return null;
}

export function updatePayload(form: UpdateSettings): Record<string, string> {
  return { latest_version: form.latestVersion.trim(), min_version: form.minVersion.trim(), notes: form.notes.trim(), ios_url: form.iosUrl.trim() };
}
