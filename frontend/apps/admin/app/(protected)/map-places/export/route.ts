import { createStaffClient } from "../../../../lib/supabase";
import { placesCsv, placesGeoJson, type ExportPlace } from "../../../../lib/gazetteer-import";

export const dynamic = "force-dynamic";

const COLUMNS = "slug,name,aliases,kind,category,traditional_district,lga,latitude,longitude,location_source,location_confirmed,verification_status,published,address,phone,source_ids,external_id";

/** The whole gazetteer (not merged duplicates) as CSV or GeoJSON, for staff with either map places permission. */
export async function GET(request: Request): Promise<Response> {
  const db = await createStaffClient();
  const [manage, importer] = await Promise.all([
    db.rpc("has_capability", { p_capability: "map.places.manage" }),
    db.rpc("has_capability", { p_capability: "map.places.import" }),
  ]);
  if (manage.data !== true && importer.data !== true) return new Response("Forbidden", { status: 403 });
  const places: ExportPlace[] = [];
  for (let from = 0; from < 12_000; from += 1000) {
    const { data, error } = await db.from("gazetteer_places").select(COLUMNS).is("merged_into", null).order("slug").range(from, from + 999);
    if (error) return new Response("Places unavailable", { status: 503 });
    places.push(...(data ?? []) as unknown as ExportPlace[]);
    if ((data ?? []).length < 1000) break;
  }
  const geojson = new URL(request.url).searchParams.get("format") === "geojson";
  const day = new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Lagos" });
  return new Response(geojson ? placesGeoJson(places) : placesCsv(places), {
    headers: {
      "content-type": geojson ? "application/geo+json; charset=utf-8" : "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="epe-lawa-places-${day}.${geojson ? "geojson" : "csv"}"`,
      "cache-control": "private, no-store",
    },
  });
}
