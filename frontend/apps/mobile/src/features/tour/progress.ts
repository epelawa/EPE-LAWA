import { TOURS, TOUR_VERSION, type TourId } from "./steps";

export type TourProgressStatus = "in_progress" | "completed" | "skipped";
export type TourProgress = {
  version: number;
  index: number;
  status: TourProgressStatus;
  updatedAt: string;
};
export type TourProgressMap = Partial<Record<TourId, TourProgress>>;

const STATUSES = new Set<TourProgressStatus>(["in_progress", "completed", "skipped"]);

export function normalizeTourProgress(value: unknown): TourProgressMap {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const normalized: TourProgressMap = {};
  for (const [key, candidate] of Object.entries(value)) {
    if (!(key in TOURS) || !candidate || typeof candidate !== "object") continue;
    const row = candidate as Record<string, unknown>;
    if (
      typeof row.version !== "number" || !Number.isInteger(row.version) || row.version <= 0 ||
      typeof row.index !== "number" || !Number.isInteger(row.index) || row.index < 0 ||
      typeof row.status !== "string" || !STATUSES.has(row.status as TourProgressStatus) ||
      typeof row.updatedAt !== "string"
    ) continue;
    normalized[key as TourId] = {
      version: row.version,
      index: row.index,
      status: row.status as TourProgressStatus,
      updatedAt: row.updatedAt,
    };
  }
  return normalized;
}

export function canResumeTour(progress: TourProgressMap, tour: TourId): boolean {
  const saved = progress[tour];
  return saved?.version === TOUR_VERSION[tour] && saved?.status === "in_progress";
}

export function clampTourIndex(tour: TourId, index: number): number {
  const length = TOURS[tour].length;
  if (!Number.isFinite(index)) return 0;
  return Math.max(0, Math.min(Math.trunc(index), length - 1));
}
