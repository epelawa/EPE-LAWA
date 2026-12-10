import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createGazetteerIndex, type GazetteerIndex, type Settlement, type SettlementMatch } from "../epe-gazetteer";
import { GAZETTEER_COLUMNS, pickMapResult, placeFromRow, type GazetteerRow, type OsmCandidate } from "../gazetteer-records";
import { EPE_DIVISION_BOUNDS } from "../epe-area";
import { fetchPublicText } from "./safe-fetch";

/**
 * The live gazetteer for the Map AI (T145): published places from
 * gazetteer_places (the knowledge bank's settlements, staff-added places,
 * imported GIS / GRID3 facilities, confirmed and found points), indexed with
 * the same spelling-tolerant matcher as the bundled bank. Kept in memory for a
 * few minutes; when the database can't be reached the bundled bank is used.
 */
const CACHE_MS = 5 * 60_000;
const MAX_PLACES = 6000;
let cache: { at: number; index: GazetteerIndex } | null = null;
let loading: Promise<GazetteerIndex | null> | null = null;

export async function liveGazetteer(db: SupabaseClient): Promise<GazetteerIndex | null> {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.index;
  loading ??= (async () => {
    try {
      const { data, error } = await db.from("gazetteer_places").select(GAZETTEER_COLUMNS)
        .eq("published", true).is("merged_into", null).order("slug").limit(MAX_PLACES);
      if (error || !data?.length) return cache?.index ?? null;
      const index = createGazetteerIndex((data as unknown as GazetteerRow[]).map(placeFromRow));
      cache = { at: Date.now(), index };
      return index;
    } catch {
      return cache?.index ?? null;
    } finally {
      loading = null;
    }
  })();
  return loading;
}

/** Keep a point the Map AI found on the in-memory record, so the next answer has it at once. */
function remember(place: Settlement, latitude: number, longitude: number, note: string) {
  place.latitude = latitude;
  place.longitude = longitude;
  place.location = "openstreetmap";
  place.locationConfirmed = false;
  place.locationNote = note;
}

const SEARCHABLE = new Set(["settlement", "landmark", "admin_area"]);
/** Places a search just failed to find: not searched again for a day (per server instance). */
const MISSES = new Map<string, number>();
const MISS_MS = 24 * 60 * 60_000;
const searchable = (place: Settlement) => place.latitude === null && SEARCHABLE.has(place.kind ?? "settlement")
  && !/^Not found/.test(place.locationNote ?? "") && Date.now() - (MISSES.get(place.id) ?? 0) > MISS_MS;

/**
 * Owner brief T145, "the AI should find it itself": a place the question names
 * that has no point yet is looked up on OpenStreetMap (inside Epe Division
 * only, one search at a time). A convincing result — same or close name, a
 * village/area-type result — is used for this answer and saved to the
 * gazetteer as an unconfirmed point for staff to check. Never a model-made
 * coordinate; a place with an existing point is never moved.
 */
export async function locateMissing(db: SupabaseClient, matches: readonly SettlementMatch[], budgetMs: number, live: boolean, known: readonly OsmCandidate[] = []): Promise<SettlementMatch[]> {
  const missing = matches.filter((m) => searchable(m.settlement)).slice(0, 2);
  if (!missing.length) return [...matches];
  const deadline = Date.now() + budgetMs;
  for (const match of missing) {
    const place = match.settlement;
    // The question's own map search often already found it: no second request.
    let hit = [place.name, ...place.aliases].map((name) => pickMapResult(name, known, place.kind === "landmark")).find(Boolean) ?? null;
    if (!hit) {
      const left = deadline - Date.now();
      if (left < 400) break;
      hit = await searchMap(place, Math.min(left, 4000));
      if (!hit) MISSES.set(place.id, Date.now());
      if (MISSES.size > 2000) MISSES.clear();
    }
    if (!hit) continue;
    const note = `OpenStreetMap: ${hit.label}`.slice(0, 300);
    remember(place, hit.latitude, hit.longitude, note);
    // Bundled-bank fallback records share slugs with the database seed, so the find is kept either way.
    if (live || /^epe-/.test(place.id)) {
      await Promise.race([
        db.rpc("gazetteer_ai_location", { p_slug: place.id, p_latitude: hit.latitude, p_longitude: hit.longitude, p_note: note }).then(() => undefined, () => undefined),
        new Promise((resolve) => setTimeout(resolve, 1200)),
      ]);
    }
  }
  return [...matches];
}

async function searchMap(place: Settlement, timeoutMs: number) {
  const { west, south, east, north } = EPE_DIVISION_BOUNDS;
  const url = new URL("https://nominatim.openstreetmap.org/search");
  const area = place.district ? `${place.district.replace(/ District$/, "")}, Epe` : "Epe";
  url.searchParams.set("q", `${place.name}, ${area}, Lagos, Nigeria`);
  url.searchParams.set("format", "jsonv2");
  url.searchParams.set("limit", "5");
  url.searchParams.set("countrycodes", "ng");
  url.searchParams.set("viewbox", `${west},${north},${east},${south}`);
  url.searchParams.set("bounded", "1");
  const page = await fetchPublicText(url.toString(), { timeoutMs, maxBytes: 200_000, accept: "application/json", allowHosts: (host) => host === "nominatim.openstreetmap.org" });
  if (!page || page.status >= 400) return null;
  try {
    const rows = JSON.parse(page.text) as OsmCandidate[];
    const names = [place.name, ...place.aliases];
    for (const name of names) {
      const hit = pickMapResult(name, rows, place.kind === "landmark");
      if (hit) return hit;
    }
  } catch {
    return null;
  }
  return null;
}

export type NearbyPlace = { name: string; kind: string; category: string | null; latitude: number; longitude: number; distanceKm: number; confirmed: boolean; source: string | null; status: string };

/** Nearest published places of a category to a point (PostGIS on Supabase). Straight-line distance only. */
export async function nearbyPlaces(db: SupabaseClient, origin: { latitude: number; longitude: number }, category: string, radiusKm = 15): Promise<NearbyPlace[]> {
  try {
    const { data, error } = await db.rpc("gazetteer_nearby", { p_latitude: origin.latitude, p_longitude: origin.longitude, p_category: category, p_kind: null, p_radius_km: radiusKm, p_limit: 5 });
    if (error || !Array.isArray(data)) return [];
    return (data as { name: string; kind: string; category: string | null; latitude: number; longitude: number; distance_km: number; location_confirmed: boolean; location_source: string | null; verification_status: string }[])
      .map((row) => ({ name: row.name, kind: row.kind, category: row.category, latitude: Number(row.latitude), longitude: Number(row.longitude), distanceKm: Math.round(Number(row.distance_km) * 10) / 10, confirmed: row.location_confirmed, source: row.location_source, status: row.verification_status }));
  } catch {
    return [];
  }
}
