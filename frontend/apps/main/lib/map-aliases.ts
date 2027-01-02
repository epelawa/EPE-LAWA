/**
 * Local names, spellings and slang for places in Epe Division, plus light
 * Yoruba and Nigerian Pidgin understanding for the map assistant. Shared by the
 * server (search and prompts) and the browser (offline answer matching), so it
 * must stay free of server-only imports.
 *
 * The list is deliberately short and conservative: only names EPE LAWA is sure
 * about. Anything else the assistant learns comes from reviewed map knowledge.
 */

import { closeKeys, nameGrams, soundKey } from "./place-spelling";

export type PlaceAlias = { canonical: string; aliases: readonly string[] };
export type AssistantLanguage = "en" | "pcm" | "yo";

export const EPE_PLACE_ALIASES: readonly PlaceAlias[] = [
  { canonical: "Oluwo Market, Epe", aliases: ["oluwo", "oluwo market", "oja oluwo", "oluwo fish market"] },
  { canonical: "Epe Fish Market", aliases: ["fish market", "oja eja", "epe fish"] },
  { canonical: "Ejinrin", aliases: ["ejinrin", "ejirin", "ejirin market", "oja ejinrin", "ejinrin market"] },
  { canonical: "Ikosi-Ejinrin", aliases: ["ikosi", "ikosi ejinrin", "ikosi ejirin"] },
  { canonical: "Itoikin", aliases: ["itoikin", "itokin", "itoiki"] },
  { canonical: "Agbowa", aliases: ["agbowa"] },
  { canonical: "Noforija", aliases: ["noforija", "naforija", "norforija", "odo noforija", "odo-noforija"] },
  { canonical: "Poka, Epe", aliases: ["poka"] },
  { canonical: "Odomola", aliases: ["odomola", "odo mola", "odo-mola"] },
  { canonical: "Iraye, Epe", aliases: ["iraye"] },
  // The knowledge bank keeps Iraye Oke apart from Iraye: never fold one into the other.
  { canonical: "Iraye Oke, Epe", aliases: ["iraye oke", "iraye-oke"] },
  { canonical: "Eredo", aliases: ["eredo"] },
  { canonical: "Odoragunsin", aliases: ["odoragunsin", "odoragunsen", "odo ragunsin", "odo-ragunsen", "odo ragun"] },
  { canonical: "Ibonwon", aliases: ["ibonwon", "ibowon"] },
  { canonical: "Epe Local Government Secretariat, Itamarun", aliases: ["epe local government", "epe local govt", "epe lg", "epe lga secretariat", "local government secretariat", "lg secretariat", "council secretariat"] },
  { canonical: "Itamarun, Epe", aliases: ["itamarun", "ita marun"] },
  { canonical: "Oke-Osho, Epe", aliases: ["oke osho", "okeosho"] },
  { canonical: "Epe T-Junction (Fish sculpture)", aliases: ["t junction", "epe t junction", "fish junction", "fish statue", "fish sculpture", "giant fish"] },
  { canonical: "Ketu-Ereyun, Epe", aliases: ["ketu ereyun", "ereyun"] },
  { canonical: "Mojoda", aliases: ["mojoda"] },
  { canonical: "Araga", aliases: ["araga"] },
  { canonical: "Ilara, Epe", aliases: ["ilara epe"] },
  { canonical: "Igbooye", aliases: ["igbooye", "igbo oye"] },
  { canonical: "Imokun", aliases: ["imokun"] },
  { canonical: "Orimedu", aliases: ["orimedu"] },
  { canonical: "Siriwon", aliases: ["siriwon"] },
  { canonical: "Epe Marina (jetty)", aliases: ["marina", "epe marina", "epe jetty", "jetty", "waterside"] },
  { canonical: "Epe motor park (garage)", aliases: ["epe garage", "epe park", "motor park", "garage", "garaji", "ibudoko"] },
  { canonical: "Lagos State University, Epe campus", aliases: ["lasu epe", "lasu epe campus"] },
  { canonical: "Lekki-Epe Expressway", aliases: ["lekki epe expressway", "lekki epe road", "lekki-epe", "the expressway", "express road"] },
  { canonical: "Epe-Ijebu Ode Road", aliases: ["ijebu ode road", "epe ijebu road", "ijebu road"] },
  { canonical: "Ikorodu-Itoikin Road", aliases: ["ikorodu itoikin road", "itoikin road"] },
  { canonical: "Ibeju-Lekki", aliases: ["ibeju", "ibeju lekki", "ibeju-lekki"] },
  { canonical: "Awoyaya", aliases: ["awoyaya"] },
  { canonical: "Lakowe", aliases: ["lakowe"] },
  { canonical: "Bogije", aliases: ["bogije"] },
  { canonical: "Akodo", aliases: ["akodo"] },
  { canonical: "Eleko", aliases: ["eleko", "eleko beach"] },
];

/** Yoruba and Pidgin words that change what we search for (after accents are removed). */
const MEANINGS: ReadonlyArray<readonly [RegExp, string]> = [
  [/\boja\b/g, "market"],
  [/\bona\b/g, "road"],
  [/\bile iwosan\b/g, "hospital"],
  [/\bosibitu\b/g, "hospital"],
  [/\bmosalasi\b/g, "mosque"],
  [/\bsoosi\b|\bile ijosin\b/g, "church"],
  [/\bile iwe\b/g, "school"],
  [/\beti okun\b/g, "beach"],
  [/\bibudoko\b|\bgaraji\b/g, "motor park"],
  [/\bile ifowopamo\b/g, "bank"],
  [/\bhow i fit reach\b|\bhow i go take reach\b|\bhow i go reach\b/g, "how do i get to"],
  [/\bwetin\b/g, "what"],
  [/\bwhere e dey\b|\bwhere im dey\b/g, "where is it"],
  [/\bhow much e go cost\b|\bhow much be\b/g, "what is the fare"],
];

const PIDGIN = /\b(abeg|wetin|una|wahala|sabi|oya|e go|i fit|make i|no be|dey|wey|how far)\b/;
const YORUBA = /\b(bawo|nibo|ibo ni|elo ni|melo ni|mo fe|mo n lo|lo si|e jowo|jowo|e kaaro|e kaasan|e kaale|se|ibi ti)\b/;
/** Letters only Yoruba uses (subdots); checked before accents are stripped. */
const YORUBA_LETTERS = /[ẹọṣẸỌṢ]/;

const FILLER = new Set(["please", "abeg", "jowo", "e", "the", "a", "an", "to", "of", "is", "in", "me", "i", "my", "na", "dey", "for", "from", "and"]);

/** Lowercase, accents removed (Yoruba tone marks and subdots too), letters and digits only. */
export function plainText(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ")
    .replace(/-/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function detectLanguage(text: string): AssistantLanguage {
  const plain = plainText(text);
  if (YORUBA.test(plain)) return "yo";
  if (PIDGIN.test(plain)) return "pcm";
  // A local place name with subdots does not turn an English question Yoruba.
  if (YORUBA_LETTERS.test(text) && !/\b(where|how|what|which|show|find|directions|opening)\b/.test(plain)) return "yo";
  return "en";
}

const ALIAS_SPELLINGS = EPE_PLACE_ALIASES.flatMap((entry) => entry.aliases
  .map((alias) => plainText(alias).replace(/\s+/g, ""))
  .filter((key) => key.length >= 5)
  .map((key) => ({ canonical: entry.canonical, key, sound: soundKey(key) })));

/** Local names found in the text, with the canonical place each one means. */
export function matchAliases(text: string): { said: string; means: string }[] {
  const plain = ` ${plainText(text)} `;
  const found: { said: string; means: string }[] = [];
  const seen = new Set<string>();
  for (const entry of EPE_PLACE_ALIASES) {
    // Longest alias first, so "oluwo market" wins over "oluwo".
    const alias = [...entry.aliases].sort((a, b) => b.length - a.length).find((name) => plain.includes(` ${plainText(name)} `));
    if (!alias || seen.has(entry.canonical)) continue;
    seen.add(entry.canonical);
    found.push({ said: alias, means: entry.canonical });
  }
  // A name said only as part of a longer one is not a match of its own:
  // "iraye oke" means Iraye Oke, not also Iraye (knowledge bank rule).
  let rest = plain;
  const kept = found
    .map((match, index) => ({ match, index, words: ` ${plainText(match.said)} ` }))
    .sort((a, b) => b.words.length - a.words.length)
    .filter(({ words }) => {
      if (!rest.includes(words)) return false;
      rest = rest.split(words).join(" | ");
      return true;
    })
    .sort((a, b) => a.index - b.index)
    .map(({ match }) => match);
  // Close misspellings of a local name (T145): "itamaru", "oluwoo", "agbowah".
  const explained = new Set(kept.flatMap((match) => plainText(match.said).split(" ")));
  const words = plain.trim().split(" ").filter(Boolean);
  for (const gram of nameGrams(words)) {
    if (kept.length >= 6) break;
    if (gram.words.some((word) => explained.has(word))) continue;
    const key = gram.words.join(""), sound = soundKey(key);
    const entry = ALIAS_SPELLINGS.find((candidate) => !kept.some((match) => match.means === candidate.canonical) && closeKeys(key, sound, candidate.key, candidate.sound));
    if (!entry) continue;
    kept.push({ said: gram.text, means: entry.canonical });
    for (const word of gram.words) explained.add(word);
  }
  return kept.slice(0, 6);
}

/**
 * The question rewritten for searching: Yoruba/Pidgin words translated and
 * local names expanded to their canonical place names.
 */
export function searchText(text: string): string {
  let plain = plainText(text);
  for (const [pattern, meaning] of MEANINGS) plain = plain.replace(pattern, meaning);
  const extra = matchAliases(text).map((alias) => plainText(alias.means));
  return [plain, ...extra].join(" ").replace(/\s+/g, " ").trim();
}

/** Words that change how a question is phrased, not what it asks. */
const KEY_FILLER = new Set([
  ...FILLER, "do", "does", "did", "can", "could", "would", "will", "should", "shall", "may", "kindly", "pls", "plz", "tell", "show",
  "know", "want", "wan", "need", "fit", "make", "us", "we", "you", "your", "s", "be", "am", "are", "was", "there", "here", "right", "now",
  "today", "currently", "exactly", "actually", "just", "o", "oo", "sir", "ma", "biko", "help", "about", "some", "any", "at", "on", "by", "with",
  "how", "where", "which", "what", "wetin", "locate", "location", "find", "best", "good", "possible", "easiest", "fastest", "quickest",
]);

/** Different words for the same idea, so "how do I reach X" and "how can I get to X" share one answer. */
const KEY_SYNONYMS: Record<string, string> = {
  reach: "way", get: "way", travel: "way", going: "way", goto: "way", go: "way", move: "way", waka: "way", lo: "way",
  nearest: "near", closest: "near", nearby: "near", around: "near", close: "near", closeby: "near",
  cost: "fare", costs: "fare", price: "fare", prices: "fare", charge: "fare", fares: "fare", much: "fare", amount: "fare",
  far: "distance", distance: "distance", km: "distance", kilometres: "distance", kilometers: "distance",
  route: "way", routes: "way", road: "way", directions: "way", direction: "way",
  bus: "bus", buses: "bus", danfo: "bus", brt: "bus", cab: "taxi", taxis: "taxi", uber: "taxi", bolt: "taxi",
  okada: "bike", keke: "tricycle", napep: "tricycle",
  open: "hours", opens: "hours", opening: "hours", closing: "hours", closes: "hours",
};

/**
 * A stable key for "the same type of question", used to share and count answers:
 * lowercase, local names expanded, filler dropped, synonyms merged, and the
 * words sorted so word order does not matter ("Epe market to Ijebu-Ode" and
 * "how to get from Epe market to Ijebu Ode" both end up with the same key).
 */
export function questionKey(text: string): string {
  const all = searchText(text).split(" ").filter(Boolean);
  const words = new Set<string>();
  for (const raw of all) {
    if (KEY_FILLER.has(raw)) continue;
    words.add(KEY_SYNONYMS[raw] ?? raw);
  }
  // Sorting loses direction, so the start and the destination are kept as
  // markers: "Epe to Ikorodu" and "Ikorodu to Epe" stay different questions.
  const after = (index: number) => all.slice(index + 1).find((word) => !KEY_FILLER.has(word) && !(word in KEY_SYNONYMS));
  const meaningful = (word: string | undefined) => (word && !KEY_FILLER.has(word) && !(word in KEY_SYNONYMS) ? word : undefined);
  const from = all.indexOf("from");
  const to = all.lastIndexOf("to");
  // "from A to B", or "A to B" with a place before "to" (not "get to B" / "go to B").
  const origin = from >= 0 ? after(from) : to > 0 ? meaningful(all[to - 1]) : undefined;
  const destination = origin && to >= 0 ? after(to) : undefined;
  const markers = [origin ? `from_${origin}` : "", destination && destination !== origin ? `to_${destination}` : ""].filter(Boolean);
  if (markers.length === 2) words.delete("way"); // a start and an end already make it a route question
  return [...markers, ...[...words].sort()].join(" ").slice(0, 160);
}

/**
 * Only plain route/place questions are cached and shared with other visitors:
 * no phone numbers, emails, links or long personal stories.
 */
export function cacheableQuestion(text: string): boolean {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length < 8 || clean.length > 160) return false;
  if (clean.split(" ").length > 25) return false;
  if (/\d{5,}|@|https?:|www\.|\+\d/i.test(clean)) return false;
  return questionKey(clean).length >= 3;
}

function tokens(text: string): Set<string> {
  return new Set(questionKey(text).split(" ").filter((word) => word.length > 1));
}

/** The closest cached question (word overlap), for answering while offline. */
export function closestQuestion<T extends { question: string }>(question: string, entries: readonly T[], threshold = 0.6): T | null {
  const wanted = tokens(question);
  if (!wanted.size) return null;
  let best: T | null = null;
  let bestScore = 0;
  for (const entry of entries) {
    const have = tokens(entry.question);
    if (!have.size) continue;
    let shared = 0;
    for (const word of wanted) if (have.has(word)) shared += 1;
    const score = shared / (wanted.size + have.size - shared);
    if (score > bestScore) { bestScore = score; best = entry; }
  }
  return bestScore >= threshold ? best : null;
}
