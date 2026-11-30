/**
 * Local names, spellings and slang for places in Epe Division, plus light
 * Yoruba and Nigerian Pidgin understanding for the map assistant. Shared by the
 * server (search and prompts) and the browser (offline answer matching), so it
 * must stay free of server-only imports.
 *
 * The list is deliberately short and conservative: only names EPE LAWA is sure
 * about. Anything else the assistant learns comes from reviewed map knowledge.
 */

export type PlaceAlias = { canonical: string; aliases: readonly string[] };
export type AssistantLanguage = "en" | "pcm" | "yo";

export const EPE_PLACE_ALIASES: readonly PlaceAlias[] = [
  { canonical: "Oluwo Market, Epe", aliases: ["oluwo", "oluwo market", "oja oluwo", "oluwo fish market"] },
  { canonical: "Epe Fish Market", aliases: ["fish market", "oja eja", "epe fish"] },
  { canonical: "Ejinrin", aliases: ["ejinrin", "ejirin", "ejirin market", "oja ejinrin", "ejinrin market"] },
  { canonical: "Ikosi-Ejinrin", aliases: ["ikosi", "ikosi ejinrin", "ikosi ejirin"] },
  { canonical: "Itoikin", aliases: ["itoikin", "itokin", "itoiki"] },
  { canonical: "Agbowa", aliases: ["agbowa"] },
  { canonical: "Noforija", aliases: ["noforija"] },
  { canonical: "Poka, Epe", aliases: ["poka"] },
  { canonical: "Odomola", aliases: ["odomola"] },
  { canonical: "Eredo", aliases: ["eredo"] },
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
  if (YORUBA_LETTERS.test(text)) return "yo";
  const plain = plainText(text);
  if (YORUBA.test(plain)) return "yo";
  if (PIDGIN.test(plain)) return "pcm";
  return "en";
}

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
  return found.slice(0, 6);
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

/** A stable key for "the same question", used to count and cache popular routes. */
export function questionKey(text: string): string {
  return searchText(text)
    .split(" ")
    .filter((word) => word && !FILLER.has(word))
    .join(" ")
    .slice(0, 160);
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
