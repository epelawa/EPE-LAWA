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
 * retrieval, never the whole gazetteer in the prompt). Nothing here creates map
 * pins: positions still come from verified records and map searches.
 *
 * Pure data and matching, no server-only imports, testable in Node.
 */
import bank from "./data/epe-knowledge-bank.json";
import { plainText } from "./map-aliases";

type RawSettlement = (typeof bank.settlements)[number];
type RawAnswer = (typeof bank.question_answers)[number];

export type Settlement = {
  id: string;
  name: string;
  aliases: string[];
  district: string;
  lga: string;
  latitude: number | null;
  longitude: number | null;
  status: string;
  sources: string[];
  /** The record's own note, when it says more than the directory boilerplate. */
  note: string | null;
  /** EPE LAWA's warning about a look-alike place elsewhere. */
  caution: string | null;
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
  "Odo Mola": "The bank's summary answer puts Odomola in Ejinrin District, but its settlement list has it under Epe District; treat the district as unconfirmed.",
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
    note: BOILERPLATE.test(raw.notes) ? null : raw.notes,
    caution: LOOKALIKES[raw.canonical_name] ?? null,
  };
}

export const SETTLEMENTS: readonly Settlement[] = bank.settlements.map(toSettlement);
export const TRADITIONAL_DISTRICTS = [...new Set(SETTLEMENTS.map((s) => s.district))];
export const BANK_VERSION = `${bank.version} (${bank.generated_date})`;

const squash = (text: string) => plainText(text).replace(/\s+/g, "");

/** squashed spelling → settlements ("odomola" → Odo Mola). */
const INDEX = new Map<string, { settlement: Settlement; said: string }[]>();
for (const settlement of SETTLEMENTS) {
  for (const name of [settlement.name, ...settlement.aliases]) {
    const key = squash(name);
    if (key.length < 3) continue;
    const list = INDEX.get(key) ?? [];
    if (!list.some((hit) => hit.settlement.id === settlement.id)) list.push({ settlement, said: name });
    INDEX.set(key, list);
  }
}
/** "Epe" itself is described in EPE_KNOWLEDGE; matching it here would add the same thin record to almost every question. */
INDEX.delete("epe");
const KEYS = [...INDEX.keys()];

/** Edit distance with an early exit once it passes `max`. */
function editDistance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const row = [i];
    let best = i;
    for (let j = 1; j <= b.length; j += 1) {
      const value = Math.min(prev[j]! + 1, row[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
      row.push(value);
      best = Math.min(best, value);
    }
    if (best > max) return max + 1;
    prev = row;
  }
  return prev[b.length]!;
}

/** Words that are never a misspelt village ("where", "market", "nearest"…). */
const COMMON = new Set(("where what which when how near nearest around about there their these those from with into onto this that " +
  "market junction road street hospital police station school church mosque bank garage motor park estate village community town " +
  "directions direction going travel route routes local government office secretariat lagos ogun state division please thanks thank " +
  "today tomorrow morning evening price prices fare fares taxi okada keke danfo boat bus buses would could should might").split(" "));

/**
 * Settlements named in the text. Exact spellings (spaces, hyphens and joins
 * ignored: "Odo Mola" = "odomola") come first; a near miss on a longer name
 * ("Norforija", "Agbowah") is returned with `spelling: true`.
 */
export function settlementsIn(text: string, limit = 6): SettlementMatch[] {
  const words = plainText(text).split(" ").filter(Boolean);
  const found = new Map<string, SettlementMatch>();
  const add = (match: SettlementMatch) => {
    const before = found.get(match.settlement.id);
    if (!before || (before.spelling && !match.spelling) || (before.spelling === match.spelling && match.said.length > before.said.length)) found.set(match.settlement.id, match);
  };
  for (let size = 3; size >= 1; size -= 1) {
    for (let start = 0; start + size <= words.length; start += 1) {
      const gram = words.slice(start, start + size);
      const key = gram.join("");
      const exact = INDEX.get(key);
      if (exact) {
        if (size === 1 && EVERYDAY_WORDS.has(key) && !PLACE_CUE.test(` ${words.slice(0, start).join(" ")} `)) continue;
        for (const hit of exact) add({ settlement: hit.settlement, said: gram.join(" "), spelling: false });
        continue;
      }
      // Misspellings: only for longer words that aren't everyday ones.
      if (key.length < 6 || (size === 1 && COMMON.has(key))) continue;
      const max = key.length >= 9 ? 2 : 1;
      for (const candidate of KEYS) {
        if (candidate.length < 6 || editDistance(key, candidate, max) > max) continue;
        for (const hit of INDEX.get(candidate)!) add({ settlement: hit.settlement, said: gram.join(" "), spelling: true });
      }
    }
  }
  return [...found.values()]
    .sort((a, b) => Number(a.spelling) - Number(b.spelling) || b.said.length - a.said.length)
    .slice(0, limit);
}

// ---------- answers ----------

/** Answers about how the AI must behave; their rules are in the system prompt, not retrieved as facts. */
const POLICY_ANSWERS = new Set(["qa-031", "qa-032", "qa-033", "qa-034", "qa-039", "qa-040", "qa-041", "qa-042"]);
/** EPE LAWA's notes where the bank disagrees with itself or with the owner's earlier research. */
const ANSWER_NOTES: Readonly<Record<string, string>> = {
  "qa-017": "Note: the bank's settlement list puts Odo Mola (Odomola) under Epe District, not Ejinrin; the district is unconfirmed.",
  "qa-035": "Note: the owner's earlier research describes the council seat as Itamarun, Epe; the street address and entrance point are still unverified.",
};

export type BankAnswer = { id: string; question: string; answer: string };

const STOP = new Set(("a an and are as at be by can do does for from get go how i in is it its me my of on or the to what where which who why will with you your " +
  "there their this that these those about near nearest around any some tell show find please epe lga").split(" "));
const tokens = (text: string) => plainText(text).split(" ").filter((word) => word.length > 2 && !STOP.has(word));

export const BANK_ANSWERS: readonly BankAnswer[] = bank.question_answers
  .filter((qa: RawAnswer) => !POLICY_ANSWERS.has(qa.id))
  .map((qa: RawAnswer) => ({ id: qa.id, question: qa.question, answer: ANSWER_NOTES[qa.id] ? `${qa.answer} ${ANSWER_NOTES[qa.id]}` : qa.answer }));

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

function settlementLine(match: SettlementMatch): string {
  const s = match.settlement;
  const where = s.latitude !== null && s.longitude !== null ? `approximate point ${s.latitude.toFixed(4)} N, ${s.longitude.toFixed(4)} E (map aggregator; confirm before precise navigation)` : "no verified coordinates yet";
  const spelling = match.spelling ? ` [spelling match: the visitor wrote "${match.said}"]` : "";
  const aliases = s.aliases.length ? ` Also written: ${s.aliases.join(", ")}.` : "";
  return `- ${s.name}${spelling}: settlement in ${s.district} (traditional district), ${s.lga} LGA, Lagos State; listed in a secondary directory, not yet independently confirmed; ${where}.${aliases}${s.note ? ` ${s.note}` : ""}${s.caution ? ` CAUTION: ${s.caution}` : ""} Sources: ${sourceText(s.sources)}.`;
}

/** Block for the model: the settlements and bank answers this question needs, or "" when none fit. */
export function gazetteerForModel(text: string, maxChars = 2600): string {
  const matches = settlementsIn(text);
  const answers = answersFor(text, 3, matches.map((m) => m.settlement));
  if (!matches.length && !answers.length) return "";
  const parts = [
    ...(matches.length ? ["SETTLEMENTS (Epe LGA directory; Epe, Ejinrin, Eredo and Agbowa are traditional districts, not wards or LCDAs):", ...matches.map(settlementLine)] : []),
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
