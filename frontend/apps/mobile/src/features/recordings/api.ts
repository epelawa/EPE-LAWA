import type { Recording } from "./core";
export const RECORDINGS_QUERY_KEY = ["live", "recordings"] as const;
/** Retired: do not fetch or expose existing recorded media. */
export async function fetchRecordings(): Promise<Recording[]> { return []; }
