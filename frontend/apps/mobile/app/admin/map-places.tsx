/**
 * Admin mode → Map places (T145). EPE LAWA's gazetteer of Epe Division — the
 * settlements, facilities and landmarks the Map AI uses. Review and publish,
 * check the points the Map AI found by itself, correct a place, look up
 * missing locations and fetch a GIS / GRID3 layer. Every change runs the
 * website's own action, so the checks and the audit trail are the website's.
 * (CSV / GeoJSON file uploads and exports are on the website.)
 */
import { useMemo, useState } from "react";
import { Linking, View } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "../../src/lib/supabase";
import { AppText } from "../../src/components/ui/text";
import { Button } from "../../src/components/ui/button";
import { confirmDialog } from "../../src/components/ui/dialog";
import { TextField } from "../../src/components/ui/text-field";
import { staffRows } from "../../src/features/admin/api";
import { can, useAdminMode } from "../../src/features/admin/mode";
import { Actions, AdminGate, AdminScreen, Card, Empty, Failed, Loading, Meta, Pill, Section, Segmented, adminStyles, type Tone } from "../../src/features/admin/ui";
import { Choice, Field, useWebAction, YesNo } from "../../src/features/admin/form";
import { soundsLike } from "../../src/features/map-ai/areas";

type Place = {
  id: string; slug: string; name: string; aliases: string[]; kind: string; category: string | null; traditional_district: string | null; lga: string;
  latitude: number | null; longitude: number | null; location_source: string | null; location_confirmed: boolean; location_note: string | null;
  verification_status: string; published: boolean; address: string | null; phone: string | null; description: string | null;
  website: string | null; source_note: string | null; source_url: string | null; notes: string | null; lcda: string | null; ward: string | null;
};
type View_ = "review" | "found" | "missing" | "published";
const KEY = ["admin", "map-places"] as const;
const COLUMNS = "id,slug,name,aliases,kind,category,traditional_district,lga,latitude,longitude,location_source,location_confirmed,location_note,verification_status,published,address,phone,description,website,source_note,source_url,notes,lcda,ward";

const KINDS = [{ value: "settlement", label: "Settlement" }, { value: "facility", label: "Facility" }, { value: "landmark", label: "Landmark" }, { value: "road", label: "Road" }, { value: "admin_area", label: "Area / ward" }] as const;
const CATEGORIES = [{ value: "", label: "None" }, { value: "health", label: "Health" }, { value: "police", label: "Police" }, { value: "fire", label: "Fire" }, { value: "school", label: "School" }, { value: "market", label: "Market" }, { value: "government", label: "Government" }, { value: "worship", label: "Worship" }, { value: "transport", label: "Transport" }, { value: "bank", label: "Bank" }, { value: "tourism", label: "Tourism" }, { value: "other", label: "Other" }] as const;
const DISTRICTS = [{ value: "", label: "Not set" }, { value: "Epe District", label: "Epe" }, { value: "Eredo District", label: "Eredo" }, { value: "Ejinrin District", label: "Ejinrin" }, { value: "Agbowa District", label: "Agbowa" }] as const;
const STATUSES = [{ value: "VERIFIED_OFFICIAL", label: "Verified (official)" }, { value: "VERIFIED_MULTIPLE", label: "Verified (several sources)" }, { value: "MAPPED_SECONDARY", label: "Mapped (secondary)" }, { value: "COMMUNITY_SUBMITTED", label: "Community" }, { value: "UNVERIFIED", label: "Unverified" }] as const;
const plain = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();

/** Same spelling tolerance as the Map AI: "Agbowah", "Norforija" and "odo mola" find their places. */
function matches(place: Place, query: string): boolean {
  const typed = plain(query);
  if (!typed) return true;
  return [place.name, ...(place.aliases ?? [])].some((name) => {
    const target = plain(name);
    return target.replace(/ /g, "").includes(typed.replace(/ /g, "")) || soundsLike(typed, target);
  }) || place.slug.includes(typed.replace(/ /g, "-"));
}

function location(place: Place): { label: string; tone: Tone } {
  if (place.latitude === null) return { label: /^Not found/.test(place.location_note ?? "") ? "No location · not found by search" : "No location yet", tone: "neutral" };
  if (place.location_confirmed) return { label: "Location confirmed", tone: "success" };
  if (place.location_source === "openstreetmap") return { label: "Found by map search · check", tone: "warning" };
  if (place.location_source === "import") return { label: "Imported point · check", tone: "warning" };
  return { label: "Point not confirmed", tone: "warning" };
}

export default function AdminMapPlaces() {
  return (
    <AdminGate>
      <MapPlaces />
    </AdminGate>
  );
}

function MapPlaces() {
  const capabilities = useAdminMode((s) => s.capabilities);
  const manage = can(capabilities, "map.places.manage");
  const importer = can(capabilities, "map.places.import");
  const [view, setView] = useState<View_>("review");
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const list = useQuery({
    queryKey: [...KEY, view],
    enabled: manage || importer,
    queryFn: () => {
      let request = supabase().from("gazetteer_places").select(COLUMNS).is("merged_into", null).neq("verification_status", "RETIRED");
      if (view === "review") request = request.eq("published", false);
      if (view === "found") request = request.in("location_source", ["openstreetmap", "import"]).eq("location_confirmed", false);
      if (view === "missing") request = request.is("latitude", null);
      if (view === "published") request = request.eq("published", true);
      return staffRows<Place>(request.order("name").limit(3000) as never);
    },
  });
  const { run, busy } = useWebAction([KEY]);
  const shown = useMemo(() => (list.data ?? []).filter((place) => matches(place, query)).slice(0, 80), [list.data, query]);
  if (!manage && !importer) return <AdminScreen title="Map places"><Empty icon="lock-closed-outline" title="Not part of your role" note="Map places need the map places permission. Ask an owner to add it in Staff roles." /></AdminScreen>;

  return (
    <AdminScreen title="Map places" subtitle="Epe places the Map AI uses" onRefresh={() => list.refetch()}>
      <Segmented swipe value={view} onChange={(next) => { setView(next); setOpen(null); }} options={[
        { value: "review", label: "To review" }, { value: "found", label: "Points to check" }, { value: "missing", label: "No location" }, { value: "published", label: "Published" },
      ]} />
      <TextField label="Search (any spelling)" value={query} onChangeText={setQuery} autoCapitalize="none" autoCorrect={false} placeholder="e.g. Agbowa, Noforija" maxLength={80} />
      {manage ? (
        <Actions>
          <Button label="Add a place" size="sm" icon="add-circle-outline" variant="secondary" onPress={() => { setAdding((value) => !value); setOpen(null); }} />
          <Button label="Find missing locations" size="sm" icon="search-outline" variant="ghost" loading={busy === "locate"} disabled={Boolean(busy)} onPress={() => void run("map-places.locate", {}, { tag: "locate" })} />
        </Actions>
      ) : null}
      {adding && manage ? <Card><PlaceForm onDone={() => setAdding(false)} /></Card> : null}
      {list.isLoading ? <Loading /> : list.error ? <Failed error={list.error} onRetry={() => void list.refetch()} /> : (
        <Section title={view === "review" ? "Not published yet" : view === "found" ? "Points found by search or imported" : view === "missing" ? "Places with no location" : "Published places"} count={shown.length} note={view === "found" ? "Check each point on the map, then confirm it or clear it." : undefined}>
          {!shown.length ? <Empty title={query ? "No place matches that spelling" : "Nothing here"} /> : null}
          {shown.map((place) => {
            const where = location(place);
            const point = place.latitude !== null && place.longitude !== null ? `${Number(place.latitude).toFixed(5)}, ${Number(place.longitude).toFixed(5)}` : null;
            const review = (action: string, success: string) => run("map-places.review", { id: place.id, action }, { tag: `${place.id}:${action}`, success });
            return (
              <Card key={place.id}>
                <View style={adminStyles.wrap}>
                  <Pill label={place.kind === "admin_area" ? "Area" : place.kind[0]!.toUpperCase() + place.kind.slice(1)} tone="info" />
                  {place.category ? <Pill label={place.category} /> : null}
                  <Pill label={where.label} tone={where.tone} />
                  <Pill label={place.published ? "Published" : "Review"} tone={place.published ? "success" : "neutral"} />
                </View>
                <AppText variant="subtitle">{place.name}</AppText>
                <Meta>{place.traditional_district ?? `${place.lga} LGA`}{place.aliases?.length ? ` · also ${place.aliases.slice(0, 3).join(", ")}` : ""}</Meta>
                {point ? <Meta>{point}{place.location_note ? ` · ${place.location_note}` : ""}</Meta> : null}
                {manage ? (
                  <Actions>
                    {place.published
                      ? <Button label="Hide" size="sm" variant="ghost" loading={busy === `${place.id}:unpublish`} disabled={Boolean(busy)} onPress={() => void review("unpublish", "Hidden from the Map AI")} />
                      : <Button label="Publish" size="sm" icon="checkmark-circle-outline" loading={busy === `${place.id}:publish`} disabled={Boolean(busy)} onPress={() => void review("publish", "Published")} />}
                    {point ? <Button label="Open map" size="sm" variant="ghost" icon="map-outline" onPress={() => void Linking.openURL(`https://www.openstreetmap.org/?mlat=${place.latitude}&mlon=${place.longitude}#map=17/${place.latitude}/${place.longitude}`)} /> : null}
                    {point && !place.location_confirmed ? <Button label="Confirm point" size="sm" variant="secondary" loading={busy === `${place.id}:confirm_location`} disabled={Boolean(busy)} onPress={() => void review("confirm_location", "Location confirmed")} /> : null}
                    {point ? <Button label="Clear point" size="sm" variant="ghost" loading={busy === `${place.id}:clear_location`} disabled={Boolean(busy)} onPress={() => void confirmDialog({ title: "Clear this location?", message: "The Map AI will look it up again or say the exact spot is not confirmed.", confirmLabel: "Clear", destructive: true }).then((ok) => { if (ok) void review("clear_location", "Location cleared"); })} /> : null}
                    <Button label={open === place.id ? "Close" : "Edit"} size="sm" variant="ghost" onPress={() => { setOpen(open === place.id ? null : place.id); setAdding(false); }} />
                  </Actions>
                ) : null}
                {open === place.id && manage ? <PlaceForm place={place} onDone={() => setOpen(null)} /> : null}
              </Card>
            );
          })}
        </Section>
      )}
      {importer ? <ArcgisImport canPublish={manage} /> : null}
    </AdminScreen>
  );
}

function PlaceForm({ place, onDone }: { place?: Place; onDone: () => void }) {
  const [name, setName] = useState(place?.name ?? "");
  const [aliases, setAliases] = useState(place?.aliases?.join("; ") ?? "");
  const [kind, setKind] = useState<string>(place?.kind ?? "settlement");
  const [category, setCategory] = useState<string>(place?.category ?? "");
  const [district, setDistrict] = useState<string>(place?.traditional_district ?? "");
  const [lga, setLga] = useState(place?.lga ?? "Epe");
  const [latitude, setLatitude] = useState(place?.latitude !== null && place?.latitude !== undefined ? String(place.latitude) : "");
  const [longitude, setLongitude] = useState(place?.longitude !== null && place?.longitude !== undefined ? String(place.longitude) : "");
  const [address, setAddress] = useState(place?.address ?? "");
  const [phone, setPhone] = useState(place?.phone ?? "");
  const [description, setDescription] = useState(place?.description ?? "");
  const [status, setStatus] = useState<string>(place?.verification_status ?? "UNVERIFIED");
  const [published, setPublished] = useState(place?.published ?? false);
  const [mergeInto, setMergeInto] = useState("");
  const { run, busy } = useWebAction([KEY]);
  const save = async () => {
    // A save resends every field the website form has, so nothing is wiped.
    const result = await run("map-places.save", {
      id: place?.id ?? "", name, aliases, kind, category, traditional_district: district, lga, latitude, longitude, address, phone, description,
      verification_status: status, published,
      website: place?.website ?? "", source_note: place?.source_note ?? "", source_url: place?.source_url ?? "", notes: place?.notes ?? "", lcda: place?.lcda ?? "", ward: place?.ward ?? "",
    }, { tag: "save", success: "Place saved" });
    if (result) onDone();
  };
  return (
    <View style={adminStyles.wrap}>
      <Field label="Name" value={name} onChangeText={setName} maxLength={160} />
      <Field label="Other names and spellings (separate with ;)" value={aliases} onChangeText={setAliases} maxLength={2000} />
      <Choice label="Type" value={kind} options={KINDS} onChange={setKind} />
      <Choice label="Facility category" value={category} options={CATEGORIES} onChange={setCategory} />
      <Choice label="Traditional district" value={district} options={DISTRICTS} onChange={setDistrict} />
      <Field label="LGA" value={lga} onChangeText={setLga} maxLength={80} />
      <Field label="Latitude (6.4 to 6.76)" value={latitude} onChangeText={setLatitude} keyboardType="decimal-pad" maxLength={12} />
      <Field label="Longitude (3.6 to 4.37)" value={longitude} onChangeText={setLongitude} keyboardType="decimal-pad" maxLength={12} hint="Only enter a point you have checked: a typed point counts as staff-confirmed." />
      <Field label="Address" value={address} onChangeText={setAddress} maxLength={300} />
      <Field label="Phone" value={phone} onChangeText={setPhone} keyboardType="phone-pad" maxLength={25} />
      <Field label="Description (the Map AI may repeat it)" value={description} onChangeText={setDescription} multiline maxLength={2000} />
      <Choice label="Verification" value={status} options={STATUSES} onChange={setStatus} />
      <YesNo label="Published" note="The Map AI can use it" value={published} onChange={setPublished} />
      <Actions>
        <Button label="Save place" size="sm" icon="save-outline" loading={busy === "save"} disabled={Boolean(busy) || name.trim().length < 2} onPress={() => void save()} />
        {place ? <Button label="Retire" size="sm" variant="ghost" disabled={Boolean(busy)} onPress={() => void confirmDialog({ title: `Retire ${place.name}?`, message: "It is hidden from the Map AI and the list. Staff can restore it on the website.", confirmLabel: "Retire", destructive: true }).then(async (ok) => { if (ok && await run("map-places.review", { id: place.id, action: "retire" }, { tag: "retire", success: "Place retired" })) onDone(); })} /> : null}
      </Actions>
      {place ? (
        <>
          <Field label="Duplicate? Slug of the place to keep" value={mergeInto} onChangeText={(value) => setMergeInto(value.toLowerCase())} autoCapitalize="none" autoCorrect={false} maxLength={120} placeholder="e.g. epe-odo-noforija" />
          <Button label="Merge into it" size="sm" variant="secondary" loading={busy === "merge"} disabled={Boolean(busy) || mergeInto.trim().length < 2} onPress={() => void confirmDialog({ title: "Merge this duplicate?", message: `${place.name} becomes an alias of the kept place and is retired.`, confirmLabel: "Merge" }).then(async (ok) => { if (ok && await run("map-places.review", { id: place.id, action: "merge", target: mergeInto.trim() }, { tag: "merge", success: "Merged" })) onDone(); })} />
          <Meta>Slug {place.slug}</Meta>
        </>
      ) : null}
    </View>
  );
}

function ArcgisImport({ canPublish }: { canPublish: boolean }) {
  const [show, setShow] = useState(false);
  const [layer, setLayer] = useState("");
  const [provider, setProvider] = useState("");
  const [title, setTitle] = useState("");
  const [licence, setLicence] = useState("");
  const [kind, setKind] = useState<string>("facility");
  const [category, setCategory] = useState<string>("");
  const [publish, setPublish] = useState(false);
  const { run, busy } = useWebAction([KEY]);
  return (
    <Section title="Import a GIS layer" note="Digital Mapping Group 6 (services8.arcgis.com) or GRID3 (services3.arcgis.com). Only places inside Epe Division are taken. File uploads are on the website.">
      {!show ? <Button label="Fetch an ArcGIS layer" size="sm" variant="secondary" icon="cloud-download-outline" onPress={() => setShow(true)} /> : (
        <Card>
          <Field label="Layer URL" value={layer} onChangeText={setLayer} autoCapitalize="none" autoCorrect={false} keyboardType="url" placeholder="https://services3.arcgis.com/…/FeatureServer/0" maxLength={600} />
          <Field label="Data provider" value={provider} onChangeText={setProvider} maxLength={200} placeholder="e.g. GRID3 Nigeria" />
          <Field label="Dataset title" value={title} onChangeText={setTitle} maxLength={300} placeholder="e.g. Health facilities" />
          <Field label="Licence (optional)" value={licence} onChangeText={setLicence} maxLength={300} />
          <Choice label="What the places are" value={kind} options={KINDS} onChange={setKind} />
          <Choice label="Category when the data has none" value={category} options={CATEGORIES} onChange={setCategory} />
          {canPublish ? <YesNo label="Publish new places straight away" note="Otherwise they wait in To review" value={publish} onChange={setPublish} /> : null}
          <Actions>
            <Button label="Fetch and import" size="sm" icon="cloud-download-outline" loading={busy === "arcgis"} disabled={Boolean(busy) || !layer.startsWith("https://") || provider.trim().length < 2 || title.trim().length < 2}
              onPress={() => void run("map-places.arcgis", { layer_url: layer.trim(), provider, dataset_title: title, licence, kind, category, verification_status: "MAPPED_SECONDARY", publish, source_url: "", coverage: "", limitations: "" }, { tag: "arcgis" }).then((result) => { if (result) setShow(false); })} />
            <Button label="Cancel" size="sm" variant="ghost" onPress={() => setShow(false)} />
          </Actions>
        </Card>
      )}
    </Section>
  );
}

export { RouteErrorBoundary as ErrorBoundary } from "../../src/components/ui/route-error";
