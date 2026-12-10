// T143 follow-up: the owner's "Epe Division Map AI Knowledge Bank" (142-place
// settlement directory, 42 answers, sources and answering rules) feeds the Map AI.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { answersFor, BANK_ANSWERS, gazetteerForModel, SETTLEMENTS, settlementsIn, SOURCE_NAMES, TRADITIONAL_DISTRICTS } from "../apps/main/lib/epe-gazetteer.ts";
import { knowledgeForModel, LASIEC_WARDS } from "../apps/main/lib/epe-knowledge.ts";
import { clarifyingReply } from "../apps/main/lib/ai/map-reply.ts";
import { matchAliases } from "../apps/main/lib/map-aliases.ts";

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
const bank = JSON.parse(read("frontend/apps/main/lib/data/epe-knowledge-bank.json"));
const names = (text) => settlementsIn(text).map((m) => m.settlement.name);

test("the bank is kept whole: 142 settlements with unique ids and sources, four traditional districts", () => {
  assert.equal(bank.settlements.length, 142);
  assert.equal(SETTLEMENTS.length, 142);
  assert.equal(new Set(SETTLEMENTS.map((s) => s.id)).size, 142, "unique ids");
  for (const s of SETTLEMENTS) {
    assert.ok(s.sources.length && s.sources.every((id) => SOURCE_NAMES[id]), s.name);
    assert.equal(s.status, "MAPPED_SECONDARY", "never promoted to verified");
    if (s.latitude !== null) assert.ok(s.latitude > 6.3 && s.latitude < 6.9 && s.longitude > 3.5 && s.longitude < 4.4, `${s.name} inside the Epe area`);
  }
  assert.deepEqual(TRADITIONAL_DISTRICTS.sort(), ["Agbowa District", "Ejinrin District", "Epe District", "Eredo District"]);
  assert.equal(bank.question_answers.length, 42);
  assert.equal(BANK_ANSWERS.length, 34, "the 8 answers about how the AI behaves are rules, not facts");
});

test("settlements are found by name, alias, joined spelling and near-miss spelling", () => {
  assert.deepEqual(names("Where is Imokun?"), ["Imokun"]);
  assert.deepEqual(names("how do I get to odomola"), ["Odo Mola"]);
  assert.ok(names("nearest hospital to norforija").includes("Odo Noforija"));
  const typo = settlementsIn("Agbowah market")[0];
  assert.equal(typo.settlement.name, "Agbowa");
  assert.equal(typo.spelling, true);
  // Everyday words only count after a place word.
  assert.deepEqual(names("I want to take a bus to the market"), []);
  assert.deepEqual(names("where is Take"), ["Take"]);
  assert.deepEqual(names("sabi road?"), []);
  // "Epe" is left to EPE_KNOWLEDGE.
  assert.deepEqual(names("what is Epe known for"), []);
  // Look-alikes carry a caution.
  assert.match(gazetteerForModel("from Ojota to Epe"), /CAUTION: Ojota in Kosofe/);
  assert.match(gazetteerForModel("Where is Iraye Oke"), /do not assume every "Iraye" means Iraye Oke/);
});

test("the right bank answers reach the model, with readable sources and no internal codes", () => {
  const ids = (q) => answersFor(q).map((a) => a.id);
  assert.equal(ids("Where is Imokun?")[0], "qa-008");
  assert.ok(ids("what are the wards in Epe LGA").includes("qa-026"));
  assert.ok(ids("Is Ibeju-Lekki part of Epe?").includes("qa-029"));
  assert.ok(ids("postal code for epe town").includes("qa-036"));
  assert.ok(ids("areas around noforija").includes("qa-014"));
  assert.deepEqual(ids("hello"), []);
  const block = gazetteerForModel("Where is Imokun?");
  assert.match(block, /Eredo District \(traditional district\)/);
  assert.match(block, /Imokun Town Hall/);
  assert.match(block, /INEC polling-unit directory \(2015\)/);
  assert.doesNotMatch(block, /\[S\d+\]/);
  assert.ok(gazetteerForModel("Imokun Noforija Poka Ilara Ejinrin Itoikin Agbowa Ibonwon Temu Odomola").length <= 2600);
  assert.equal(gazetteerForModel("how are you"), "");
  // T145: the owner settled the bank's Odomola conflict: Epe traditional district.
  const odomola = gazetteerForModel("where is odomola");
  assert.match(odomola, /Odo Mola: settlement in Epe District \(traditional district\)/);
  assert.match(odomola, /Odomola \(Odo Mola\) is listed as a settlement in the Epe traditional district/);
  assert.doesNotMatch(odomola, /Ejinrin traditional district|unconfirmed/);
});

test("the Map AI reads the bank and follows its rules; old saved answers retire", () => {
  const ai = read("frontend/apps/main/lib/ai/map-assistant.ts");
  assert.match(ai, /import \{ gazetteerForModel, settlementsIn \} from "\.\.\/epe-gazetteer";/);
  assert.match(ai, /EPE_GAZETTEER \(knowledge bank records for this question\)/);
  assert.match(ai, /Epe, Ejinrin, Eredo and Agbowa are traditional districts, never call them wards or LCDAs/);
  assert.match(ai, /never show codes such as MAPPED_SECONDARY/);
  assert.match(ai, /never place an Ibeju-Lekki settlement inside Epe LGA\. Iraye Oke is not automatically the same as Iraye/);
  assert.match(ai, /name only facilities found in DATA/);
  assert.match(ai, /never say a place does not exist just because it is not listed/);
  assert.match(ai, /export const KNOWLEDGE_VERSION = 3;/);
  // Current LASIEC wards sit beside the older names.
  assert.equal(LASIEC_WARDS.epe.length, 10);
  const core = knowledgeForModel("hello");
  assert.match(core, /Current electoral wards \(LASIEC\) — Epe LGA: Poka, Epe, Popo-Obadore/);
  assert.match(core, /Ibeju-Lekki is a separate LGA/);
  // Secretariat: the place is known, the street address is not.
  assert.match(knowledgeForModel("Epe local government"), /exact street address and entrance point are not verified/);
  // Iraye Oke stays apart from Iraye offline too.
  assert.deepEqual(matchAliases("iraye oke").map((a) => a.means), ["Iraye Oke, Epe"]);
  assert.ok(matchAliases("norforija").some((a) => a.means === "Noforija"));
});

test("a directory settlement gets a plain answer, never a made-up spot; pickers offer the settlements", () => {
  const reply = clarifyingReply({ places: [{ name: "Abakeji" }] });
  assert.match(reply.answer, /^Abakeji is listed as a community in the Epe traditional district of Epe LGA/);
  assert.match(reply.answer, /not confirmed on the map yet/);
  const web = read("frontend/apps/main/lib/map-location.ts");
  const app = read("frontend/apps/mobile/src/features/map-ai/areas.ts");
  for (const town of ["Abakeji", "Iraye Oke", "Odo Noforija", "Mafogunde Nla", "Ikosi Beach"]) {
    assert.ok(web.includes(`"${town}"`), `web picker: ${town}`);
    assert.ok(app.includes(`"${town}"`), `app picker: ${town}`);
  }
  // Names that clash with Lagos districts are not added twice.
  const towns = web.slice(web.indexOf("const EPE_TOWNS"), web.indexOf("];", web.indexOf("const EPE_TOWNS")));
  assert.ok(!towns.includes('"Ojota"') && !towns.includes('"Ketu"'));
});
