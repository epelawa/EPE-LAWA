import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (rel) => readFileSync(new URL(`../../${rel}`, import.meta.url), "utf8");
const lib = await import("../apps/admin/lib/gazetteer-import.ts");
const outcome = await import("../apps/main/lib/web-action-outcome.ts");

test("CSV facility lists import: columns by name, quotes, swapped columns, categories and aliases", () => {
  const csv = "\uFEFFFacility Name,Type,Latitude,Longitude,Alt Names,LGA,Phone,GlobalID\r\n"
    + "\"Epe General Hospital\",General Hospital,6.5861,3.9812,General Hospital Epe; Ile Iwosan,Epe,+234 801 234 5678,{A1}\r\n"
    + "\"Poka Police Division, Epe\",police_station,3.9701,6.5902,,Epe,,{A2}\r\n"
    + ",School,6.6,3.9,,,,\r\n"
    + "Ikeja Clinic,Clinic,6.6018,3.3515,,Ikeja,,\r\n";
  const { rows, problems } = lib.parseCsv(csv);
  assert.equal(rows.length, 3);
  assert.deepEqual(problems, ["Line 4: no name"]);
  assert.deepEqual(rows[0], { name: "Epe General Hospital", latitude: 6.5861, longitude: 3.9812, aliases: ["General Hospital Epe", "Ile Iwosan"], category: "health", lga: "Epe", phone: "+234 801 234 5678", external_id: "{A1}" });
  assert.equal(rows[1].name, "Poka Police Division, Epe");
  assert.deepEqual([rows[1].latitude, rows[1].longitude, rows[1].category], [6.5902, 3.9701, "police"], "swapped lat/lon columns are put right");
  assert.equal(rows[2].longitude, 3.3515, "outside Epe is passed on; the database leaves it out and counts it");
  assert.equal(lib.parseCsv("name;lat;lon\nOdo Noforija;6.63007;3.98556\n").rows[0].latitude, 6.63007, "semicolon CSV");
});

test("GeoJSON and ArcGIS results import in WGS84 only; polygons become a centre point", () => {
  const doc = {
    type: "FeatureCollection",
    features: [
      { type: "Feature", geometry: { type: "Point", coordinates: [3.9833, 6.5833] }, properties: { NAME: "Epe Fish Market", amenity: "marketplace" } },
      { type: "Feature", geometry: { type: "Polygon", coordinates: [[[3.9, 6.6], [3.92, 6.6], [3.92, 6.62], [3.9, 6.62], [3.9, 6.6]]] }, properties: { ward_name: "x", name: "Ward A", kind: "admin_area" } },
      { type: "Feature", geometry: null, properties: { name: "Imokun" } },
    ],
  };
  const { rows } = lib.parseGeoJson(doc);
  assert.deepEqual(rows[0], { name: "Epe Fish Market", latitude: 6.5833, longitude: 3.9833, category: "market" });
  assert.equal(rows[1].kind, "admin_area");
  assert.ok(Math.abs(rows[1].latitude - 6.608) < 0.001 && Math.abs(rows[1].longitude - 3.908) < 0.001);
  assert.deepEqual(rows[2], { name: "Imokun" });
  const projected = lib.parseGeoJson({ type: "FeatureCollection", crs: { properties: { name: "urn:ogc:def:crs:EPSG::32631" } }, features: [] });
  assert.match(projected.problems[0], /Export it as WGS84/);
  assert.equal(lib.rowFrom({ name: "Ita Oko" }, { latitude: 735000, longitude: 540000 }), "coordinates are not latitude/longitude (WGS84)");
  const esri = lib.parseGeoJson({ features: [{ attributes: { facility_name: "PHC Ejinrin", category: "Primary Health Care" }, geometry: { x: 3.86, y: 6.62 } }] });
  assert.deepEqual(esri.rows[0], { name: "PHC Ejinrin", latitude: 6.62, longitude: 3.86, category: "health" });
  assert.equal(lib.parsePlacesFile("{oops", "a.geojson").problems[0], "The JSON could not be read.");
});

test("ArcGIS fetches only the knowledge bank's two hosts, only inside Epe Division, as WGS84 GeoJSON", () => {
  const url = new URL(lib.arcgisQueryUrl("https://services3.arcgis.com/BU6Aadhn6tbBEdyk/ArcGIS/rest/services/GRID3_Health/FeatureServer/0", 1000));
  assert.equal(url.origin + url.pathname, "https://services3.arcgis.com/BU6Aadhn6tbBEdyk/ArcGIS/rest/services/GRID3_Health/FeatureServer/0/query");
  assert.equal(url.searchParams.get("outSR"), "4326");
  assert.equal(url.searchParams.get("f"), "geojson");
  assert.equal(url.searchParams.get("geometry"), "3.6,6.4,4.37,6.76");
  assert.equal(url.searchParams.get("resultOffset"), "1000");
  assert.ok(lib.arcgisQueryUrl("https://services8.arcgis.com/oTalEaSXAuyNT7xf/ArcGIS/rest/services/DIGITAL_MAPPING_GROUP_6__MAP_OF_EPE_WFL1/FeatureServer/2/query"));
  for (const bad of ["http://services3.arcgis.com/a/ArcGIS/rest/services/x/FeatureServer/0", "https://evil.example/a/ArcGIS/rest/services/x/FeatureServer/0",
    "https://services3.arcgis.com.evil.example/a/ArcGIS/rest/services/x/FeatureServer/0", "https://services3.arcgis.com/a/ArcGIS/rest/services/x/FeatureServer",
    "https://user:pw@services3.arcgis.com/a/ArcGIS/rest/services/x/FeatureServer/0", "not a url"]) assert.equal(lib.arcgisQueryUrl(bad), null, bad);
});

test("exports are spreadsheet-safe and GeoJSON is longitude first", () => {
  const place = { slug: "epe-x", name: "=HYPERLINK(\"evil\")", aliases: ["A", "B"], kind: "settlement", category: null, traditional_district: "Epe District", lga: "Epe", latitude: "6.630070", longitude: "3.985560", location_source: "staff", location_confirmed: true, verification_status: "MAPPED_SECONDARY", published: true, address: null, phone: "-5", source_ids: ["S3"], external_id: null };
  const csv = lib.placesCsv([place]);
  assert.match(csv, /^slug,name,aliases,/);
  assert.match(csv, /"'=HYPERLINK\(""evil""\)"/);
  assert.match(csv, /"A; B"/);
  assert.match(csv, /,"-5",/, "a plain negative number stays a number");
  const geo = JSON.parse(lib.placesGeoJson([place, { ...place, latitude: null, longitude: null }]));
  assert.deepEqual(geo.features[0].geometry, { type: "Point", coordinates: [3.98556, 6.63007] });
  assert.equal(geo.features[1].geometry, null);
});

test("the admin Map places page, its actions and export are mounted and capability-gated", () => {
  const page = read("frontend/apps/admin/app/(protected)/map-places/page.tsx");
  const actions = read("frontend/apps/admin/app/(protected)/map-places/actions.ts");
  assert.match(read("frontend/apps/main/app/admin/(protected)/map-places/page.tsx"), /export \{ default \} from "..\/..\/..\/..\/..\/admin\/app\/\(protected\)\/map-places\/page";/);
  assert.match(read("frontend/apps/main/app/admin/(protected)/map-places/export/route.ts"), /export \{ GET \} from/);
  assert.match(read("frontend/apps/main/public/manus-routes.json"), /"path": "\/admin\/map-places"/);
  for (const [name, cap] of [["savePlace", "manage"], ["reviewPlace", "manage"], ["locateMissingPlaces", "manage"], ["importPlacesFile", "import"], ["importArcgisLayer", "import"]]) {
    assert.match(actions, new RegExp(`export async function ${name}\\([^)]*\\): Promise<void> \\{\\n  const db = await createStaffClient\\(\\);\\n  if \\(!await allowed\\(db, "map\\.places\\.${cap}"\\)\\)`), name);
  }
  assert.match(actions, /db\.rpc\("gazetteer_place_save"/);
  assert.match(actions, /db\.rpc\("gazetteer_import"/);
  assert.match(actions, /db\.rpc\("gazetteer_place_locate"/);
  assert.match(actions, /allowHosts: \(host\) => \(ARCGIS_HOSTS as readonly string\[\]\)\.includes\(host\)/);
  assert.match(actions, /each external id is scoped to its dataset/);
  assert.match(page, /closeSpelling\(query, name\)/, "staff search forgives spelling like the Map AI");
  assert.match(page, /Found by map search · check/);
  assert.match(read("frontend/apps/admin/app/(protected)/map-places/export/route.ts"), /if \(manage\.data !== true && importer\.data !== true\) return new Response\("Forbidden", \{ status: 403 \}\);/);
});

test("the app has Map places with the website's actions, and failures read as failures", () => {
  const web = read("frontend/apps/main/lib/mobile-web-actions.ts");
  for (const [name, cap] of [["save", "manage"], ["review", "manage"], ["locate", "manage"], ["arcgis", "import"]]) assert.match(web, new RegExp(`"map-places\\.${name}": \\{[^\\n]*caps: \\["map\\.places\\.${cap}"\\]`));
  const screen = read("frontend/apps/mobile/app/admin/map-places.tsx");
  assert.match(screen, /<AdminGate>/);
  assert.match(screen, /export \{ RouteErrorBoundary as ErrorBoundary \}/);
  assert.match(screen, /soundsLike\(typed, target\)/);
  assert.match(screen, /A save resends every field the website form has, so nothing is wiped\./);
  assert.match(read("frontend/apps/mobile/src/features/admin/tools.ts"), /href: "\/map-places", screen: "\/admin\/map-places"/);
  assert.equal(outcome.outcomeFromRedirect("/admin/map-places?error=location_outside_epe_division").ok, false);
  assert.match(outcome.outcomeFromRedirect("/admin/map-places?error=location_outside_epe_division").message, /outside Epe Division/);
  assert.match(outcome.outcomeFromRedirect("/admin/map-places?result=imported&added=12&updated=3&skipped=1&outside=4&published=1&cut=0").message, /^Import finished: 12 added, 3 filled in, 1 skipped, 4 outside Epe Division\.$/);
  assert.equal(outcome.outcomeFromRedirect("/admin/map-places?result=publish&edit=7a1e5c0b-1442-4e0a-9b1d-0d3e1b6a2144").message, "Published: the Map AI can use this place within five minutes.");
  assert.equal(outcome.outcomeFromRedirect("/admin/map-places?result=saved&edit=7a1e5c0b-1442-4e0a-9b1d-0d3e1b6a2144").ok, true);
});
