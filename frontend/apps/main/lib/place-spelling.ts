/**
 * Misspelt place names (owner brief T145: "the AI should recognise incorrect
 * spellings"). People type Yoruba names the way they say them — Agbowah,
 * Itamaru, Ejirin, Noforja, Odomola, Ibowon — and voice typing splits or joins
 * words ("ita marun", "odo mola"). This module decides when a word or a run of
 * up to three words is a close-enough spelling of a known name:
 *
 * - spacing, hyphens, accents and case never matter ("Odo-Mola" = "odomola");
 * - one slip in a 5–8 letter name, two in a longer one (a swapped pair of
 *   letters counts as one slip);
 * - or the same sound key: h after a vowel, doubled letters, sh/s, ph/f, ck/k,
 *   y/i and the nasal n before a consonant or at the end are ignored, so
 *   "Agbowah", "Itamaru" and "Ejirin" sound like Agbowa, Itamarun and Ejinrin.
 *
 * Everyday words never count as misspelt places ("where", "market", "please").
 * Pure functions, no imports: shared by the server, the website and tests.
 */

/** Lower case, no accents, letters and digits only, no spaces. */
export function squashName(text: string): string {
  return text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "");
}

/** How a name sounds, roughly: the spelling differences people make most. */
export function soundKey(text: string): string {
  let s = squashName(text).replace(/[0-9]/g, "");
  s = s.replace(/ph/g, "f").replace(/ck/g, "k").replace(/q/g, "k").replace(/x/g, "ks").replace(/c/g, "k").replace(/z/g, "s");
  s = s.replace(/sh/g, "s").replace(/h/g, "").replace(/y/g, "i");
  // The nasal n (Ejinrin / Ejirin, Itamarun / Itamaru, Orungbo / Orugbo).
  s = s.replace(/n(?=[^aeiou])/g, "").replace(/n$/, "");
  return s.replace(/(.)\1+/g, "$1");
}

/** Edit distance with swapped neighbours counted once; stops early past `max`. */
export function editDistance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let before: number[] = [];
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const row = [i];
    let best = i;
    for (let j = 1; j <= b.length; j += 1) {
      let value = Math.min(prev[j]! + 1, row[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) value = Math.min(value, before[j - 2]! + 1);
      row.push(value);
      best = Math.min(best, value);
    }
    if (best > max) return max + 1;
    before = prev;
    prev = row;
  }
  return prev[b.length]!;
}

/**
 * Words people use around place names that must never be read as a misspelt
 * place. Kept broad on purpose: a missed misspelling costs a short question, a
 * false match sends someone to the wrong village.
 */
export const EVERYDAY = new Set((
  "where what which when whose how near nearest around about there their these those from with into onto this that then than them they " +
  "market markets junction road roads street streets hospital hospitals police station stations school schools church churches mosque mosques " +
  "bank banks garage motor park parks estate estates village villages community communities town towns city area areas place places " +
  "direction directions going travel travelling route routes local government office offices secretariat lagos ogun state division " +
  "please thanks thank today tomorrow morning evening night price prices fare fares taxi okada keke danfo boat boats buses would could should " +
  "might closest close nearby find show tell going coming leave leaving reach reaching distance minutes hours later early open opening closed " +
  "best cheap cheapest quick quickest fast faster fastest shortest longest safe safest people person someone anyone everyone want wants need " +
  "needs help looking searching visit visiting stay staying hotel hotels restaurant restaurant food buy selling sell beach beaches lagoon river " +
  "island bridge express expressway highway centre center clinic pharmacy chemist filling petrol fuel ticket tickets driver drivers walk walking " +
  "drive driving miles metres meters kilometres kilometers inside outside behind beside between front back right left straight after before " +
  "other another again first second third water light power phone number address where's what's wetin dey abeg wahala sabi oga madam " +
  "festival event events party wedding funeral service services emergency doctor nurse fire brigade army navy court prison post " +
  "university college polytechnic campus student students teacher library stadium field football airport port seaport terminal " +
  "shopping mall shop shops store stores supermarket bakery salon barber tailor mechanic vulcaniser plumber electrician lawyer"
).split(" "));

/** Little words that end a multi-word name check ("to", "the", "is"…). */
const JOINERS = new Set("a an and are as at be by can do does for from get go i in is it its me my of on or the to you your via".split(" "));

/** True when `said` is a close spelling of `name` (exact matches are found elsewhere). */
export function closeSpelling(said: string, name: string): boolean {
  const a = squashName(said), b = squashName(name);
  return closeKeys(a, soundKey(a), b, soundKey(b));
}

/** closeSpelling on names already squashed and sound-keyed (for indexes). */
export function closeKeys(a: string, ka: string, b: string, kb: string): boolean {
  if (!a || !b || a === b) return false;
  if (a.length < 5 || b.length < 5) return false;
  if (EVERYDAY.has(a) || /^[0-9]/.test(a)) return false;
  // Never a different first letter on a short name ("Temu" / "Lemu" are different places).
  if (a[0] !== b[0] && Math.min(a.length, b.length) < 7) return false;
  const max = Math.min(a.length, b.length) >= 9 ? 2 : 1;
  if (editDistance(a, b, max) <= max) return true;
  if (ka.length >= 4 && ka === kb) return true;
  return Math.min(ka.length, kb.length) >= 7 && editDistance(ka, kb, 1) <= 1;
}

export type Gram = { text: string; words: string[]; start: number };

/** Runs of one to three words that could be a place name the visitor typed. */
export function nameGrams(plainWords: readonly string[], maxWords = 3): Gram[] {
  const grams: Gram[] = [];
  for (let size = maxWords; size >= 1; size -= 1) {
    for (let start = 0; start + size <= plainWords.length; start += 1) {
      const words = plainWords.slice(start, start + size);
      // A name may hold an everyday word ("Epe General Hospital"), never only everyday words or a joiner.
      if (size > 1 && (words.some((word) => JOINERS.has(word)) || words.every((word) => EVERYDAY.has(word)))) continue;
      grams.push({ text: words.join(" "), words, start });
    }
  }
  return grams;
}
