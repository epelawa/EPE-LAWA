import Link from "next/link";
import { EmptyPanel, Notice, PageFrame, PageIntro, Panel, SectionHeading, StatusBadge, SubmitButton } from "@epelawa/ui";
import { createStaffClient } from "../../../lib/supabase";
import { adminHref } from "../../../lib/admin-path";
import { CATEGORY_LABELS, KIND_LABELS, PLACE_CATEGORIES, PLACE_DISTRICTS, PLACE_KINDS, PLACE_STATUSES, STATUS_LABELS, type PlaceCategory, type PlaceKind } from "../../../lib/gazetteer-import";
import { closeSpelling, squashName } from "../../../../main/lib/place-spelling";
import { importArcgisLayer, importPlacesFile, locateMissingPlaces, reviewPlace, savePlace } from "./actions";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";

const PAGE_SIZE = 50;
const LIST_COLUMNS = "id,slug,name,aliases,kind,category,traditional_district,lga,latitude,longitude,location_source,location_confirmed,location_note,verification_status,published,merged_into,updated_at";
const FULL_COLUMNS = `${LIST_COLUMNS},lcda,ward,address,description,phone,website,source_ids,source_note,source_url,notes,external_id,batch_id,located_at,last_verified_at`;

type Place = {
  id: string; slug: string; name: string; aliases: string[]; kind: PlaceKind; category: PlaceCategory | null; traditional_district: string | null; lga: string;
  latitude: number | string | null; longitude: number | string | null; location_source: string | null; location_confirmed: boolean; location_note: string | null;
  verification_status: string; published: boolean; merged_into: string | null; updated_at: string;
  lcda?: string | null; ward?: string | null; address?: string | null; description?: string | null; phone?: string | null; website?: string | null;
  source_ids?: string[]; source_note?: string | null; source_url?: string | null; notes?: string | null; external_id?: string | null; batch_id?: string | null;
  located_at?: string | null; last_verified_at?: string | null;
};
type Batch = { id: string; source_kind: string; provider: string; dataset_title: string; source_url: string | null; licence: string | null; retrieved_on: string; verification_status: string; row_count: number; added: number; updated: number; skipped: number; created_at: string };
type Stats = { total: number; published: number; located: number; confirmed: number; found_by_search: number; by_kind: Record<string, number>; by_category: Record<string, number>; by_district: Record<string, number>; by_status: Record<string, number>; spatial: boolean };
type Search = { error?: string; q?: string; kind?: string; category?: string; district?: string; show?: string; page?: string; edit?: string; new?: string; result?: string; added?: string; updated?: string; skipped?: string; outside?: string; published?: string; cut?: string; found?: string; tried?: string; problems?: string; reason?: string };

const SHOW = { all: "All places", published: "Published", unpublished: "Not published (review)", missing: "No location yet", found: "Found by map search · check", imported: "Imported point · check", confirmed: "Location confirmed", retired: "Retired" } as const;
type Show = keyof typeof SHOW;

const MESSAGES: Record<string, [tone: "success" | "warning" | "danger", text: string]> = {
  saved: ["success", "Place saved."],
  publish: ["success", "Published: the Map AI can use this place now (within five minutes)."],
  unpublish: ["success", "Hidden from the Map AI."],
  confirm_location: ["success", "Location confirmed. The Map AI will call it a staff-confirmed point."],
  clear_location: ["success", "Location cleared."],
  retire: ["success", "Place retired and hidden."],
  merge: ["success", "Duplicate merged: its names became aliases of the kept place."],
  denied: ["danger", "This staff account does not have the map places permission."],
  invalid: ["danger", "That request was not valid. Reload and try again."],
  place_name_required: ["danger", "Enter the place name."],
  place_coordinates_pair: ["danger", "Enter both latitude and longitude, or neither."],
  location_outside_epe_division: ["danger", "That point is outside Epe Division (latitude 6.4–6.76, longitude 3.6–4.37)."],
  place_not_found: ["warning", "That place no longer exists. Reload the list."],
  place_merged: ["warning", "That place was merged into another one; edit the kept place instead."],
  place_retired: ["warning", "A retired place can't be published. Change its verification status first."],
  place_has_no_location: ["warning", "This place has no point to confirm. Enter latitude and longitude first."],
  invalid_merge_target: ["danger", "Merge target not found. Enter the slug of the place to keep (shown under each name)."],
  invalid_values: ["danger", "Some values were not accepted (check the phone, website and source URL formats)."],
  verified_import_needs_manage: ["danger", "Only staff who manage map places can import a dataset as verified."],
  import_row_count: ["danger", "A dataset import takes 1 to 3,000 places at a time."],
  source_required: ["danger", "Enter the data provider and dataset title: every import keeps its source."],
  no_file: ["danger", "Choose a CSV or GeoJSON file."],
  file_too_large: ["danger", "The file is larger than 3.5 MB. Split it and import the parts."],
  import_empty: ["warning", "No usable places were found in that data (each place needs a name)."],
  arcgis_url: ["danger", "Enter a layer URL on services8.arcgis.com or services3.arcgis.com ending in /FeatureServer/<number> or /MapServer/<number>."],
  arcgis_unreachable: ["danger", "The ArcGIS service could not be reached. Try again later."],
  arcgis_partial: ["warning", "The ArcGIS service stopped answering part-way. Nothing was imported; try again."],
  arcgis_unreadable: ["danger", "The ArcGIS service did not return map data for that layer."],
  failed: ["danger", "That didn't work. Try again; if it keeps failing, report it to the developer."],
};

const lagos = (value: string | null | undefined) => value ? new Date(value).toLocaleString("en-NG", { timeZone: "Africa/Lagos", dateStyle: "medium", timeStyle: "short" }) : "—";
const point = (place: Place) => place.latitude !== null && place.longitude !== null ? `${Number(place.latitude).toFixed(5)}, ${Number(place.longitude).toFixed(5)}` : null;

function locationBadge(place: Place) {
  if (place.latitude === null) return <StatusBadge tone="neutral">{/^Not found/.test(place.location_note ?? "") ? "No location · not found by search" : "No location yet"}</StatusBadge>;
  if (place.location_confirmed) return <StatusBadge tone="success">Location confirmed</StatusBadge>;
  if (place.location_source === "openstreetmap") return <StatusBadge tone="warning">Found by map search · check</StatusBadge>;
  if (place.location_source === "import") return <StatusBadge tone="warning">Imported point · check</StatusBadge>;
  return <StatusBadge tone="warning">Point not confirmed</StatusBadge>;
}

function hrefWith(params: Search, change: Record<string, string | undefined>) {
  const next = new URLSearchParams();
  for (const key of ["q", "kind", "category", "district", "show", "page", "edit"] as const) if (params[key]) next.set(key, params[key]!);
  for (const [key, value] of Object.entries(change)) { if (value) next.set(key, value); else next.delete(key); }
  const query = next.toString();
  return adminHref(`/map-places${query ? `?${query}` : ""}`);
}

function SourceFields({ defaultKind }: { defaultKind: PlaceKind }) {
  return <div className="ui-form-grid">
    <label className="ui-field"><span className="label">Data provider</span><input name="provider" required minLength={2} maxLength={200} className="input" placeholder="e.g. GRID3 Nigeria" /></label>
    <label className="ui-field"><span className="label">Dataset title</span><input name="dataset_title" required minLength={2} maxLength={300} className="input" placeholder="e.g. Health facilities, Lagos" /></label>
    <label className="ui-field"><span className="label">Source page (HTTPS, optional)</span><input name="source_url" type="url" pattern="https://.*" maxLength={500} className="input" /></label>
    <label className="ui-field"><span className="label">Licence (optional)</span><input name="licence" maxLength={300} className="input" placeholder="e.g. CC BY 4.0" /></label>
    <label className="ui-field"><span className="label">What the places are</span><select name="kind" defaultValue={defaultKind} className="input">{PLACE_KINDS.map((kind) => <option key={kind} value={kind}>{KIND_LABELS[kind]}</option>)}</select></label>
    <label className="ui-field"><span className="label">Category when the data has none</span><select name="category" defaultValue="" className="input"><option value="">Work it out from each row</option>{PLACE_CATEGORIES.map((category) => <option key={category} value={category}>{CATEGORY_LABELS[category]}</option>)}</select></label>
    <label className="ui-field"><span className="label">How reliable is it</span><select name="verification_status" defaultValue="MAPPED_SECONDARY" className="input">{PLACE_STATUSES.map((status) => <option key={status} value={status}>{STATUS_LABELS[status]}</option>)}</select></label>
    <label className="ui-field"><span className="label">Known limitations (optional)</span><input name="limitations" maxLength={1200} className="input" placeholder="e.g. 2019 data; some points approximate" /></label>
    <label className="ui-row"><input type="checkbox" name="publish" /> <span>Publish new places straight away (otherwise they wait for review)</span></label>
  </div>;
}

async function matchingIds(db: Awaited<ReturnType<typeof createStaffClient>>, query: string): Promise<string[]> {
  const { data } = await db.from("gazetteer_places").select("id,name,slug,aliases").is("merged_into", null).limit(6000);
  const wanted = squashName(query);
  if (!wanted) return [];
  const ids = ((data ?? []) as { id: string; name: string; slug: string; aliases: string[] }[])
    .filter((row) => [row.name, ...(row.aliases ?? [])].some((name) => squashName(name).includes(wanted) || closeSpelling(query, name)) || row.slug.replace(/-/g, "").includes(wanted))
    .map((row) => row.id);
  // The ids travel in the request URL: the best 150 matches are plenty for a search.
  return ids.length ? ids.slice(0, 150) : ["00000000-0000-4000-8000-000000000000"];
}

export default async function MapPlacesPage({ searchParams }: { searchParams: Promise<Search> }) {
  const params = await searchParams;
  const db = await createStaffClient();
  const [manageCap, importCap] = await Promise.all([
    db.rpc("has_capability", { p_capability: "map.places.manage" }),
    db.rpc("has_capability", { p_capability: "map.places.import" }),
  ]);
  const canManage = !manageCap.error && manageCap.data === true;
  const canImport = !importCap.error && importCap.data === true;
  if (manageCap.error && importCap.error) {
    return <PageFrame className="ui-stack"><PageIntro title="Map places" /><EmptyPanel title="Map places unavailable" description="Access could not be checked. Try again later." /></PageFrame>;
  }
  if (!canManage && !canImport) {
    return <PageFrame className="ui-stack"><PageIntro title="Map places" /><EmptyPanel title="Map places access required" description="This staff account needs the map.places.manage or map.places.import permission. Ask an owner to add it in Staff roles." /></PageFrame>;
  }

  const show: Show = (params.show && params.show in SHOW ? params.show : "all") as Show;
  const page = Math.max(1, Math.min(200, Number.parseInt(params.page ?? "1", 10) || 1));
  const q = (params.q ?? "").trim().slice(0, 80);
  const kind = (PLACE_KINDS as readonly string[]).includes(params.kind ?? "") ? params.kind! : "";
  const category = (PLACE_CATEGORIES as readonly string[]).includes(params.category ?? "") ? params.category! : "";
  const district = (PLACE_DISTRICTS as readonly string[]).includes(params.district ?? "") ? params.district! : "";
  const editId = /^[0-9a-f-]{36}$/i.test(params.edit ?? "") ? params.edit! : "";

  let list = db.from("gazetteer_places").select(LIST_COLUMNS, { count: "exact" }).is("merged_into", null);
  // Search forgives spelling the same way the Map AI does ("Agbowah", "Norforija", "odo mola").
  if (q) list = list.in("id", await matchingIds(db, q));
  if (kind) list = list.eq("kind", kind);
  if (category) list = list.eq("category", category);
  if (district) list = list.eq("traditional_district", district);
  if (show === "published") list = list.eq("published", true);
  if (show === "unpublished") list = list.eq("published", false).neq("verification_status", "RETIRED");
  if (show === "missing") list = list.is("latitude", null).neq("verification_status", "RETIRED");
  if (show === "found") list = list.eq("location_source", "openstreetmap").eq("location_confirmed", false);
  if (show === "imported") list = list.eq("location_source", "import").eq("location_confirmed", false);
  if (show === "confirmed") list = list.eq("location_confirmed", true);
  if (show === "retired") list = list.eq("verification_status", "RETIRED");
  if (show !== "retired" && show !== "all") list = list.neq("verification_status", "RETIRED");

  const [listed, stats, batches, editing] = await Promise.all([
    list.order("name").range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1),
    db.rpc("gazetteer_stats"),
    db.from("gazetteer_import_batches").select("id,source_kind,provider,dataset_title,source_url,licence,retrieved_on,verification_status,row_count,added,updated,skipped,created_at").order("created_at", { ascending: false }).limit(8),
    editId ? db.from("gazetteer_places").select(FULL_COLUMNS).eq("id", editId).maybeSingle() : Promise.resolve({ data: null, error: null }),
  ]);
  const rows = (listed.data ?? []) as unknown as Place[];
  const total = listed.count ?? rows.length;
  const summary = stats.error ? null : stats.data as Stats;
  const place = (editing.data ?? null) as unknown as Place | null;
  const code = params.error ?? params.result;
  const message = code ? MESSAGES[code] ?? (params.error ? MESSAGES.failed : undefined) : undefined;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return <PageFrame className="ui-stack">
    <PageIntro
      title="Map places"
      description="EPE LAWA's gazetteer of Epe Division: settlements, facilities and landmarks the Map AI uses. Published places reach the Map AI within five minutes; it looks up missing locations itself and saves them here, unconfirmed, for staff to check."
      actions={<div className="ui-actions">
        {canManage ? <Link className="btn-primary" href={hrefWith(params, { new: "1", edit: undefined })}>Add a place</Link> : null}
        <a className="btn-secondary" href={adminHref("/map-places/export?format=csv")}>Export CSV</a>
        <a className="btn-secondary" href={adminHref("/map-places/export?format=geojson")}>Export GeoJSON</a>
      </div>}
    />

    {!params.error && params.result === "imported" ? <Notice tone="success" role="status">
      Import finished: {params.added ?? 0} added, {params.updated ?? 0} existing places filled in, {params.skipped ?? 0} skipped, {params.outside ?? 0} outside Epe Division left out.
      {params.published === "1" ? " New places are published." : " New places wait in “Not published (review)”."}
      {Number(params.cut) > 0 ? ` ${params.cut} more rows were over the 3,000 limit; import them separately.` : ""}
    </Notice> : !params.error && params.result === "located" ? <Notice tone="success" role="status">
      Searched {params.tried ?? 0} places on OpenStreetMap; found {params.found ?? 0}. Found points are marked “Found by map search · check” until you confirm them.
    </Notice> : params.error === "unreadable" ? <Notice tone="danger" role="alert">{params.reason || "The file could not be read."}</Notice>
      : message ? <Notice tone={message[0]} role={message[0] === "success" ? "status" : "alert"}>{message[1]}{params.problems && Number(params.problems) > 0 ? ` ${params.problems} rows had no usable name.` : ""}</Notice> : null}

    {summary ? <Panel className="ui-stack-sm">
      <SectionHeading title="Coverage" description={summary.spatial ? "Spatial search (PostGIS) is on." : "Spatial search uses the distance formula (PostGIS not installed)."} />
      <div className="ui-table"><table><tbody>
        <tr><th scope="row">Places</th><td className="ui-number">{summary.total}</td><th scope="row">Published</th><td className="ui-number">{summary.published}</td></tr>
        <tr><th scope="row">With a location</th><td className="ui-number">{summary.located}</td><th scope="row">Location confirmed</th><td className="ui-number">{summary.confirmed}</td></tr>
        <tr><th scope="row">Found by map search, to check</th><td className="ui-number">{summary.found_by_search}</td><th scope="row">By district</th><td>{Object.entries(summary.by_district).map(([name, n]) => `${name === "none" ? "Not set" : name.replace(/ District$/, "")} ${n}`).join(" · ")}</td></tr>
        <tr><th scope="row">By type</th><td colSpan={3}>{Object.entries(summary.by_kind).map(([name, n]) => `${KIND_LABELS[name as PlaceKind] ?? name} ${n}`).join(" · ")}</td></tr>
        <tr><th scope="row">Facilities by category</th><td colSpan={3}>{Object.entries(summary.by_category).filter(([name]) => name !== "none").map(([name, n]) => `${CATEGORY_LABELS[name as PlaceCategory] ?? name} ${n}`).join(" · ") || "None yet: import a facility list below."}</td></tr>
      </tbody></table></div>
      {canManage ? <form action={locateMissingPlaces} className="ui-row">
        <SubmitButton pendingLabel="Searching the map…" variant="secondary" useLegacyClasses>Find missing locations (8 at a time)</SubmitButton>
        <span className="ui-meta">Looks up places with no point on OpenStreetMap inside Epe Division and saves convincing matches for you to check.</span>
      </form> : null}
    </Panel> : null}

    {canManage && (params.new === "1" || place) ? <Panel className="ui-stack" id="edit">
      <SectionHeading title={place ? `Edit ${place.name}` : "Add a place"} description={place ? `Slug ${place.slug}${place.external_id ? ` · dataset id ${place.external_id}` : ""}${place.source_ids?.length ? ` · knowledge bank sources ${place.source_ids.join(", ")}` : ""}` : "Typed coordinates count as a staff-confirmed point."} action={<Link className="ui-text-link" href={hrefWith(params, { edit: undefined, new: undefined })}>Close</Link>} />
      {place ? <div className="ui-row">{locationBadge(place)}{place.published ? <StatusBadge tone="success">Published</StatusBadge> : <StatusBadge tone="neutral">Not published</StatusBadge>}<StatusBadge tone={place.verification_status.startsWith("VERIFIED") ? "success" : place.verification_status === "RETIRED" ? "danger" : "neutral"}>{STATUS_LABELS[place.verification_status] ?? place.verification_status}</StatusBadge></div> : null}
      {place?.location_note ? <p className="ui-meta">Location note: {place.location_note}{place.located_at ? ` (${lagos(place.located_at)})` : ""}</p> : null}
      {place && point(place) ? <p><a className="ui-text-link" href={`https://www.openstreetmap.org/?mlat=${place.latitude}&mlon=${place.longitude}#map=17/${place.latitude}/${place.longitude}`} target="_blank" rel="noopener noreferrer">Check {point(place)} on OpenStreetMap</a></p> : null}
      <form action={savePlace} className="ui-stack-sm">
        {place ? <input type="hidden" name="id" value={place.id} /> : null}
        <div className="ui-form-grid">
          <label className="ui-field"><span className="label">Name</span><input name="name" required minLength={2} maxLength={160} defaultValue={place?.name ?? ""} className="input" /></label>
          <label className="ui-field"><span className="label">Other names and spellings (separate with ;)</span><input name="aliases" maxLength={2000} defaultValue={place?.aliases?.join("; ") ?? ""} className="input" /></label>
          <label className="ui-field"><span className="label">Type</span><select name="kind" defaultValue={place?.kind ?? "settlement"} className="input">{PLACE_KINDS.map((option) => <option key={option} value={option}>{KIND_LABELS[option]}</option>)}</select></label>
          <label className="ui-field"><span className="label">Facility category</span><select name="category" defaultValue={place?.category ?? ""} className="input"><option value="">None</option>{PLACE_CATEGORIES.map((option) => <option key={option} value={option}>{CATEGORY_LABELS[option]}</option>)}</select></label>
          <label className="ui-field"><span className="label">Traditional district</span><select name="traditional_district" defaultValue={place?.traditional_district ?? ""} className="input"><option value="">Not set / outside Epe LGA</option>{PLACE_DISTRICTS.map((option) => <option key={option} value={option}>{option}</option>)}</select></label>
          <label className="ui-field"><span className="label">LGA</span><input name="lga" maxLength={80} defaultValue={place?.lga ?? "Epe"} className="input" /></label>
          <label className="ui-field"><span className="label">LCDA (optional)</span><input name="lcda" maxLength={80} defaultValue={place?.lcda ?? ""} className="input" /></label>
          <label className="ui-field"><span className="label">Ward (optional)</span><input name="ward" maxLength={120} defaultValue={place?.ward ?? ""} className="input" /></label>
          <label className="ui-field"><span className="label">Latitude</span><input name="latitude" type="number" min="6.4" max="6.76" step="0.000001" defaultValue={place?.latitude ?? ""} className="input" /></label>
          <label className="ui-field"><span className="label">Longitude</span><input name="longitude" type="number" min="3.6" max="4.37" step="0.000001" defaultValue={place?.longitude ?? ""} className="input" /></label>
          <label className="ui-field"><span className="label">Address (optional)</span><input name="address" maxLength={300} defaultValue={place?.address ?? ""} className="input" /></label>
          <label className="ui-field"><span className="label">Phone (optional)</span><input name="phone" type="tel" maxLength={25} defaultValue={place?.phone ?? ""} className="input" /></label>
          <label className="ui-field"><span className="label">Website (HTTPS, optional)</span><input name="website" type="url" pattern="https://.*" maxLength={500} defaultValue={place?.website ?? ""} className="input" /></label>
          <label className="ui-field"><span className="label">Verification</span><select name="verification_status" defaultValue={place?.verification_status ?? "UNVERIFIED"} className="input">{[...PLACE_STATUSES, "RETIRED"].map((status) => <option key={status} value={status}>{STATUS_LABELS[status]}</option>)}</select></label>
          <label className="ui-field"><span className="label">Description (the Map AI may repeat it)</span><textarea name="description" maxLength={2000} defaultValue={place?.description ?? ""} className="input" /></label>
          <label className="ui-field"><span className="label">Source note</span><textarea name="source_note" maxLength={1200} defaultValue={place?.source_note ?? ""} className="input" /></label>
          <label className="ui-field"><span className="label">Source URL (HTTPS, optional)</span><input name="source_url" type="url" pattern="https://.*" maxLength={500} defaultValue={place?.source_url ?? ""} className="input" /></label>
          <label className="ui-field"><span className="label">Staff notes (private)</span><textarea name="notes" maxLength={2000} defaultValue={place?.notes ?? ""} className="input" /></label>
          <label className="ui-row"><input type="checkbox" name="published" defaultChecked={place?.published ?? false} /> <span>Published (the Map AI can use it)</span></label>
        </div>
        <p className="ui-meta">Only enter a point you have checked: a typed or changed point is saved as staff-confirmed. Clear both boxes to remove it.</p>
        <div className="ui-row"><SubmitButton pendingLabel="Saving…" useLegacyClasses>Save place</SubmitButton></div>
      </form>
      {place ? <div className="ui-stack-sm ui-divider">
        <SectionHeading title="Review" />
        <form action={reviewPlace} className="ui-row">
          <input type="hidden" name="id" value={place.id} />
          {place.published ? <button className="btn-secondary" name="action" value="unpublish">Hide from the Map AI</button> : <button className="btn-primary" name="action" value="publish">Publish</button>}
          {place.latitude !== null && !place.location_confirmed ? <button className="btn-secondary" name="action" value="confirm_location">Confirm this location</button> : null}
          {place.latitude !== null ? <button className="btn-secondary" name="action" value="clear_location">Clear location</button> : null}
          {place.verification_status !== "RETIRED" ? <button className="btn-secondary" name="action" value="retire">Retire</button> : null}
        </form>
        <form action={reviewPlace} className="ui-toolbar">
          <input type="hidden" name="id" value={place.id} />
          <input type="hidden" name="action" value="merge" />
          <label className="ui-field"><span className="label">Duplicate? Merge into the place with slug</span><input name="target" required maxLength={120} pattern="[a-z0-9][a-z0-9-]+" className="input" placeholder="e.g. epe-odo-noforija" /></label>
          <SubmitButton pendingLabel="Merging…" variant="secondary" useLegacyClasses>Merge into it</SubmitButton>
        </form>
        <p className="ui-meta">Merging retires this record; its name and spellings become aliases of the kept place, and its point fills the kept place's only if that has none. Last verified {lagos(place.last_verified_at)}.</p>
      </div> : null}
    </Panel> : null}

    <section className="ui-stack-sm" aria-labelledby="places-heading">
      <SectionHeading id="places-heading" title={`${SHOW[show]} (${total})`} />
      <form method="get" className="ui-toolbar">
        <label className="ui-field"><span className="label">Search (spelling or alias)</span><input name="q" defaultValue={q} maxLength={80} className="input" /></label>
        <label className="ui-field"><span className="label">Show</span><select name="show" defaultValue={show} className="input">{Object.entries(SHOW).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        <label className="ui-field"><span className="label">Type</span><select name="kind" defaultValue={kind} className="input"><option value="">Any</option>{PLACE_KINDS.map((option) => <option key={option} value={option}>{KIND_LABELS[option]}</option>)}</select></label>
        <label className="ui-field"><span className="label">Category</span><select name="category" defaultValue={category} className="input"><option value="">Any</option>{PLACE_CATEGORIES.map((option) => <option key={option} value={option}>{CATEGORY_LABELS[option]}</option>)}</select></label>
        <label className="ui-field"><span className="label">District</span><select name="district" defaultValue={district} className="input"><option value="">Any</option>{PLACE_DISTRICTS.map((option) => <option key={option} value={option}>{option.replace(/ District$/, "")}</option>)}</select></label>
        <button className="btn-secondary">Filter</button>
      </form>
      {listed.error ? <EmptyPanel title="Places unavailable" description="The list could not be loaded. Try again later." />
        : rows.length === 0 ? <EmptyPanel title="No places match" description="Change the filters, add a place, or import a dataset." />
        : <div className="ui-table"><table>
          <thead><tr><th>Place</th><th>Type</th><th>District</th><th>Location</th><th>Status</th><th><span className="sr-only">Edit</span></th></tr></thead>
          <tbody>{rows.map((row) => <tr key={row.id}>
            <td><strong>{row.name}</strong><div className="ui-meta">{row.slug}{row.aliases?.length ? ` · also ${row.aliases.slice(0, 3).join(", ")}${row.aliases.length > 3 ? "…" : ""}` : ""}</div></td>
            <td>{KIND_LABELS[row.kind] ?? row.kind}{row.category ? ` · ${CATEGORY_LABELS[row.category] ?? row.category}` : ""}</td>
            <td>{row.traditional_district?.replace(/ District$/, "") ?? row.lga}</td>
            <td>{locationBadge(row)}{point(row) ? <div className="ui-meta ui-number">{point(row)}</div> : null}</td>
            <td>{row.verification_status === "RETIRED" ? <StatusBadge tone="danger">Retired</StatusBadge> : row.published ? <StatusBadge tone="success">Published</StatusBadge> : <StatusBadge tone="neutral">Review</StatusBadge>}</td>
            <td>{canManage ? <Link className="ui-text-link" href={`${hrefWith(params, { edit: row.id, new: undefined })}#edit`}>Edit</Link> : null}</td>
          </tr>)}</tbody>
        </table></div>}
      {pages > 1 ? <nav className="ui-row" aria-label="Pages">
        {page > 1 ? <Link className="btn-secondary" href={hrefWith(params, { page: String(page - 1) })}>Previous</Link> : null}
        <span className="ui-meta">Page {page} of {pages}</span>
        {page < pages ? <Link className="btn-secondary" href={hrefWith(params, { page: String(page + 1) })}>Next</Link> : null}
      </nav> : null}
    </section>

    {canImport ? <Panel className="ui-stack">
      <SectionHeading title="Import map data" description="Add facility lists and GIS layers. Points must be WGS84 latitude/longitude inside Epe Division; places outside are left out. An import never changes what staff typed — it adds spellings and fills empty fields only." />
      <details>
        <summary><strong>Upload a CSV or GeoJSON file</strong></summary>
        <form action={importPlacesFile} className="ui-stack-sm">
          <label className="ui-field"><span className="label">File (CSV or GeoJSON, up to 3.5 MB / 3,000 places)</span><input type="file" name="file" required accept=".csv,.geojson,.json,text/csv,application/geo+json,application/json" /></label>
          <p className="ui-meta">CSV columns are recognised by name: name, latitude/lat, longitude/lon, aliases (separated by ;), category or type, district, lga, address, phone, website, id.</p>
          <SourceFields defaultKind="facility" />
          <SubmitButton pendingLabel="Importing…" useLegacyClasses>Import file</SubmitButton>
        </form>
      </details>
      <details>
        <summary><strong>Fetch an ArcGIS layer (Digital Mapping Group 6, GRID3)</strong></summary>
        <form action={importArcgisLayer} className="ui-stack-sm">
          <label className="ui-field"><span className="label">Layer URL</span><input name="layer_url" type="url" required maxLength={600} className="input" placeholder="https://services3.arcgis.com/…/FeatureServer/0" /></label>
          <p className="ui-meta">Allowed: services8.arcgis.com (Digital Mapping Group 6, Map of Epe) and services3.arcgis.com (GRID3). Only features inside Epe Division are fetched, up to 3,000, reprojected to WGS84 by the service.</p>
          <SourceFields defaultKind="facility" />
          <SubmitButton pendingLabel="Fetching…" useLegacyClasses>Fetch and import</SubmitButton>
        </form>
      </details>
      {(batches.data ?? []).length ? <div className="ui-table"><table>
        <thead><tr><th>Imported</th><th>Dataset</th><th>Reliability</th><th>Rows</th><th>Added</th><th>Filled in</th><th>Skipped</th></tr></thead>
        <tbody>{((batches.data ?? []) as Batch[]).map((batch) => <tr key={batch.id}>
          <td>{lagos(batch.created_at)}</td>
          <td>{batch.source_url ? <a className="ui-text-link" href={batch.source_url} target="_blank" rel="noopener noreferrer">{batch.dataset_title}</a> : batch.dataset_title}<div className="ui-meta">{batch.provider} · {batch.source_kind}{batch.licence ? ` · ${batch.licence}` : ""} · retrieved {batch.retrieved_on}</div></td>
          <td>{STATUS_LABELS[batch.verification_status] ?? batch.verification_status}</td>
          <td className="ui-number">{batch.row_count}</td><td className="ui-number">{batch.added}</td><td className="ui-number">{batch.updated}</td><td className="ui-number">{batch.skipped}</td>
        </tr>)}</tbody>
      </table></div> : null}
    </Panel> : null}
  </PageFrame>;
}
