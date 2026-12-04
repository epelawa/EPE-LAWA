/**
 * Data usage bookkeeping — pure functions only (no React, no Expo), so the
 * maths is unit-tested (frontend/tests/mobile-data.test.mjs).
 *
 * Two kinds of numbers are kept apart on purpose:
 *  - `days` / `months`: bytes per activity for the Data Usage screen.
 *  - `rates`: bytes and active seconds per activity, split by Data Saver on/off.
 *    Rates are recorded ONLY from Android's own byte counters (measured), never
 *    from estimates, and a saving is shown only when both modes have enough
 *    measured time. No measured data → no saving figure.
 */

export type UsageCategory = "news" | "live" | "radio" | "downloads" | "other";
export type RatedCategory = "news" | "live" | "radio";
export type SaverMode = "saver" | "normal";
export type Bucket = Record<UsageCategory, number>;
export type Rate = { bytes: number; seconds: number };

export type UsageState = {
  version: 1;
  since: number;
  days: Record<string, Bucket>;
  months: Record<string, Bucket>;
  /** Mobile-data share of each day's total (the rest was Wi-Fi). */
  cellularDays: Record<string, number>;
  cellularMonths: Record<string, number>;
  rates: Record<RatedCategory, Record<SaverMode, Rate>>;
  /** Activities whose totals include estimates (no Android counters on this phone). */
  estimated: UsageCategory[];
};

export const CATEGORIES: UsageCategory[] = ["news", "live", "radio", "downloads", "other"];
export const RATED: RatedCategory[] = ["news", "live", "radio"];

export const CATEGORY_LABEL: Record<UsageCategory, string> = {
  news: "News reading",
  live: "Live video",
  radio: "Radio",
  downloads: "Downloads",
  other: "Background (alerts & sync)",
};

/** Minimum measured time in BOTH modes before a saving is shown. */
export const MIN_RATE_SECONDS: Record<RatedCategory, number> = { news: 10 * 60, live: 5 * 60, radio: 5 * 60 };

const DAY_KEEP = 62;
const MONTH_KEEP = 13;
/** Lagos is UTC+1 all year (no daylight saving). */
const LAGOS_OFFSET_MS = 60 * 60 * 1000;

function emptyBucket(): Bucket {
  return { news: 0, live: 0, radio: 0, downloads: 0, other: 0 };
}

function emptyRates(): Record<RatedCategory, Record<SaverMode, Rate>> {
  return {
    news: { saver: { bytes: 0, seconds: 0 }, normal: { bytes: 0, seconds: 0 } },
    live: { saver: { bytes: 0, seconds: 0 }, normal: { bytes: 0, seconds: 0 } },
    radio: { saver: { bytes: 0, seconds: 0 }, normal: { bytes: 0, seconds: 0 } },
  };
}

export function emptyUsage(now = Date.now()): UsageState {
  return { version: 1, since: now, days: {}, months: {}, cellularDays: {}, cellularMonths: {}, rates: emptyRates(), estimated: [] };
}

export function dayKey(at: number): string {
  return new Date(at + LAGOS_OFFSET_MS).toISOString().slice(0, 10);
}

export function monthKey(at: number): string {
  return dayKey(at).slice(0, 7);
}

function finite(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/** Accepts anything read from disk; returns a valid state (fresh one if unreadable). */
export function normaliseUsage(raw: unknown, now = Date.now()): UsageState {
  if (!raw || typeof raw !== "object" || (raw as { version?: unknown }).version !== 1) return emptyUsage(now);
  const source = raw as Partial<UsageState>;
  const buckets = (value: unknown): Record<string, Bucket> => {
    const out: Record<string, Bucket> = {};
    if (!value || typeof value !== "object") return out;
    for (const [key, bucket] of Object.entries(value as Record<string, unknown>)) {
      if (!/^\d{4}-\d{2}(-\d{2})?$/.test(key) || !bucket || typeof bucket !== "object") continue;
      const b = emptyBucket();
      for (const category of CATEGORIES) b[category] = finite((bucket as Record<string, unknown>)[category]);
      out[key] = b;
    }
    return out;
  };
  const numbers = (value: unknown): Record<string, number> => {
    const out: Record<string, number> = {};
    if (!value || typeof value !== "object") return out;
    for (const [key, n] of Object.entries(value as Record<string, unknown>)) if (/^\d{4}-\d{2}(-\d{2})?$/.test(key)) out[key] = finite(n);
    return out;
  };
  const rates = emptyRates();
  for (const category of RATED) {
    for (const mode of ["saver", "normal"] as SaverMode[]) {
      const rate = (source.rates as Record<string, Record<string, Partial<Rate>>> | undefined)?.[category]?.[mode];
      rates[category][mode] = { bytes: finite(rate?.bytes), seconds: finite(rate?.seconds) };
    }
  }
  return {
    version: 1,
    since: finite(source.since) || now,
    days: buckets(source.days),
    months: buckets(source.months),
    cellularDays: numbers(source.cellularDays),
    cellularMonths: numbers(source.cellularMonths),
    rates,
    estimated: Array.isArray(source.estimated) ? source.estimated.filter((c): c is UsageCategory => CATEGORIES.includes(c as UsageCategory)) : [],
  };
}

function prune<T>(record: Record<string, T>, keep: number): Record<string, T> {
  const keys = Object.keys(record).sort();
  if (keys.length <= keep) return record;
  const out: Record<string, T> = {};
  for (const key of keys.slice(-keep)) out[key] = record[key];
  return out;
}

export type UsageEntry = {
  category: UsageCategory;
  bytes: number;
  at: number;
  cellular?: boolean;
  /** True when the bytes are an estimate (e.g. bitrate × time) rather than counted. */
  estimated?: boolean;
  /** Measured active seconds for the rate of this activity in this Data Saver mode. */
  rate?: { mode: SaverMode; seconds: number };
};

/** Adds bytes to the day and month of `at`. Pure: returns a new state. */
export function addUsage(state: UsageState, entry: UsageEntry): UsageState {
  const bytes = finite(entry.bytes);
  const seconds = finite(entry.rate?.seconds);
  if (!bytes && !seconds) return state;
  const day = dayKey(entry.at);
  const month = monthKey(entry.at);
  const days = { ...state.days, [day]: { ...(state.days[day] ?? emptyBucket()) } };
  const months = { ...state.months, [month]: { ...(state.months[month] ?? emptyBucket()) } };
  days[day][entry.category] += bytes;
  months[month][entry.category] += bytes;
  const cellularDays = { ...state.cellularDays };
  const cellularMonths = { ...state.cellularMonths };
  if (entry.cellular && bytes) {
    cellularDays[day] = (cellularDays[day] ?? 0) + bytes;
    cellularMonths[month] = (cellularMonths[month] ?? 0) + bytes;
  }
  let rates = state.rates;
  if (entry.rate && !entry.estimated && RATED.includes(entry.category as RatedCategory)) {
    const category = entry.category as RatedCategory;
    const current = state.rates[category][entry.rate.mode];
    rates = { ...state.rates, [category]: { ...state.rates[category], [entry.rate.mode]: { bytes: current.bytes + bytes, seconds: current.seconds + seconds } } };
  }
  const estimated = entry.estimated && bytes && !state.estimated.includes(entry.category) ? [...state.estimated, entry.category] : state.estimated;
  return {
    ...state,
    days: prune(days, DAY_KEEP),
    months: prune(months, MONTH_KEEP),
    cellularDays: prune(cellularDays, DAY_KEEP),
    cellularMonths: prune(cellularMonths, MONTH_KEEP),
    rates,
    estimated,
  };
}

export function totalOf(bucket: Bucket | undefined): number {
  if (!bucket) return 0;
  return CATEGORIES.reduce((sum, category) => sum + bucket[category], 0);
}

export function bucketFor(state: UsageState, key: string): Bucket {
  return (key.length === 7 ? state.months[key] : state.days[key]) ?? emptyBucket();
}

/** Most recent `count` days (newest first), including days with no use. */
export function recentDays(state: UsageState, now = Date.now(), count = 7): { key: string; bucket: Bucket; cellular: number }[] {
  return Array.from({ length: count }, (_, index) => {
    const key = dayKey(now - index * 86_400_000);
    return { key, bucket: bucketFor(state, key), cellular: state.cellularDays[key] ?? 0 };
  });
}

export function recentMonths(state: UsageState): { key: string; bucket: Bucket; cellular: number }[] {
  return Object.keys(state.months).sort().reverse().map((key) => ({ key, bucket: state.months[key], cellular: state.cellularMonths[key] ?? 0 }));
}

export type Saving = { normalPerHour: number; saverPerHour: number; percent: number; normalSeconds: number; saverSeconds: number };

/**
 * Measured saving for one activity, or null when either mode has too little
 * measured time (or the "normal" rate is zero). Never extrapolated.
 */
export function measuredSaving(state: UsageState, category: RatedCategory): Saving | null {
  const normal = state.rates[category].normal;
  const saver = state.rates[category].saver;
  const min = MIN_RATE_SECONDS[category];
  if (normal.seconds < min || saver.seconds < min || normal.bytes <= 0) return null;
  const normalPerHour = (normal.bytes / normal.seconds) * 3600;
  const saverPerHour = (saver.bytes / saver.seconds) * 3600;
  const percent = Math.round((1 - saverPerHour / normalPerHour) * 100);
  return { normalPerHour, saverPerHour, percent, normalSeconds: normal.seconds, saverSeconds: saver.seconds };
}

/** Measured bytes-per-hour for one mode, or null with too little measured time. */
export function measuredRate(state: UsageState, category: RatedCategory, mode: SaverMode): number | null {
  const rate = state.rates[category][mode];
  if (rate.seconds < MIN_RATE_SECONDS[category] || rate.bytes <= 0) return null;
  return (rate.bytes / rate.seconds) * 3600;
}

export function formatBytes(bytes: number): string {
  const n = finite(bytes);
  if (n < 1024) return `${Math.round(n)} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10 * 1024 ? 1 : 0)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(n < 10 * 1024 * 1024 ? 1 : 0)} MB`;
  return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

/**
 * Splits a counter delta between activities. Exact download bytes (counted by the
 * downloader) come off the top so they are never counted twice; the rest goes to
 * whichever activity was running (live video beats radio beats reading).
 */
export function attribute(delta: number, exactDownloadBytes: number, activity: { live: boolean; radio: boolean; foreground: boolean }): { category: UsageCategory; bytes: number }[] {
  const total = finite(delta);
  const downloads = Math.min(total, finite(exactDownloadBytes));
  const rest = total - downloads;
  const out: { category: UsageCategory; bytes: number }[] = [];
  if (downloads) out.push({ category: "downloads", bytes: downloads });
  if (rest) out.push({ category: activity.live ? "live" : activity.radio ? "radio" : activity.foreground ? "news" : "other", bytes: rest });
  return out;
}
