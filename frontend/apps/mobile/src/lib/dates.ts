/** Date helpers. All absolute times are shown in Lagos time (WAT), the community's clock. */
const LAGOS = "Africa/Lagos";

function valid(iso: string | null | undefined): Date | null {
  if (!iso) return null;
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** Human "time ago" labels tuned for a Nigerian news audience. */
export function relativeTime(iso: string | null | undefined, now = new Date()): string {
  const date = valid(iso);
  if (!date) return "";
  const seconds = Math.max(0, Math.floor((now.getTime() - date.getTime()) / 1000));
  if (seconds < 60) return "just now";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return days === 1 ? "yesterday" : `${days}d ago`;
  return formatDate(iso);
}

export function formatDate(iso: string | null | undefined): string {
  const date = valid(iso);
  if (!date) return "";
  return new Intl.DateTimeFormat("en-NG", { day: "numeric", month: "short", year: "numeric", timeZone: LAGOS }).format(date);
}

export function formatDateTime(iso: string | null | undefined): string {
  const date = valid(iso);
  if (!date) return "";
  return new Intl.DateTimeFormat("en-NG", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: LAGOS }).format(date);
}

/** Today's long date in Lagos, e.g. "Thursday, 26 November". */
export function todayLabel(now = new Date()): string {
  return new Intl.DateTimeFormat("en-NG", { weekday: "long", day: "numeric", month: "long", timeZone: LAGOS }).format(now);
}

/** Current hour in Lagos (0–23). */
export function lagosHour(now = new Date()): number {
  const hour = Number(new Intl.DateTimeFormat("en-GB", { hour: "numeric", hour12: false, timeZone: LAGOS }).format(now));
  return Number.isFinite(hour) ? hour % 24 : now.getHours();
}

/** Day of week in Lagos (0 = Sunday), matching radio_schedule.day_of_week. */
export function lagosDay(now = new Date()): number {
  const name = new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: LAGOS }).format(now);
  const index = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(name);
  return index >= 0 ? index : now.getDay();
}

export function greeting(now = new Date()): string {
  const hour = lagosHour(now);
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

/** Rough reading time from a word count. */
export function readMinutes(words: number): number {
  return Math.max(1, Math.round(words / 220));
}
