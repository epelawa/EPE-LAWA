/**
 * The owner's Epe Division Map AI Knowledge Bank (T143 follow-up), kept as the
 * original JSON in lib/data/epe-knowledge-bank.json so its sources, verification
 * levels and notes stay intact. This module indexes it for the Map AI:
 *
 * - settlements: the 142-place directory of Epe LGA grouped into four
 *   TRADITIONAL districts (Epe, Ejinrin, Eredo, Agbowa). Every record is
 *   MAPPED_SECONDARY (a secondary directory, not yet independently confirmed),
 *   and only Odo Noforija has a coordinate. Districts are not wards or LCDAs.
 * - question_answers: 42 source-backed answers. Factual ones are retrieved per
 *   question; the ones about how the AI must behave (nearest-facility rules,
 *   misspellings, never inventing streets, verified vs unverified) are policy
 *   and live in the system prompt instead.
 *
 * Only the records a question names are sent to the model (the bank asks for
 * retrieval, never the whole gazetteer in the prompt).
 *
 * T145: the same matcher also runs over the database gazetteer
 * (gazetteer_places: the bank's settlements plus staff-added and imported
 * places, facilities and the points staff confirmed or the Map AI found), via
 * createGazetteerIndex. The bundled bank stays the fallback when the database
 * can't be reached. Misspellings are matched with lib/place-spelling.
 *
 * Pure data and matching, no server-only imports, testable in Node.
 */
import bank from "./data/epe-knowledge-bank.json";
import { plainText } from "./map-aliases";
import { closeKeys, EVERYDAY, nameGrams, soundKey } from "./place-spelling";

type RawSettlement = (typeof bank.settlements)[number];
type RawAnswer = (typeof bank.question_answers)[number];

/** Where a place's point came from (gazetteer_places.location_source). */
export type LocationSource = "knowledge_bank" | "staff" | "openstreetmap" | "import";

export type Settlement = {
  id: string;
  name: string;
  aliases: string[];
  /** Traditional district ("Eredo District"); null for places outside the directory. */
  district: string | null;
  lga: string;
  latitude: number | null;
  longitude: number | null;
  status: string;
  sources: string[];
  /** The record's own note, when it says more than the directory boilerplate. */
  note: string | null;
  /** EPE LAWA's warning about a look-alike place elsewhere. */
  caution: string | null;
  /** settlement | facility | landmark | road | admin_area (database places); settlement when absent. */
  kind?: string;
  /** health, police, fire, school, market, government, worship, transport, bank, tourism, other. */
  category?: string | null;
  location?: LocationSource | null;
  /** Staff checked the point. */
  locationConfirmed?: boolean;
  locationNote?: string | null;
  address?: string | null;
  description?: string | null;
  phone?: string | null;
};

export type SettlementMatch = { settlement: Settlement; said: string; spelling: boolean };

/** Short names for the bank's sources, so answers can say where a fact comes from. */
export const SOURCE_NAMES: Readonly<Record<string, string>> = {
  S1: "Epe Local Government website",
  S2: "World Bank / Lagos State ESIA, Araga farm settlement (2013)",
  S3: "Towns & Villages directory of Epe LGA",
  S4: "LASIEC electoral ward list",
  S5: "INEC polling-unit directory (2015)",
  S6: "INEC polling-unit directory (2015)",
  S7: "Epe LGA polling-unit list (secondary)",
  S8: "Mapcarta",
  S9: "Epe LGA GIS map service",
  S10: "Epe LGA GIS map service",
  S11: "GRID3 data catalogue",
};

/** Spellings people use that the directory writes another way. */
const EXTRA_ALIASES: Readonly<Record<string, readonly string[]>> = {
  "Odo Mola": ["Odomola"],
  Ejirin: ["Ejinrin"],
  "Odo Noforija": ["Odo-Noforija"],
  "Odo Egiri": ["Odo-Egiri"],
  "Agbowa-Ikosi": ["Agbowa Ikosi"],
  "Ago Owu": ["Ago-Owu"],
  Odoragunsen: ["Odoragunsin"],
};

/** Names shared with better-known places outside Epe LGA. */
const LOOKALIKES: Readonly<Record<string, string>> = {
  Ojota: "Ojota in Kosofe (Lagos mainland, near Ketu and Mile 12) is far better known; assume that one unless the visitor clearly means the Epe village.",
  Oregun: "Oregun in Ikeja (Lagos mainland) is far better known; assume that one unless the visitor clearly means the Epe village.",
  Ketu: "In Epe, Ketu usually means Ketu-Ereyun junction; Ketu in Kosofe (Lagos mainland) is a different place.",
  Ikosi: "Ikosi-Ketu in Kosofe (Lagos mainland) is a different place; in Epe, Ikosi is on the Agbowa side.",
  Ilara: "Not Ilara-Ogudo or other Ilaras in Ogun State.",
  Ise: "Other places called Ise exist (for example in Ekiti State); ask which one if unclear.",
  Araromi: "A very common place name across Lagos and Ogun; make sure the visitor means the one in Epe LGA.",
  Olorunsogo: "A very common place name across Lagos and Ogun; make sure the visitor means the one in Epe LGA.",
  "Iraye Oke": "Iraye Oke is the directory name; do not assume every \"Iraye\" means Iraye Oke. Ask a short question if it is unclear.",
  Naforija: "The directory lists Naforija (Epe District) and Odo Noforija (Eredo District, also spelled Naforija); they may be the same place.",
};

/** Corrections the owner made to the bank (T145). */
const OWNER_NOTES: Readonly<Record<string, string>> = {
  "Odo Mola": "Odomola is in the Epe traditional district (confirmed by EPE LAWA), on the Epe–Ijebu-Ode road between Temu and Mojoda.",
};

/**
 * Settlement names that are also everyday words (English, Pidgin, music).
 * They count as a place only after a place word: "where is Take", "in Sabi".
 */
const EVERYDAY_WORDS = new Set(["take", "sabi", "saga", "apala", "omu", "egun", "ofin", "isan", "ibon", "meki", "tiye", "emina"]);
const PLACE_CUE = /(?:^|\s)(?:in|at|near|around|from|is|reach|visit|village|community|town|called)\s$/;

const BOILERPLATE = /^Discovery record from a secondary 142-place directory\./;

function toSettlement(raw: RawSettlement): Settlement {
  return {
    id: raw.id,
    name: raw.canonical_name,
    aliases: [...raw.aliases, ...(EXTRA_ALIASES[raw.canonical_name] ?? [])],
    district: raw.traditional_district,
    lga: raw.lga,
    latitude: typeof raw.latitude === "number" ? raw.latitude : null,
    longitude: typeof raw.longitude === "number" ? raw.longitude : null,
    status: raw.verification_status,
    sources: raw.source_ids,
    note: OWNER_NOTES[raw.canonical_name] ?? (BOILERPLATE.test(raw.notes) ? null : raw.notes),
    caution: LOOKALIKES[raw.canonical_name] ?? null,
    kind: "settlement",
    location: typeof raw.latitude === "number" ? "knowledge_bank" : null,
    locationConfirmed: false,
  };
}

/** EPE LAWA's look-alike warning and owner corrections for a name (database places get them too). */
export function cautionFor(name: string): string | null {
  return LOOKALIKES[name] ?? null;
}
export function ownerNoteFor(name: string): string | null {
  return OWNER_NOTES[name] ?? null;
}

export const SETTLEMENTS: readonly Settlement[] = bank.settlements.map(toSettlement);
export const TRADITIONAL_DISTRICTS = [...new Set(SETTLEMENTS.map((s) => s.district))];
export const BANK_VERSION = `${bank.version} (${bank.generated_date})`;

const squash = (text: string) => plainText(text).replace(/\s+/g, "");

type IndexHit = { settlement: Settlement; said: string };
/** A searchable set of places: exact spellings plus sound keys for misspellings. */
export type GazetteerIndex = {
  places: readonly Settlement[];
  exact: Map<string, IndexHit[]>;
  /** Every indexed spelling with its sound key, for near misses. */
  keys: { key: string; sound: string; hits: IndexHit[] }[];
};

/** Index a list of places by every name and alias (spaces, hyphens and accents ignored). */
export function createGazetteerIndex(places: readonly Settlement[]): GazetteerIndex {
  const exact = new Map<string, IndexHit[]>();
  for (const settlement of places) {
    for (const name of [settlement.name, ...settlement.aliases]) {
      const key = squash(name);
      if (key.length < 3) continue;
      const list = exact.get(key) ?? [];
      if (!list.some((hit) => hit.settlement.id === settlement.id)) list.push({ settlement, said: name });
      exact.set(key, list);
    }
  }
  /** "Epe" itself is described in EPE_KNOWLEDGE; matching it here would add the same thin record to almost every question. */
  exact.delete("epe");
  const keys = [...exact.entries()].map(([key, hits]) => ({ key, sound: soundKey(key), hits }));
  return { places, exact, keys };
}

const BANK_INDEX = createGazetteerIndex(SETTLEMENTS);

/**
 * Settlements (and, with a database index, any place) named in the text.
 * Exact spellings (spaces, hyphens and joins ignored: "Odo Mola" = "odomola")
 * come first; a near miss ("Norforija", "Agbowah", "Itamaru", "Ibowon") is
 * returned with `spelling: true`.
 */
export function settlementsIn(text: string, limit = 6, index: GazetteerIndex = BANK_INDEX): SettlementMatch[] {
  const words = plainText(text).split(" ").filter(Boolean);
  const found = new Map<string, SettlementMatch>();
  const add = (match: SettlementMatch) => {
    const before = found.get(match.settlement.id);
    if (!before || (before.spelling && !match.spelling) || (before.spelling === match.spelling && match.said.length > before.said.length)) found.set(match.settlement.id, match);
  };
  // Words already explained by an exact name are not re-read as misspellings of another.
  const covered = new Set<number>();
  for (let size = 3; size >= 1; size -= 1) {
    for (let start = 0; start + size <= words.length; start += 1) {
      const gram = words.slice(start, start + size);
      const key = gram.join("");
      const exact = index.exact.get(key);
      if (!exact) continue;
      if (size === 1 && EVERYDAY_WORDS.has(key) && !PLACE_CUE.test(` ${words.slice(0, start).join(" ")} `)) continue;
      for (const hit of exact) add({ settlement: hit.settlement, said: gram.join(" "), spelling: false });
      for (let i = start; i < start + size; i += 1) covered.add(i);
    }
  }
  for (const gram of nameGrams(words)) {
    if (gram.words.some((_, i) => covered.has(gram.start + i))) continue;
    const key = gram.words.join("");
    if (key.length < 5 || (gram.words.length === 1 && (COMMON.has(key) || EVERYDAY.has(key) || EVERYDAY_WORDS.has(key)))) continue;
    const sound = soundKey(key);
    for (const candidate of index.keys) {
      if (candidate.key.length < 5 || !closeKeys(key, sound, candidate.key, candidate.sound)) continue;
      for (const hit of candidate.hits) add({ settlement: hit.settlement, said: gram.text, spelling: true });
    }
  }
  return [...found.values()]
    .sort((a, b) => Number(a.spelling) - Number(b.spelling) || b.said.length - a.said.length)
    .slice(0, limit);
}

/** Words that are never a misspelt village ("where", "market", "nearest"…). */
const COMMON = new Set(("where what which when how near nearest around about there their these those from with into onto this that " +
  "market junction road street hospital police station school church mosque bank garage motor park estate village community town " +
  "directions direction going travel route routes local government office secretariat lagos ogun state division please thanks thank " +
  "today tomorrow morning evening price prices fare fares taxi okada keke danfo boat bus buses would could should might").split(" "));

// ---------- answers ----------

/** Answers about how the AI must behave; their rules are in the system prompt, not retrieved as facts. */
const POLICY_ANSWERS = new Set(["qa-031", "qa-032", "qa-033", "qa-034", "qa-039", "qa-040", "qa-041", "qa-042"]);
/** Answers the owner corrected (T145): Odomola is in the Epe traditional district, not Ejinrin. */
const ANSWER_OVERRIDES: Readonly<Record<string, string>> = {
  "qa-017": "Odomola (Odo Mola) is listed as a settlement in the Epe traditional district of Epe LGA, on the Epe–Ijebu-Ode road between Temu and Mojoda. The published directory identifies it separately from Ejinrin and other settlements. [S3]",
};
/** EPE LAWA's notes where the bank disagrees with the owner's earlier research. */
const ANSWER_NOTES: Readonly<Record<string, string>> = {
  "qa-035": "Note: the owner's earlier research describes the council seat as Itamarun, Epe; the street address and entrance point are still unverified.",
};

export type BankAnswer = { id: string; question: string; answer: string };

const STOP = new Set(("a an and are as at be by can do does for from get go how i in is it its me my of on or the to what where which who why will with you your " +
  "there their this that these those about near nearest around any some tell show find please epe lga").split(" "));
const tokens = (text: string) => plainText(text).split(" ").filter((word) => word.length > 2 && !STOP.has(word));

export const BANK_ANSWERS: readonly BankAnswer[] = bank.question_answers
  .filter((qa: RawAnswer) => !POLICY_ANSWERS.has(qa.id))
  .map((qa: RawAnswer) => {
    const answer = ANSWER_OVERRIDES[qa.id] ?? qa.answer;
    return { id: qa.id, question: qa.question, answer: ANSWER_NOTES[qa.id] ? `${answer} ${ANSWER_NOTES[qa.id]}` : answer };
  });

const ANSWER_TOKENS = BANK_ANSWERS.map((qa) => new Set(tokens(qa.question)));
const DOC_FREQ = new Map<string, number>();
for (const set of ANSWER_TOKENS) for (const word of set) DOC_FREQ.set(word, (DOC_FREQ.get(word) ?? 0) + 1);

const ANSWER_SQUASHED = BANK_ANSWERS.map((qa) => squash(qa.question));

/**
 * The bank's answers that best fit the question: word overlap (rarer words count
 * more), plus a strong boost for answers about a settlement the question names.
 */
export function answersFor(text: string, limit = 3, places: readonly Settlement[] = settlementsIn(text).map((m) => m.settlement)): BankAnswer[] {
  const asked = new Set(tokens(text));
  const names = places.flatMap((s) => [s.name, ...s.aliases]).map(squash).filter((name) => name.length >= 4);
  if (!asked.size && !names.length) return [];
  const scored = BANK_ANSWERS.map((qa, index) => {
    let score = 0;
    for (const word of ANSWER_TOKENS[index]!) if (asked.has(word)) score += Math.log((BANK_ANSWERS.length + 1) / (DOC_FREQ.get(word) ?? 1));
    if (names.some((name) => ANSWER_SQUASHED[index]!.includes(name))) score += 3;
    return { qa, score };
  }).filter((row) => row.score >= 1.6);
  return scored.sort((a, b) => b.score - a.score).slice(0, limit).map((row) => row.qa);
}

const sourceText = (ids: readonly string[]) => [...new Set(ids.map((id) => SOURCE_NAMES[id] ?? id))].join("; ");
/** "[S3][S6]" → "(sources: Towns & Villages directory…)". */
function readableSources(answer: string): string {
  const ids = [...answer.matchAll(/\[(S\d+)\]/g)].map((m) => m[1]!);
  const text = answer.replace(/\s*\[S\d+\]/g, "").trim();
  return ids.length ? `${text} (sources: ${sourceText(ids)})` : text;
}

const STATUS_WORDS: Readonly<Record<string, string>> = {
  VERIFIED_OFFICIAL: "confirmed by an official source",
  VERIFIED_MULTIPLE: "confirmed by several independent sources",
  MAPPED_SECONDARY: "listed in a secondary directory or map, not yet independently confirmed",
  COMMUNITY_SUBMITTED: "sent in by a resident, not yet checked",
  UNVERIFIED: "a candidate record, not yet checked",
  DISPUTED: "sources disagree about it",
};

/** How sure EPE LAWA is about a place's point, in words the model can pass on. */
export function locationWords(s: Settlement): string {
  if (s.latitude === null || s.longitude === null) return "no coordinates yet";
  const point = `${s.latitude.toFixed(4)} N, ${s.longitude.toFixed(4)} E`;
  if (s.locationConfirmed) return `map point ${point}, confirmed by EPE LAWA staff`;
  if (s.location === "openstreetmap") return `map point ${point}, found by EPE LAWA's map search on OpenStreetMap (not yet checked by staff; fine for directions, say the exact spot should be confirmed locally)`;
  if (s.location === "import") return `map point ${point} from ${s.locationNote || "an imported map dataset"} (not yet checked by staff)`;
  if (s.location === "staff") return `map point ${point}, entered by EPE LAWA staff`;
  return `approximate point ${point} (map aggregator; confirm before precise navigation)`;
}

function settlementLine(match: SettlementMatch): string {
  const s = match.settlement;
  const spelling = match.spelling ? ` [spelling match: the visitor wrote "${match.said}"]` : "";
  const aliases = s.aliases.length ? ` Also written: ${s.aliases.slice(0, 8).join(", ")}.` : "";
  const kind = s.kind && s.kind !== "settlement" ? `${s.category ? `${s.category} ` : ""}${s.kind.replace("_", " ")}` : "settlement";
  const where = s.district ? `${kind} in ${s.district} (traditional district), ${s.lga} LGA, Lagos State` : `${kind} in ${s.lga}${/lga$/i.test(s.lga) ? "" : " LGA"}, Lagos State`;
  const extra = [s.address ? `Address: ${s.address}.` : "", s.description ? s.description.slice(0, 200) : "", s.phone ? `Phone (from the record): ${s.phone}.` : ""].filter(Boolean).join(" ");
  const sources = s.sources.length ? ` Sources: ${sourceText(s.sources)}.` : "";
  return `- ${s.name}${spelling}: ${where}; ${STATUS_WORDS[s.status] ?? "not yet checked"}; ${locationWords(s)}.${aliases}${extra ? ` ${extra}` : ""}${s.note ? ` ${s.note}` : ""}${s.caution ? ` CAUTION: ${s.caution}` : ""}${sources}`;
}

/**
 * Block for the model: the places and bank answers this question needs, or ""
 * when none fit. Pass a database index (createGazetteerIndex) to search the
 * live gazetteer; `matches` lets the caller reuse a match it already made.
 */
export function gazetteerForModel(text: string, maxChars = 2600, index: GazetteerIndex = BANK_INDEX, given?: SettlementMatch[]): string {
  const matches = given ?? settlementsIn(text, 6, index);
  const answers = answersFor(text, 3, matches.map((m) => m.settlement));
  if (!matches.length && !answers.length) return "";
  const parts = [
    ...(matches.length ? ["PLACES (EPE LAWA gazetteer; Epe, Ejinrin, Eredo and Agbowa are traditional districts, not wards or LCDAs):", ...matches.map(settlementLine)] : []),
    ...(answers.length ? ["ANSWERS FROM THE KNOWLEDGE BANK:", ...answers.map((qa) => `- Q: ${qa.question} A: ${readableSources(qa.answer)}`)] : []),
  ];
  let out = "";
  for (const part of parts) {
    if (out.length + part.length + 1 > maxChars) break;
    out += `${part}\n`;
  }
  return out.trim();
}

/** Directory names for the area pickers: every settlement not already offered and not a look-alike of a Lagos district. */
export function pickerSettlements(existing: readonly string[]): string[] {
  const have = new Set(existing.map(squash));
  const skip = new Set(["ojota", "ketu", "naforija", "ejirin"]);
  return SETTLEMENTS.map((s) => s.name).filter((name) => !have.has(squash(name)) && !skip.has(squash(name)));
}
