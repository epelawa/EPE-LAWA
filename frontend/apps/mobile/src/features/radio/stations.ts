/**
 * Radio station records for the mobile app.
 *
 * These mirror the public website's station constants exactly
 * (frontend/apps/main/lib/eagle-radio.ts, guts-radio.ts, radio-lagos.ts).
 * Every stream URL is grounded in what the station's own public player uses —
 * no invented URLs. Keep the two in sync when the website changes a source.
 */

export const LAGOS_STATION = {
  id: "lagos" as const,
  name: "Radio Lagos",
  frequency: "107.5 FM",
  /** Public HTTPS stream for Radio Lagos 107.5 FM (same source as the website). */
  streamUrl: "https://azstream.elektranbroadcast.com/listen/radiolagos1075/radio.mp3",
  note: null,
};

export const GUTS_STATION = {
  id: "guts" as const,
  name: "Guts FM",
  frequency: "104.9 FM",
  /** Public stream used by Guts FM's own Listen Live player (same source as the website). */
  streamUrl: "https://stream.voltsradio.com/listen/cfm/radio.mp3",
  note: null,
};

export const EAGLE_STATION = {
  id: "eagle" as const,
  name: "Eagle FM",
  frequency: "102.5 FM",
  /** Eagle FM's own site player points at this public Zeno.fm stream (same source as the website). */
  streamUrl: "https://stream.zeno.fm/tqfux3rznv8uv",
  /** Eagle's stream has been slow to respond before; say so plainly instead of hiding it. */
  note: "Eagle's own player uses this public stream; availability can vary.",
};

export const STATIONS = [LAGOS_STATION, GUTS_STATION, EAGLE_STATION] as const;

export type StationId = (typeof STATIONS)[number]["id"];

export type RadioStation = (typeof STATIONS)[number];

const STATIONS_BY_ID: Record<StationId, RadioStation> = {
  lagos: LAGOS_STATION,
  guts: GUTS_STATION,
  eagle: EAGLE_STATION,
};

export function stationById(id: StationId): RadioStation {
  return STATIONS_BY_ID[id] ?? LAGOS_STATION;
}

export function stationLabel(station: RadioStation): string {
  return `${station.name} ${station.frequency}`;
}
