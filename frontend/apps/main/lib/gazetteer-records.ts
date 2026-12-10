/**
 * Database gazetteer rows → the Map AI's place records, plus the small
 * decisions the assistant makes around them (T145):
 *
 * - which facility a question asks for ("nearest hospital" → health);
 * - which OpenStreetMap result really is the village the visitor named, when
 *   the Map AI looks a missing location up itself;
 * - the label shown on a map pin, by where its point came from.
 *
 * Pure functions, no server-only imports; tested in Node.
 */
import { cautionFor, ownerNoteFor, type LocationSource, type Settlement } from "./epe-gazetteer";
import { closeSpelling, squashName } from "./place-spelling";
import { insideEpeDivision } from "./epe-area";

export type GazetteerRow = {
  slug: string;
  name: string;
  aliases: string[] | null;
  kind: string;
  category: string | null;
  traditional_district: string | null;
  lga: string | null;
  latitude: number | string | null;
  longitude: number | string | null;
  location_source: string | null;
  location_confirmed: boolean | null;
  location_note: string | null;
  verification_status: string;
  source_ids: string[] | null;
  address: string | null;
  description: string | null;
  phone: string | null;
  notes: string | null;
};

/** Columns the Map AI reads (published, unmerged places only). */
export const GAZETTEER_COLUMNS = "slug,name,aliases,kind,category,traditional_district,lga,latitude,longitude,location_source,location_confirmed,location_note,verification_status,source_ids,address,description,phone,notes";

const SOURCES = new Set<LocationSource>(["knowledge_bank", "staff", "openstreetmap", "import"]);

export function placeFromRow(row: GazetteerRow): Settlement {
  const latitude = row.latitude === null ? null : Number(row.latitude);
  const longitude = row.longitude === null ? null : Number(row.longitude);
  const located = latitude !== null && longitude !== null && insideEpeDivision(latitude, longitude);
  return {
    id: row.slug,
    name: row.name,
    aliases: row.aliases ?? [],
    district: row.traditional_district,
    lga: row.lga || "Epe",
    latitude: located ? latitude : null,
    longitude: located ? longitude : null,
    status: row.verification_status,
    sources: row.source_ids ?? [],
    note: ownerNoteFor(row.name) ?? row.notes,
    caution: cautionFor(row.name),
    kind: row.kind,
    category: row.category,
    location: located && row.location_source && SOURCES.has(row.location_source as LocationSource) ? (row.location_source as LocationSource) : null,
    locationConfirmed: located && row.location_confirmed === true,
    locationNote: row.location_note,
    address: row.address,
    description: row.description,
    phone: row.phone,
  };
}

const FACILITY_WORDS: readonly [RegExp, string][] = [
  [/\b(hospitals?|clinics?|health ?cent(re|er)s?|phc|pharmac(y|ies)|chemists?|doctors?|maternity|medical)\b/, "health"],
  [/\b(police|police station|divisional police|patrol)\b/, "police"],
  [/\b(fire ?(station|service|brigade)s?)\b/, "fire"],
  [/\b(schools?|primary school|secondary school|college|polytechnic|universit(y|ies))\b/, "school"],
  [/\b(markets?|oja)\b/, "market"],
  [/\b(banks?|atms?)\b/, "bank"],
  [/\b(churche?s?|mosques?|masjid|cathedral|parish)\b/, "worship"],
  [/\b(motor parks?|bus stops?|bus terminal|garage|jett(y|ies)|ferry|boat terminal)\b/, "transport"],
  [/\b(local government|secretariat|council office|government office|lcda office|courts?)\b/, "government"],
];

/** The facility category a "nearest …" / "… around X" question asks for, or null. */
export function facilityCategory(question: string): string | null {
  const text = question.toLowerCase();
  if (!/\b(near(est|by)?|closest|around|close to|in|at|any|where)\b/.test(text)) return null;
  for (const [pattern, category] of FACILITY_WORDS) if (pattern.test(text)) return category;
  return null;
}

export type OsmCandidate = { display_name?: string; name?: string; type?: string; addresstype?: string; category?: string; lat?: string; lon?: string };

/** Map result types that can stand for a village, area or landmark of that name. */
const PLACE_TYPES = new Set(["village", "hamlet", "suburb", "neighbourhood", "quarter", "town", "locality", "isolated_dwelling", "residential", "city_block", "island", "farm", "allotments"]);

/**
 * The map result that really is the place the visitor named: inside Epe
 * Division, a place-type result (or any result for a landmark), and its own
 * name the same or a close spelling of ours. Null when none is convincing.
 */
export function pickMapResult(name: string, rows: readonly OsmCandidate[], landmark = false): { latitude: number; longitude: number; label: string } | null {
  const ours = squashName(name);
  for (const row of rows) {
    const latitude = Number(row.lat), longitude = Number(row.lon);
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || !insideEpeDivision(latitude, longitude)) continue;
    const own = (row.name || (row.display_name ?? "").split(",")[0] || "").trim();
    if (!own) continue;
    const theirs = squashName(own);
    const same = theirs === ours || closeSpelling(own, name) || (ours.length >= 6 && (theirs.startsWith(ours) || ours.startsWith(theirs)));
    if (!same) continue;
    const type = (row.addresstype || row.type || "").toLowerCase();
    if (!landmark && !PLACE_TYPES.has(type) && row.category !== "place" && row.category !== "boundary") continue;
    return { latitude: Math.round(latitude * 1e6) / 1e6, longitude: Math.round(longitude * 1e6) / 1e6, label: (row.display_name ?? own).slice(0, 200) };
  }
  return null;
}

/** "verified" only for staff-confirmed points; OpenStreetMap finds say so; imported data is a dataset pin. */
export function pinSourceFor(place: Settlement): "verified" | "openstreetmap" | "dataset" | null {
  if (place.latitude === null || place.longitude === null) return null;
  if (place.locationConfirmed) return "verified";
  return place.location === "openstreetmap" ? "openstreetmap" : "dataset";
}
