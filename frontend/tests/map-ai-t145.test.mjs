// T145: misspelt place names, Odomola in Epe District, and the database gazetteer
// (tables, review/import tools, GIS ingestion, role-based access) used by the Map AI.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { closeSpelling, soundKey } from "../apps/main/lib/place-spelling.ts";
import { settlementsIn, gazetteerForModel } from "../apps/main/lib/epe-gazetteer.ts";
import { knowledgeFor, knowledgeForModel } from "../apps/main/lib/epe-knowledge.ts";
import { matchAliases } from "../apps/main/lib/map-aliases.ts";
import { searchAreas } from "../apps/main/lib/map-location.ts";
import { searchAreas as appSearchAreas } from "../apps/mobile/src/features/map-ai/areas.ts";

const root = new URL("../../", import.meta.url);
const read = (path) => readFileSync(new URL(path, root), "utf8");
const places = (q) => settlementsIn(q).map((m) => `${m.settlement.name}${m.spelling ? "~" : ""}`);
const guide = (q) => knowledgeFor(q).map((m) => `${m.place.name}${m.spelling ? "~" : ""}`);

test("spelling: sound-alike and one-slip names match, different places do not", () => {
  for (const [typed, name] of [["Agbowah", "Agbowa"], ["Itamaru", "Itamarun"], ["Ejirin", "Ejinrin"], ["Noforja", "Noforija"], ["Ibowon", "Ibonwon"],
    ["Orungbo", "Orugbo"], ["Mojodda", "Mojoda"], ["Imokunn", "Imokun"], ["Itamraun", "Itamarun"], ["Odoragunsen", "Odoragunsin"]]) {
    assert.equal(closeSpelling(typed, name), true, `${typed} → ${name}`);
  }
  for (const [typed, name] of [["where", "Ewere"], ["market", "Marina"], ["Temu", "Lemu"], ["police", "Poka"], ["Lekki", "Ikeja"], ["Agbowa", "Agbowa"]]) {
    assert.equal(closeSpelling(typed, name), false, `${typed} ≠ ${name}`);
  }
  assert.equal(soundKey("Agbowah"), soundKey("Agbowa"));
  assert.equal(soundKey("Ejinrin"), soundKey("Ejirin"));
});

test("spelling: the Map AI finds misspelt villages, landmarks and local names", () => {
  assert.deepEqual(places("where is agbowah"), ["Agbowa~"]);
  assert.deepEqual(places("where is imokunn"), ["Imokun~"]);
  assert.deepEqual(places("ibowon please"), ["Ibonwon~"]);
  assert.deepEqual(guide("how do I get to itamaru"), ["Itamarun~"]);
  assert.deepEqual(guide("where is oluwoo market"), ["Oluwo Fish Market~"]);
  assert.deepEqual(guide("where is the fish juntion"), ["Epe T-Junction~"]);
  assert.match(knowledgeForModel("how do I get to itamaru"), /Itamarun \[spelling match: the visitor wrote "itamaru"\]/);
  assert.match(gazetteerForModel("where is agbowah"), /Agbowa \[spelling match: the visitor wrote "agbowah"\]/);
  assert.deepEqual(matchAliases("how far is mojodda").map((a) => a.means), ["Mojoda"]);
  assert.deepEqual(matchAliases("itamaru").map((a) => a.means), ["Itamarun, Epe"]);
});

test("spelling: everyday questions never turn into a village", () => {
  const everyday = [
    "take a bus to ikorodu", "best route from ajah to epe", "where can I buy fish in epe", "how much is okada to the marina", "nearest police station",
    "I want to go to lekki", "where is the local government secretariat", "what time does the market open", "i dey come epe tomorrow",
    "how to get to awoyaya", "petrol station around abijo", "is there a pharmacy open now", "where can I stay tonight", "what is the price of fish",
    "best hotels in epe", "how long does it take to reach the beach", "where is the nearest filling station", "which bus goes to the motor park",
    "abeg wetin be the fare", "how far is the hospital from the junction", "where is the stadium", "find a church near me", "show me a mosque",
  ];
  for (const q of everyday) assert.deepEqual(places(q).filter((p) => p.endsWith("~")), [], q);
  for (const q of everyday) assert.deepEqual(knowledgeFor(q).filter((m) => m.spelling).map((m) => m.place.name), [], q);
});

test("spelling: the area pickers offer the right place for a misspelt name, the same on the website and the app", () => {
  for (const [typed, first] of [["agbowah", "Agbowa"], ["itamaru", "Itamarun"], ["ibowon", "Ibonwon"], ["ejirin", "Ejinrin"], ["imokunn", "Imokun"]]) {
    assert.equal(searchAreas(typed)[0]?.name, first, typed);
    assert.deepEqual(appSearchAreas(typed).map((a) => a.name), searchAreas(typed).map((a) => a.name), typed);
  }
  assert.deepEqual(searchAreas("zzzz"), []);
});

test("Odomola is in the Epe traditional district everywhere (owner, T145)", () => {
  const block = gazetteerForModel("where is odomola");
  assert.match(block, /Odo Mola: settlement in Epe District/);
  assert.doesNotMatch(block, /Ejinrin traditional district|district is unconfirmed/);
  assert.match(knowledgeForModel("where is odomola"), /In the Epe traditional district of Epe LGA/);
  assert.match(read("backend/supabase/migrations/20270131091000_map_gazetteer_seed.sql"), /\('epe-odo-mola','Odo Mola',array\['Odomola'\]::text\[\],'Epe District'/);
  assert.match(read("frontend/apps/main/lib/ai/map-assistant.ts"), /misspell/);
});

import { createGazetteerIndex, locationWords } from "../apps/main/lib/epe-gazetteer.ts";
import { facilityCategory, pickMapResult, pinSourceFor, placeFromRow } from "../apps/main/lib/gazetteer-records.ts";

const row = (over) => ({
  slug: "epe-imokun", name: "Imokun", aliases: [], kind: "settlement", category: null, traditional_district: "Eredo District", lga: "Epe",
  latitude: null, longitude: null, location_source: null, location_confirmed: false, location_note: null, verification_status: "MAPPED_SECONDARY",
  source_ids: ["S3"], address: null, description: null, phone: null, notes: null, ...over,
});

test("the Map AI reads the database gazetteer: facilities, found points and confirmed points, misspellings included", () => {
  const index = createGazetteerIndex([
    placeFromRow(row({})),
    placeFromRow(row({ slug: "epe-general-hospital", name: "Epe General Hospital", aliases: ["General Hospital Epe"], kind: "facility", category: "health", traditional_district: null, latitude: "6.586100", longitude: "3.981200", location_source: "staff", location_confirmed: true, verification_status: "VERIFIED_OFFICIAL" })),
    placeFromRow(row({ slug: "epe-agbowa", name: "Agbowa", traditional_district: "Agbowa District", latitude: 6.68, longitude: 3.72, location_source: "openstreetmap", location_note: "OpenStreetMap: Agbowa, Epe" })),
    placeFromRow(row({ slug: "outside", name: "Ikeja Clinic", latitude: 6.6, longitude: 3.35, location_source: "import" })),
  ]);
  const block = gazetteerForModel("where is epe genral hospital", 2600, index);
  assert.match(block, /Epe General Hospital \[spelling match: the visitor wrote "epe genral hospital"\]: health facility in Epe LGA/);
  assert.match(block, /confirmed by an official source; map point 6\.5861 N, 3\.9812 E, confirmed by EPE LAWA staff/);
  assert.match(gazetteerForModel("how do I get to agbowah", 2600, index), /found by EPE LAWA's map search on OpenStreetMap \(not yet checked by staff/);
  assert.match(gazetteerForModel("where is imokun", 2600, index), /Imokun: settlement in Eredo District .*no coordinates yet/);
  const outside = placeFromRow(row({ name: "Ikeja Clinic", latitude: 6.6, longitude: 3.35, location_source: "import" }));
  assert.equal(outside.latitude, null, "a point outside Epe Division is never used");
  assert.equal(locationWords(outside), "no coordinates yet");
  assert.equal(pinSourceFor(index.places[1]), "verified");
  assert.equal(pinSourceFor(index.places[2]), "openstreetmap");
  assert.equal(pinSourceFor(placeFromRow(row({ latitude: 6.64, longitude: 3.99, location_source: "import" }))), "dataset");
  assert.equal(pinSourceFor(index.places[0]), null);
  assert.match(placeFromRow(row({ slug: "epe-odo-mola", name: "Odo Mola", traditional_district: "Epe District" })).note, /Epe traditional district/);
});

test("the Map AI finds a missing village on the map itself, only when the result really is that place", () => {
  const rows = [
    { display_name: "Agbowa Road, Ikorodu, Lagos", name: "Agbowa Road", type: "secondary", category: "highway", lat: "6.65", lon: "3.55" },
    { display_name: "Lekki, Lagos", name: "Lekki", type: "suburb", category: "place", lat: "6.45", lon: "3.6" },
    { display_name: "Agbowa, Epe, Lagos State, Nigeria", name: "Agbowa", type: "village", addresstype: "village", category: "place", lat: "6.6812345", lon: "3.7212345" },
  ];
  assert.deepEqual(pickMapResult("Agbowah", rows), { latitude: 6.681235, longitude: 3.721235, label: "Agbowa, Epe, Lagos State, Nigeria" });
  assert.equal(pickMapResult("Imokun", rows), null, "a different place is never taken");
  assert.equal(pickMapResult("Agbowa", [{ name: "Agbowa", type: "village", lat: "7.2", lon: "3.4" }]), null, "outside Epe Division");
  assert.equal(pickMapResult("Agbowa", [{ name: "Agbowa", type: "restaurant", category: "amenity", lat: "6.68", lon: "3.72" }]), null, "a shop named after the village is not the village");
  const ai = read("frontend/apps/main/lib/ai/map-gazetteer.ts");
  assert.match(ai, /db\.rpc\("gazetteer_ai_location", \{ p_slug: place\.id/);
  assert.match(ai, /url\.searchParams\.set\("bounded", "1"\)/);
  assert.match(ai, /The question's own map search often already found it: no second request\./);
  const assistant = read("frontend/apps/main/lib/ai/map-assistant.ts");
  assert.match(assistant, /locateMissing\(db, named, PIN_LOOKUP_MS, Boolean\(gazetteerIndex\)/);
  assert.match(assistant, /gazetteerForModel\(placeText, 2600, gazetteerIndex \?\? undefined, located\)/);
  assert.match(assistant, /NEARBY_FROM_GAZETTEER distances are straight-line/);
  assert.match(assistant, /export const KNOWLEDGE_VERSION = 3;/);
});

test("nearest-facility questions use EPE LAWA's own facility points", () => {
  assert.equal(facilityCategory("nearest hospital to Imokun"), "health");
  assert.equal(facilityCategory("find a police station around Poka"), "police");
  assert.equal(facilityCategory("is there a secondary school in Ejinrin"), "school");
  assert.equal(facilityCategory("where is the nearest pharmacy"), "health");
  assert.equal(facilityCategory("how do I get to Itamarun"), null);
  assert.match(read("frontend/apps/main/lib/ai/map-gazetteer.ts"), /db\.rpc\("gazetteer_nearby"/);
  assert.match(read("frontend/apps/mobile/src/features/map-ai/answer.tsx"), /place\.pinSource === "dataset" \? "Map data"/);
  assert.match(read("frontend/apps/main/app/map/map-assistant.tsx"), /Map data pin · not staff-verified/);
});
