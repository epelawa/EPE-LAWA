import { supabase, rows } from "../../lib/supabase";
import { RECORDING_COLUMNS, toRecording, type Recording, type RecordingRow } from "./core";

export const RECORDINGS_QUERY_KEY = ["live", "recordings"] as const;

/** Ready, unexpired past shows (public read; RLS enforces both). One small request, cached. */
export async function fetchRecordings(): Promise<Recording[]> {
  const data = await rows<RecordingRow>(
    "live_recordings",
    supabase()
      .from("live_recordings")
      .select(RECORDING_COLUMNS)
      .eq("status", "ready")
      .gt("expires_at", new Date().toISOString())
      .order("recorded_at", { ascending: false })
      .limit(30),
  );
  return data.map(toRecording).filter((r): r is Recording => r !== null);
}
