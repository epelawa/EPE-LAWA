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
