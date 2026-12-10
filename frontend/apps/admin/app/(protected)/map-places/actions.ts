"use server";
import { revalidatePath } from "next/cache";
import { refreshPublic } from "../../../lib/public-refresh";
import { adminRedirect as redirect } from "../../../lib/admin-redirect";
import { adminHref } from "../../../lib/admin-path";
import { createStaffClient } from "../../../lib/supabase";
import { fetchPublicText } from "../../../../main/lib/ai/safe-fetch";
import { pickMapResult, type OsmCandidate } from "../../../../main/lib/gazetteer-records";
import {
  arcgisQueryUrl, ARCGIS_HOSTS, EPE_BOX, MAX_IMPORT_BYTES, MAX_IMPORT_ROWS, parseGeoJson, parsePlacesFile,
  PLACE_CATEGORIES, PLACE_DISTRICTS, PLACE_KINDS, PLACE_STATUSES, type ImportRow,
} from "../../../lib/gazetteer-import";

const PAGE = "/map-places";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const val = (form: FormData, key: string, max: number) => { const v = form.get(key); return typeof v === "string" ? v.trim().slice(0, max) : ""; };
const oneOf = <T extends string>(value: string, list: readonly T[]): T | null => (list as readonly string[]).includes(value) ? value as T : null;
const back = (query: string) => adminHref(`${PAGE}?${query}`);

type Staff = Awaited<ReturnType<typeof createStaffClient>>;
async function allowed(db: Staff, capability: "map.places.manage" | "map.places.import"): Promise<boolean> {
  const cap = await db.rpc("has_capability", { p_capability: capability });
  return !cap.error && cap.data === true;
}

/** Database error codes as the short result keys the page explains. */
function failure(message: string | undefined): string {
  const known = ["place_name_required", "place_coordinates_pair", "place_not_found", "place_merged", "place_retired", "place_has_no_location",
    "invalid_merge_target", "location_outside_epe_division", "verified_import_needs_manage", "import_row_count", "map_places_permission_required"];
  const hit = known.find((code) => message?.includes(code));
  if (hit) return hit;
  if (message?.includes("gazetteer_location_in_epe") || message?.includes("check constraint")) return "invalid_values";
  return "failed";
}

function done(params: Record<string, string | number>) {
  revalidatePath(adminHref(PAGE));
  refreshPublic("map");
  return redirect(back(new URLSearchParams(Object.entries(params).map(([key, value]) => [key, String(value)])).toString()));
}

/** Create or correct one place (map.places.manage). Typed coordinates are a staff-confirmed point. */
export async function savePlace(form: FormData): Promise<void> {
  const db = await createStaffClient();
  if (!await allowed(db, "map.places.manage")) return await redirect(back("error=denied"));
  const id = val(form, "id", 36);
  if (id && !UUID.test(id)) return await redirect(back("error=invalid"));
  const latitude = val(form, "latitude", 20), longitude = val(form, "longitude", 20);
  const place = {
    name: val(form, "name", 160),
    aliases: val(form, "aliases", 2000).split(/[;\n,]/).map((alias) => alias.trim()).filter(Boolean).slice(0, 30),
    kind: oneOf(val(form, "kind", 20), PLACE_KINDS) ?? "settlement",
    category: oneOf(val(form, "category", 20), PLACE_CATEGORIES),
    traditional_district: oneOf(val(form, "traditional_district", 40), PLACE_DISTRICTS),
    lga: val(form, "lga", 80) || "Epe",
    lcda: val(form, "lcda", 80) || null,
    ward: val(form, "ward", 120) || null,
    address: val(form, "address", 300) || null,
    description: val(form, "description", 2000) || null,
    phone: val(form, "phone", 25) || null,
    website: val(form, "website", 500) || null,
    latitude: latitude ? Number(latitude) : null,
    longitude: longitude ? Number(longitude) : null,
    verification_status: oneOf(val(form, "verification_status", 40), [...PLACE_STATUSES, "RETIRED"] as const) ?? "UNVERIFIED",
    published: form.get("published") === "on",
    source_note: val(form, "source_note", 1200) || null,
    source_url: val(form, "source_url", 500) || null,
    notes: val(form, "notes", 2000) || null,
  };
  if (place.latitude !== null && (!Number.isFinite(place.latitude) || place.latitude < EPE_BOX.south || place.latitude > EPE_BOX.north)) return await redirect(back(`error=location_outside_epe_division${id ? `&edit=${id}` : "&new=1"}`));
  if (place.longitude !== null && (!Number.isFinite(place.longitude) || place.longitude < EPE_BOX.west || place.longitude > EPE_BOX.east)) return await redirect(back(`error=location_outside_epe_division${id ? `&edit=${id}` : "&new=1"}`));
  const result = await db.rpc("gazetteer_place_save", { p_id: id || null, p_place: place });
  if (result.error) return await redirect(back(`error=${failure(result.error.message)}${id ? `&edit=${id}` : "&new=1"}`));
  return await done({ result: "saved", edit: String(result.data) });
}

/** Publish, hide, confirm or clear a location, retire, or merge a duplicate into another place. */
export async function reviewPlace(form: FormData): Promise<void> {
  const db = await createStaffClient();
  if (!await allowed(db, "map.places.manage")) return await redirect(back("error=denied"));
  const id = val(form, "id", 36);
  const action = oneOf(val(form, "action", 20), ["publish", "unpublish", "confirm_location", "clear_location", "retire", "merge"] as const);
  if (!UUID.test(id) || !action) return await redirect(back("error=invalid"));
  let target: string | null = null;
  if (action === "merge") {
    const slug = val(form, "target", 120).toLowerCase();
    const found = await db.from("gazetteer_places").select("id").eq("slug", slug).is("merged_into", null).maybeSingle();
    if (found.error || !found.data) return await redirect(back(`error=invalid_merge_target&edit=${id}`));
    target = String((found.data as { id: string }).id);
  }
  const result = await db.rpc("gazetteer_place_review", { p_id: id, p_action: action, p_target: target });
  if (result.error) return await redirect(back(`error=${failure(result.error.message)}&edit=${id}`));
  return await done({ result: action, edit: String(result.data ?? id) });
}

type BatchMeta = { provider: string; dataset_title: string; source_url: string | null; licence: string | null; coverage: string | null; limitations: string | null; verification_status: string; kind: string; category: string | null };
function batchFrom(form: FormData): BatchMeta | null {
  const provider = val(form, "provider", 200), title = val(form, "dataset_title", 300);
  if (provider.length < 2 || title.length < 2) return null;
  const url = val(form, "source_url", 500);
  return {
    provider, dataset_title: title,
    source_url: /^https:\/\/\S+$/.test(url) ? url : null,
    licence: val(form, "licence", 300) || null,
    coverage: val(form, "coverage", 300) || "Epe Division, Lagos State",
    limitations: val(form, "limitations", 1200) || null,
    verification_status: oneOf(val(form, "verification_status", 40), PLACE_STATUSES) ?? "MAPPED_SECONDARY",
    kind: oneOf(val(form, "kind", 20), PLACE_KINDS) ?? "facility",
    category: oneOf(val(form, "category", 20), PLACE_CATEGORIES),
  };
}

/** Rows from different datasets can share plain ids ("1", "2"…): each external id is scoped to its dataset. */
function scoped(rows: ImportRow[], scope: string): ImportRow[] {
  const prefix = scope.toLowerCase().replace(/[^a-z0-9./:-]+/g, "-").slice(0, 120);
  return rows.map((row) => row.external_id ? { ...row, external_id: `${prefix}#${row.external_id}`.slice(0, 300) } : row);
}

async function runImport(db: Staff, sourceKind: string, crs: string, meta: BatchMeta, rows: ImportRow[], publish: boolean, problems: number) {
  if (!rows.length) return await redirect(back(`error=import_empty&problems=${problems}`));
  const result = await db.rpc("gazetteer_import", { p_batch: { ...meta, source_kind: sourceKind, crs }, p_rows: rows.slice(0, MAX_IMPORT_ROWS), p_publish: publish });
  if (result.error) return await redirect(back(`error=${failure(result.error.message)}`));
  const counts = result.data as { added: number; updated: number; skipped: number; outside: number; published: boolean };
  return await done({ result: "imported", added: counts.added, updated: counts.updated, skipped: counts.skipped + problems, outside: counts.outside, published: counts.published ? 1 : 0, cut: rows.length > MAX_IMPORT_ROWS ? rows.length - MAX_IMPORT_ROWS : 0 });
}

/** CSV or GeoJSON upload (map.places.import), with the dataset's source details. */
export async function importPlacesFile(form: FormData): Promise<void> {
  const db = await createStaffClient();
  if (!await allowed(db, "map.places.import")) return await redirect(back("error=denied"));
  const meta = batchFrom(form);
  if (!meta) return await redirect(back("error=source_required"));
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) return await redirect(back("error=no_file"));
  if (file.size > MAX_IMPORT_BYTES) return await redirect(back("error=file_too_large"));
  const parsed = parsePlacesFile(await file.text(), file.name);
  if (!parsed.rows.length && parsed.problems[0] && !parsed.problems[0].startsWith("Line") && !parsed.problems[0].startsWith("Feature")) {
    return await redirect(back(`error=unreadable&reason=${encodeURIComponent(parsed.problems[0].slice(0, 200))}`));
  }
  return await runImport(db, parsed.kind, parsed.crs, meta, scoped(parsed.rows, `${meta.provider}/${meta.dataset_title}`), form.get("publish") === "on", parsed.problems.length);
}

/**
 * ArcGIS FeatureServer / MapServer layer (Digital Mapping Group 6, GRID3):
 * only the knowledge bank's two hosts, only the Epe Division box, reprojected
 * to WGS84 by the server, up to three pages.
 */
export async function importArcgisLayer(form: FormData): Promise<void> {
  const db = await createStaffClient();
  if (!await allowed(db, "map.places.import")) return await redirect(back("error=denied"));
  const meta = batchFrom(form);
  if (!meta) return await redirect(back("error=source_required"));
  const layer = val(form, "layer_url", 600);
  if (!arcgisQueryUrl(layer)) return await redirect(back("error=arcgis_url"));
  const rows: ImportRow[] = [];
  let problems = 0;
  for (let page = 0; page < 3 && rows.length < MAX_IMPORT_ROWS; page += 1) {
    const url = arcgisQueryUrl(layer, page * 1000)!;
    const response = await fetchPublicText(url, { timeoutMs: 15_000, maxBytes: 3_000_000, accept: "application/geo+json,application/json", allowHosts: (host) => (ARCGIS_HOSTS as readonly string[]).includes(host) });
    if (!response || response.status >= 400) return await redirect(back(page ? "error=arcgis_partial" : "error=arcgis_unreachable"));
    let doc: { error?: unknown; features?: unknown[]; properties?: { exceededTransferLimit?: boolean }; exceededTransferLimit?: boolean };
    try { doc = JSON.parse(response.text); } catch { return await redirect(back("error=arcgis_unreadable")); }
    if (doc.error) return await redirect(back("error=arcgis_unreadable"));
    const parsed = parseGeoJson(doc);
    rows.push(...parsed.rows);
    problems += parsed.problems.length;
    const more = doc.exceededTransferLimit || doc.properties?.exceededTransferLimit;
    if (!more || (doc.features?.length ?? 0) < 1000) break;
  }
  const scope = new URL(arcgisQueryUrl(layer)!).pathname.replace(/\/query$/, "");
  return await runImport(db, "arcgis", "EPSG:4326", { ...meta, source_url: meta.source_url ?? layer }, scoped(rows, scope), form.get("publish") === "on", problems);
}

/**
 * "Find missing locations": up to 8 places with no point are looked up on
 * OpenStreetMap inside Epe Division (one request a second, the service's
 * rule). A convincing match is saved as an unconfirmed point for checking.
 */
export async function locateMissingPlaces(): Promise<void> {
  const db = await createStaffClient();
  if (!await allowed(db, "map.places.manage")) return await redirect(back("error=denied"));
  const missing = await db.from("gazetteer_places").select("id,name,aliases,kind,traditional_district,location_note")
    .is("latitude", null).is("merged_into", null).neq("verification_status", "RETIRED").in("kind", ["settlement", "landmark", "admin_area"])
    .is("location_note", null).order("published", { ascending: false }).order("name").limit(8);
  if (missing.error) return await redirect(back("error=failed"));
  let found = 0, tried = 0;
  for (const place of (missing.data ?? []) as { id: string; name: string; aliases: string[]; kind: string; traditional_district: string | null }[]) {
    if (tried) await new Promise((resolve) => setTimeout(resolve, 1100));
    tried += 1;
    const url = new URL("https://nominatim.openstreetmap.org/search");
    url.searchParams.set("q", `${place.name}, ${place.traditional_district ? `${place.traditional_district.replace(/ District$/, "")}, ` : ""}Epe, Lagos, Nigeria`);
    url.searchParams.set("format", "jsonv2");
    url.searchParams.set("limit", "5");
    url.searchParams.set("countrycodes", "ng");
    url.searchParams.set("viewbox", `${EPE_BOX.west},${EPE_BOX.north},${EPE_BOX.east},${EPE_BOX.south}`);
    url.searchParams.set("bounded", "1");
    const response = await fetchPublicText(url.toString(), { timeoutMs: 5000, maxBytes: 200_000, accept: "application/json", allowHosts: (host) => host === "nominatim.openstreetmap.org" });
    let candidates: OsmCandidate[] = [];
    try { candidates = response && response.status < 400 ? JSON.parse(response.text) as OsmCandidate[] : []; } catch { candidates = []; }
    const hit = [place.name, ...(place.aliases ?? [])].map((name) => pickMapResult(name, candidates, place.kind === "landmark")).find(Boolean);
    if (hit) {
      const saved = await db.rpc("gazetteer_place_locate", { p_id: place.id, p_latitude: hit.latitude, p_longitude: hit.longitude, p_note: `OpenStreetMap: ${hit.label}`.slice(0, 300) });
      if (!saved.error && saved.data === true) found += 1;
    } else {
      // Remember the miss so the next run tries other places; staff can still type a point.
      await db.rpc("gazetteer_place_locate_miss", { p_id: place.id }).then(() => undefined, () => undefined);
    }
  }
  return await done({ result: "located", found, tried });
}
