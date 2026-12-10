/**
 * Map places import and export (owner brief T145, items 2 and 3). Pure
 * parsing, no network: CSV, GeoJSON and ArcGIS (FeatureServer / GRID3) query
 * results become rows for the gazetteer_import RPC, in WGS84 only. The
 * database still checks every row (Epe Division bounds, kinds, categories).
 */

export const PLACE_KINDS = ["settlement", "facility", "landmark", "road", "admin_area"] as const;
export const PLACE_CATEGORIES = ["health", "police", "fire", "school", "market", "government", "worship", "transport", "bank", "tourism", "other"] as const;
export const PLACE_DISTRICTS = ["Epe District", "Eredo District", "Ejinrin District", "Agbowa District"] as const;
export const PLACE_STATUSES = ["VERIFIED_OFFICIAL", "VERIFIED_MULTIPLE", "MAPPED_SECONDARY", "COMMUNITY_SUBMITTED", "UNVERIFIED"] as const;
export type PlaceKind = (typeof PLACE_KINDS)[number];
export type PlaceCategory = (typeof PLACE_CATEGORIES)[number];

export const KIND_LABELS: Record<PlaceKind, string> = { settlement: "Settlement", facility: "Facility", landmark: "Landmark", road: "Road", admin_area: "Area / ward" };
export const CATEGORY_LABELS: Record<PlaceCategory, string> = {
  health: "Health", police: "Police", fire: "Fire service", school: "School", market: "Market", government: "Government",
  worship: "Worship", transport: "Transport", bank: "Bank", tourism: "Tourism", other: "Other",
};
export const STATUS_LABELS: Record<string, string> = {
  VERIFIED_OFFICIAL: "Verified (official source)", VERIFIED_MULTIPLE: "Verified (several sources)", MAPPED_SECONDARY: "Mapped (secondary source)",
  COMMUNITY_SUBMITTED: "Community submitted", UNVERIFIED: "Unverified", RETIRED: "Retired",
};

/** Epe Division (Epe and Ibeju-Lekki LGAs), the same box the database enforces. */
export const EPE_BOX = { south: 6.4, north: 6.76, west: 3.6, east: 4.37 } as const;
export const MAX_IMPORT_ROWS = 3000;
export const MAX_IMPORT_BYTES = 3_500_000;

export type ImportRow = {
  name: string;
  latitude?: number;
  longitude?: number;
  aliases?: string[];
  kind?: PlaceKind;
  category?: PlaceCategory | null;
  traditional_district?: string;
  lga?: string;
  address?: string;
  phone?: string;
  website?: string;
  description?: string;
  external_id?: string;
};

export type ParseResult = { rows: ImportRow[]; problems: string[]; crs: "EPSG:4326" | "CRS84" };

const FIELD_NAMES: Record<keyof Omit<ImportRow, "latitude" | "longitude">, string[]> = {
  name: ["name", "place", "place_name", "facility_name", "primary_name", "facility", "title", "settlement", "settlement_name", "community", "label", "nam"],
  aliases: ["aliases", "alias", "alt_name", "alternate_name", "alternative_names", "other_names", "alt_names", "local_name"],
  kind: ["kind", "feature_kind"],
  category: ["category", "facility_category", "amenity", "facility_type", "type", "ftype", "sector"],
  traditional_district: ["traditional_district", "district"],
  lga: ["lga", "lga_name", "lganame", "local_government"],
  address: ["address", "street", "addr", "location", "addr_street"],
  phone: ["phone", "telephone", "phone_number", "contact_phone", "contact"],
  website: ["website", "url", "web"],
  description: ["description", "desc", "details", "remarks", "comment"],
  external_id: ["external_id", "globalid", "global_id", "uuid", "objectid", "object_id", "fid", "id", "osm_id"],
};
const LAT_NAMES = ["latitude", "lat", "y", "y_coord", "ycoord", "point_y", "gps_latitude", "_latitude"];
const LNG_NAMES = ["longitude", "lon", "lng", "long", "x", "x_coord", "xcoord", "point_x", "gps_longitude", "_longitude"];

const clean = (value: unknown, max: number): string => {
  if (value === null || value === undefined) return "";
  const text = typeof value === "string" ? value : typeof value === "number" || typeof value === "boolean" ? String(value) : "";
  return text.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
};
const keyOf = (key: string) => key.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");

function lookup(record: Record<string, unknown>, names: readonly string[]): unknown {
  const keys = new Map(Object.keys(record).map((key) => [keyOf(key), key] as const));
  for (const name of names) {
    const key = keys.get(name);
    if (key !== undefined && record[key] !== null && record[key] !== undefined && clean(record[key], 2000) !== "") return record[key];
  }
  return undefined;
}

function number(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && /^\s*-?\d+(\.\d+)?\s*$/.test(value)) return Number(value);
  return undefined;
}

/** A facility type in a dataset ("Primary Health Centre", "police_station", "amenity=school") as one of the gazetteer categories. */
export function categoryFrom(value: unknown): PlaceCategory | undefined {
  const text = clean(value, 120).toLowerCase().replace(/[_=-]+/g, " ");
  if (!text) return undefined;
  if ((PLACE_CATEGORIES as readonly string[]).includes(text)) return text as PlaceCategory;
  const rules: [RegExp, PlaceCategory][] = [
    [/\b(hospital|clinic|health|phc|maternity|pharmacy|chemist|dispensary|medical|dentist|doctors?)\b/, "health"],
    [/\b(police|divisional|security post)\b/, "police"],
    [/\bfire\b/, "fire"],
    [/\b(school|college|university|polytechnic|academy|kindergarten|nursery|education)\b/, "school"],
    [/\b(market|marketplace)\b/, "market"],
    [/\b(local government|secretariat|lcda|townhall|town hall|court|government|council|palace|post office)\b/, "government"],
    [/\b(church|mosque|worship|cathedral|chapel|shrine)\b/, "worship"],
    [/\b(park|garage|bus station|bus stop|jetty|ferry|terminal|motor park|transport)\b/, "transport"],
    [/\b(bank|atm|microfinance)\b/, "bank"],
    [/\b(tourism|tourist|resort|beach|museum|attraction|hotel)\b/, "tourism"],
  ];
  return rules.find(([pattern]) => pattern.test(text))?.[1];
}

function districtFrom(value: unknown): string | undefined {
  const text = clean(value, 60).toLowerCase();
  return PLACE_DISTRICTS.find((district) => text === district.toLowerCase() || text === district.toLowerCase().replace(" district", ""));
}

function aliasesFrom(value: unknown, name: string): string[] | undefined {
  const list = Array.isArray(value) ? value.map((item) => clean(item, 80)) : clean(value, 1500).split(/[;|]/).map((item) => clean(item, 80));
  const unique = [...new Set(list.filter((item) => item.length >= 2 && item.toLowerCase() !== name.toLowerCase()))].slice(0, 30);
  return unique.length ? unique : undefined;
}

/** One record (CSV line, GeoJSON properties, ArcGIS attributes) as an import row, or a reason it can't be used. */
export function rowFrom(record: Record<string, unknown>, point?: { latitude: number; longitude: number }): ImportRow | string {
  const name = clean(lookup(record, FIELD_NAMES.name), 160);
  if (name.length < 2) return "no name";
  let latitude = point?.latitude ?? number(lookup(record, LAT_NAMES));
  let longitude = point?.longitude ?? number(lookup(record, LNG_NAMES));
  if ((latitude === undefined) !== (longitude === undefined)) { latitude = undefined; longitude = undefined; }
  if (latitude !== undefined && longitude !== undefined) {
    if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return "coordinates are not latitude/longitude (WGS84)";
    // Swapped columns are common in spreadsheets: Epe is ~6.6 N, ~3.9 E.
    if (latitude >= EPE_BOX.west && latitude <= EPE_BOX.east && longitude >= EPE_BOX.south && longitude <= EPE_BOX.north) [latitude, longitude] = [longitude, latitude];
  }
  const kindText = clean(lookup(record, FIELD_NAMES.kind), 20).toLowerCase();
  const row: ImportRow = { name };
  if (latitude !== undefined && longitude !== undefined) { row.latitude = Math.round(latitude * 1e6) / 1e6; row.longitude = Math.round(longitude * 1e6) / 1e6; }
  const aliases = aliasesFrom(lookup(record, FIELD_NAMES.aliases), name);
  if (aliases) row.aliases = aliases;
  if ((PLACE_KINDS as readonly string[]).includes(kindText)) row.kind = kindText as PlaceKind;
  const category = FIELD_NAMES.category.map((field) => categoryFrom(lookup(record, [field]))).find(Boolean);
  if (category) row.category = category;
  const district = districtFrom(lookup(record, FIELD_NAMES.traditional_district));
  if (district) row.traditional_district = district;
  const lga = clean(lookup(record, FIELD_NAMES.lga), 80);
  if (lga) row.lga = /^epe$/i.test(lga) ? "Epe" : /^ibeju[\s-]*lekki$/i.test(lga) ? "Ibeju-Lekki" : lga;
  for (const field of ["address", "phone", "website", "description", "external_id"] as const) {
    const value = clean(lookup(record, FIELD_NAMES[field]), field === "description" ? 2000 : field === "website" ? 500 : field === "phone" ? 25 : 300);
    if (value) row[field] = value;
  }
  return row;
}

/** RFC 4180 CSV (quoted fields, doubled quotes, CRLF), comma, semicolon or tab separated. */
export function splitCsv(text: string): string[][] {
  const source = text.replace(/^\uFEFF/, "");
  const firstLine = source.slice(0, source.search(/\r?\n|$/));
  const separator = [",", ";", "\t"].map((sep) => [sep, firstLine.split(sep).length] as const).sort((a, b) => b[1] - a[1])[0][0];
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < source.length; i += 1) {
    const char = source[i];
    if (quoted) {
      if (char === "\"" && source[i + 1] === "\"") { cell += "\""; i += 1; }
      else if (char === "\"") quoted = false;
      else cell += char;
    } else if (char === "\"" && cell === "") quoted = true;
    else if (char === separator) { row.push(cell); cell = ""; }
    else if (char === "\n" || char === "\r") {
      if (char === "\r" && source[i + 1] === "\n") i += 1;
      row.push(cell); cell = "";
      if (row.some((value) => value.trim() !== "")) rows.push(row);
      row = [];
    } else cell += char;
  }
  row.push(cell);
  if (row.some((value) => value.trim() !== "")) rows.push(row);
  return rows;
}

export function parseCsv(text: string): ParseResult {
  const [header, ...lines] = splitCsv(text);
  const problems: string[] = [];
  if (!header?.length) return { rows: [], problems: ["The file is empty."], crs: "EPSG:4326" };
  const rows: ImportRow[] = [];
  lines.forEach((line, index) => {
    const record = Object.fromEntries(header.map((key, column) => [key.trim(), line[column] ?? ""]));
    const row = rowFrom(record);
    if (typeof row === "string") problems.push(`Line ${index + 2}: ${row}`);
    else rows.push(row);
  });
  return { rows, problems, crs: "EPSG:4326" };
}

type Geometry = { type?: string; coordinates?: unknown };

/** A representative point: the point itself, the first of a multi-point, or the average vertex of a line or polygon. */
export function pointOf(geometry: Geometry | null | undefined): { latitude: number; longitude: number } | undefined {
  if (!geometry || !Array.isArray(geometry.coordinates)) return undefined;
  const flat: [number, number][] = [];
  const walk = (value: unknown) => {
    if (!Array.isArray(value)) return;
    if (value.length >= 2 && typeof value[0] === "number" && typeof value[1] === "number") flat.push([value[0], value[1]]);
    else value.forEach(walk);
  };
  if (geometry.type === "Polygon") walk((geometry.coordinates as unknown[])[0]);
  else if (geometry.type === "MultiPolygon") walk(((geometry.coordinates as unknown[][])[0] ?? [])[0]);
  else walk(geometry.coordinates);
  if (!flat.length) return undefined;
  const points = geometry.type === "MultiPoint" ? flat.slice(0, 1) : flat;
  const longitude = points.reduce((sum, [x]) => sum + x, 0) / points.length;
  const latitude = points.reduce((sum, [, y]) => sum + y, 0) / points.length;
  return Number.isFinite(latitude) && Number.isFinite(longitude) ? { latitude, longitude } : undefined;
}

/** GeoJSON FeatureCollection (or a bare array of features / records) in WGS84; other projections are refused, never guessed. */
export function parseGeoJson(value: unknown): ParseResult {
  const problems: string[] = [];
  const doc = value as { type?: string; crs?: { properties?: { name?: string } }; features?: unknown[] } | unknown[];
  const crsName = !Array.isArray(doc) ? clean(doc?.crs?.properties?.name, 120) : "";
  if (crsName && !/(CRS84|EPSG:+4326|WGS ?84)$/i.test(crsName)) {
    return { rows: [], problems: [`The file uses ${crsName}. Export it as WGS84 (EPSG:4326) latitude/longitude and try again.`], crs: "EPSG:4326" };
  }
  const features = Array.isArray(doc) ? doc : Array.isArray(doc?.features) ? doc.features : null;
  if (!features) return { rows: [], problems: ["This is not a GeoJSON FeatureCollection."], crs: "EPSG:4326" };
  const rows: ImportRow[] = [];
  features.forEach((item, index) => {
    const feature = item as { type?: string; properties?: Record<string, unknown> | null; attributes?: Record<string, unknown>; geometry?: Geometry & { x?: number; y?: number } | null };
    const properties = feature?.properties ?? feature?.attributes ?? (feature?.type ? {} : (item as Record<string, unknown>));
    const esri = feature?.geometry && typeof feature.geometry.x === "number" && typeof feature.geometry.y === "number" ? { latitude: feature.geometry.y, longitude: feature.geometry.x } : undefined;
    const row = rowFrom(properties ?? {}, esri ?? pointOf(feature?.geometry));
    if (typeof row === "string") problems.push(`Feature ${index + 1}: ${row}`);
    else rows.push(row);
  });
  return { rows, problems, crs: /CRS84/i.test(crsName) ? "CRS84" : "EPSG:4326" };
}

/** CSV text, or a JSON / GeoJSON document, by content. */
export function parsePlacesFile(text: string, fileName = ""): ParseResult & { kind: "csv" | "geojson" } {
  const trimmed = text.replace(/^\uFEFF/, "").trimStart();
  if (/\.(geo)?json$/i.test(fileName) || trimmed.startsWith("{") || trimmed.startsWith("[")) {
    try {
      return { ...parseGeoJson(JSON.parse(trimmed)), kind: "geojson" };
    } catch {
      return { rows: [], problems: ["The JSON could not be read."], crs: "EPSG:4326", kind: "geojson" };
    }
  }
  return { ...parseCsv(text), kind: "csv" };
}

/** The knowledge bank's GIS hosts (Digital Mapping Group 6 on services8, GRID3 on services3). Nothing else is fetched. */
export const ARCGIS_HOSTS = ["services8.arcgis.com", "services3.arcgis.com"] as const;

/**
 * An ArcGIS FeatureServer / MapServer layer query for the Epe Division box, as
 * GeoJSON in WGS84 (the server reprojects). Null for any other host or shape.
 */
export function arcgisQueryUrl(input: string, offset = 0): string | null {
  let url: URL;
  try { url = new URL(input.trim()); } catch { return null; }
  if (url.protocol !== "https:" || !(ARCGIS_HOSTS as readonly string[]).includes(url.hostname) || url.username || url.password || url.port) return null;
  const match = url.pathname.match(/^(\/[A-Za-z0-9_-]+\/ArcGIS\/rest\/services\/[A-Za-z0-9_./-]+\/(?:FeatureServer|MapServer))\/(\d{1,3})(?:\/query)?\/?$/i);
  if (!match) return null;
  const query = new URL(`https://${url.hostname}${match[1]}/${match[2]}/query`);
  const params: Record<string, string> = {
    where: "1=1", outFields: "*", returnGeometry: "true", outSR: "4326", f: "geojson",
    geometry: `${EPE_BOX.west},${EPE_BOX.south},${EPE_BOX.east},${EPE_BOX.north}`, geometryType: "esriGeometryEnvelope", inSR: "4326",
    spatialRel: "esriSpatialRelIntersects", resultRecordCount: "1000", resultOffset: String(Math.max(0, Math.floor(offset))),
  };
  for (const [key, value] of Object.entries(params)) query.searchParams.set(key, value);
  return query.toString();
}

export type ExportPlace = {
  slug: string; name: string; aliases: string[]; kind: string; category: string | null; traditional_district: string | null; lga: string;
  latitude: number | string | null; longitude: number | string | null; location_source: string | null; location_confirmed: boolean;
  verification_status: string; published: boolean; address: string | null; phone: string | null; source_ids: string[]; external_id: string | null;
};

const EXPORT_COLUMNS = ["slug", "name", "aliases", "kind", "category", "traditional_district", "lga", "latitude", "longitude", "location_source", "location_confirmed", "verification_status", "published", "address", "phone", "source_ids", "external_id"] as const;

/** Spreadsheet-safe cell: quoted, and a leading = + - @ can't run as a formula. */
export function csvCell(value: unknown): string {
  let text = value === null || value === undefined ? "" : Array.isArray(value) ? value.join("; ") : String(value);
  if (/^[=+\-@\t\r]/.test(text) && !/^-?\d+(\.\d+)?$/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, "\"\"")}"`;
}

export function placesCsv(places: readonly ExportPlace[]): string {
  return [EXPORT_COLUMNS.join(","), ...places.map((place) => EXPORT_COLUMNS.map((column) => csvCell(place[column])).join(","))].join("\r\n") + "\r\n";
}

export function placesGeoJson(places: readonly ExportPlace[]): string {
  return JSON.stringify({
    type: "FeatureCollection",
    features: places.map((place) => {
      const { latitude, longitude, ...properties } = place;
      const hasPoint = latitude !== null && longitude !== null;
      return { type: "Feature", geometry: hasPoint ? { type: "Point", coordinates: [Number(longitude), Number(latitude)] } : null, properties };
    }),
  });
}
