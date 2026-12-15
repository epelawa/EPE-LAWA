/**
 * Where the map assistant's visitor is, at the least precision that helps.
 * Safe for client and server. No coordinates are invented here: manual areas
 * are names only; GPS is rounded to ~110 m before it leaves the device.
 */

export type LocationSource = "gps" | "manual";
export type LocationContext = {
  source: LocationSource;
  /** Area name the visitor chose, or a short label for GPS ("Your current location"). */
  label: string;
  /** Always true for manual areas and coarsened GPS. */
  approximate: boolean;
  latitude?: number;
  longitude?: number;
  /** Which kind of area the label is, when it came from the list. */
  kind?: AreaKind;
  updatedAt: number;
};
export type AreaKind = "town" | "lga" | "state";
export type Area = { name: string; kind: AreaKind; context: string };

const EPE_DIVISION = "Epe Division, Lagos";
const LAGOS = "Lagos State";

/**
 * Towns and communities in Epe Division (the assistant's own area): Epe LGA with the
 * Eredo and Ikosi-Ejinrin LCDAs, and Ibeju-Lekki LGA with the Lekki LCDA. Names from
 * the Epe LGA ward list, Eredo LCDA's own towns page and OpenStreetMap.
 */
const EPE_TOWNS = [
  // Epe town and the Eredo side (north, towards Ijebu-Ode)
  "Epe", "Iraye", "Odomola", "Poka", "Noforija", "Eredo", "Odoragunsin", "Ibonwon", "Ilara", "Igbooye", "Imokun",
  "Odo-Egiri", "Odogbonle", "Igbodu", "Abalaye", "Mojoda", "Ise", "Abomiti",
  // Ikosi-Ejinrin and the west, towards Ikorodu
  "Ejinrin", "Ikosi", "Agbowa", "Agbowa-Ikosi", "Itoikin", "Orugbo", "Oriba", "Ladaba", "Ago-Owu", "Idotun", "Ita-Oko", "Temu", "Debojo",
  // Ibeju-Lekki and the Lekki LCDA (south, along the expressway and the coast)
  "Lakowe", "Awoyaya", "Abijo", "Eleko", "Akodo", "Bogije", "Ibeju", "Orimedu", "Idaso", "Magbon-Alade", "Igando-Oloja",
  "Arapagi", "Okunraye", "Iwerekun", "Siriwon", "Igbekodo", "Lekki Free Trade Zone",
  // Areas of Epe town, wards and communities from the Epe Division knowledge base (T143)
  "Itamarun", "Oke-Osho", "Araga", "Ayetoro", "Lagbade", "Popo-Oba", "Oke-Balogun", "Ajaganabe", "Etita", "Ebode",
  "Ketu-Ereyun", "Ebute-Afuye", "Museyo", "Odo-Ayandelu", "Ota-Ikosi", "Okun-Ajah", "Okun-Mopo", "Lekki Town",
  // Settlements from the Epe Division knowledge bank directory (142 places, four traditional districts)
  "Aba Apawa", "Aba Ilaje", "Aba Onigbagbo", "Aba Titun", "Aba-onikin", "Abakeji", "Abejoye", "Aboreji", "Abosioto", "Afero",
  "Agbole", "Agidi", "Apala", "Apawa", "Araromi", "Bodun", "Emina", "Enuto", "Ere-Ise", "Erepoto", "Fawosedi", "Ibon",
  "Idi Afon", "Idogun", "Idomu", "Igbo Apawa", "Igbo-Lomi", "Ijayo", "Ikeran", "Ilege", "Ilogun", "Imausa", "Imo San", "Imoba",
  "Imuogo", "Ipesu", "Iraye Oke", "Isan", "Ito Omu", "Ito Osun", "Iwaye", "Jaguna", "Lamija", "Luboye", "Lumofin",
  "Mafogunde Kekere", "Mafogunde Nla", "Mayunre", "Meki", "Mobido", "Moyopa", "Mudana", "Oba-Oyinbo", "Obada", "Ofin", "Ogbun",
  "Oguntedo", "Ojuolokun", "Oke-Odo", "Oko Abe", "Oko Orisa", "Okun Lape", "Olorunsogo", "Omu", "Orafa", "Oregun", "Orepete",
  "Ori-Ita", "Orisawasawa", "Orita-Bodun", "Oropo", "Owode Ise", "Sabi", "Saga", "Take", "Take Nla", "Tewon", "Tiye", "Yegunda",
  "Imare", "Ladekin", "Ladugbo", "Mafo", "Mutaku", "Ologogoro", "Orugba", "Seidu", "Sekungba", "Shala", "Ajegbende", "Dagbayan",
  "Ese Ebute", "Igbonla", "Imeru", "Imope", "Odo Noforija", "Odogbawojo", "Odoragunsen", "Origanrigan", "Orita Eri",
  "Talara Oke", "Ajebo", "Egun", "Ideno", "Iganke", "Igbein", "Ikosi Beach", "Imoru",
  // Areas, junctions and landmarks people give as "where I am" in Epe town and along the
  // expressway, from the Map AI knowledge base (lib/epe-knowledge.ts, source-backed)
  "Lagos Road", "Popo-Obadore", "Ajegunle", "Ogunmodi", "Epe T-Junction", "Epe Roundabout", "Ayetoro Roundabout", "Central Mosque Junction",
  "Epe Marina", "Oluwo Fish Market", "Sandfill Bus Stop", "Michael Otedola Housing Estate", "LASUED", "LASU Epe campus", "YABATECH Epe campus",
  "Orugbo-Ido", "Eleko Junction", "Abule Panshire", "Pan-Atlantic University",
];

/** Lagos State's 20 local government areas. */
const LAGOS_LGAS = [
  "Agege", "Ajeromi-Ifelodun", "Alimosho", "Amuwo-Odofin", "Apapa", "Badagry", "Epe", "Eti-Osa", "Ibeju-Lekki", "Ifako-Ijaiye",
  "Ikeja", "Ikorodu", "Kosofe", "Lagos Island", "Lagos Mainland", "Mushin", "Ojo", "Oshodi-Isolo", "Shomolu", "Surulere",
];

/** Well-known Lagos districts people travel to Epe from. */
const LAGOS_DISTRICTS = ["Ajah", "Sangotedo", "Lekki Phase 1", "Victoria Island", "Ikoyi", "Yaba", "Obalende", "Oshodi", "Ojota", "Maryland", "Berger", "Mile 12", "Ketu", "CMS"];

const STATES = [
  "Abia", "Adamawa", "Akwa Ibom", "Anambra", "Bauchi", "Bayelsa", "Benue", "Borno", "Cross River", "Delta", "Ebonyi", "Edo", "Ekiti",
  "Enugu", "FCT Abuja", "Gombe", "Imo", "Jigawa", "Kaduna", "Kano", "Katsina", "Kebbi", "Kogi", "Kwara", "Lagos", "Nasarawa", "Niger",
  "Ogun", "Ondo", "Osun", "Oyo", "Plateau", "Rivers", "Sokoto", "Taraba", "Yobe", "Zamfara",
];

export const AREAS: readonly Area[] = [
  ...EPE_TOWNS.map((name) => ({ name, kind: "town" as const, context: EPE_DIVISION })),
  ...LAGOS_LGAS.map((name) => ({ name: `${name} LGA`, kind: "lga" as const, context: LAGOS })),
  ...LAGOS_DISTRICTS.map((name) => ({ name, kind: "town" as const, context: LAGOS })),
  ...STATES.map((name) => ({ name: name === "FCT Abuja" ? name : `${name} State`, kind: "state" as const, context: "Nigeria" })),
];

function fold(text: string): string {
  return text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

/** Prefix matches first, then word and substring matches; Epe Division towns win ties. */
export function searchAreas(query: string, limit = 8): Area[] {
  const q = fold(query);
  if (!q) return AREAS.filter((area) => area.context === EPE_DIVISION).slice(0, limit);
  const scored: { area: Area; score: number }[] = [];
  for (const area of AREAS) {
    const name = fold(area.name);
    let score = -1;
    if (name === q) score = 0;
    else if (name.startsWith(q)) score = 1;
    else if (name.split(" ").some((word) => word.startsWith(q))) score = 2;
    else if (name.includes(q)) score = 3;
    if (score < 0) continue;
    if (area.context === EPE_DIVISION) score -= 0.5;
    scored.push({ area, score });
  }
  // Nothing spelt that way: offer names that sound the same ("Agbowah", "Itamaru", "Ibowon").
  if (!scored.length && q.replace(/ /g, "").length >= 4) {
    for (const area of AREAS) {
      const name = fold(area.name).replace(/ (lga|state)$/, "");
      if (soundsLike(q, name) || name.split(" ").some((word) => soundsLike(q, word))) scored.push({ area, score: area.context === EPE_DIVISION ? 4 : 5 });
    }
  }
  return scored.sort((a, b) => a.score - b.score || a.area.name.localeCompare(b.area.name)).slice(0, limit).map((entry) => entry.area);
}

/** Same spelling rules as the Map AI (lib/place-spelling): sound key, then one or two slips. */
function soundKey(text: string): string {
  return text.replace(/[^a-z]/g, "").replace(/ph/g, "f").replace(/ck/g, "k").replace(/c/g, "k").replace(/sh/g, "s").replace(/h/g, "")
    .replace(/y/g, "i").replace(/n(?=[^aeiou])/g, "").replace(/n$/, "").replace(/(.)\1+/g, "$1");
}

function slips(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const row = [i];
    for (let j = 1; j <= b.length; j += 1) row.push(Math.min(prev[j]! + 1, row[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1)));
    if (Math.min(...row) > max) return max + 1;
    prev = row;
  }
  return prev[b.length]!;
}

function soundsLike(typed: string, name: string): boolean {
  const a = typed.replace(/ /g, ""), b = name.replace(/ /g, "");
  if (b.length < 4 || a[0] !== b[0]) return false;
  if (soundKey(a) === soundKey(b)) return true;
  const max = Math.min(a.length, b.length) >= 9 ? 2 : 1;
  return Math.min(a.length, b.length) >= 5 && slips(a, b, max) <= max;
}

export function findArea(name: string): Area | null {
  const q = fold(name);
  return AREAS.find((area) => fold(area.name) === q) ?? null;
}

/** ~110 m: enough for "nearest bus stop", not enough to pinpoint a house. */
export function coarse(value: number): number {
  return Math.round(value * 1000) / 1000;
}

/** ~11 m: the phone app's position (owner brief: directions from where I really am). */
export function precise(value: number): number {
  return Math.round(value * 10000) / 10000;
}

/** Questions whose answer depends on where the visitor is now. */
export function needsLocation(question: string): boolean {
  const text = question.toLowerCase();
  if (/\bfrom\s+[a-z]/i.test(text) && !/\bfrom\s+(here|my location|where i am)\b/.test(text)) return false;
  return /\b(near me|nearby|nearest|closest|around me|around here|from here|where i am|my location|how (do|can) i (get|go|reach)|how far|directions? to|route to|take me to|get to|go to|bus to|cab to|okada to|keke to|wetin be the way|how i fit reach)\b/.test(text);
}

export const LOCATION_QUESTION = "Which area are you currently in?";

/** Server-side check of what the browser sent. Unknown shapes are dropped. */
export function parseLocationContext(value: unknown): LocationContext | null {
  const record = value && typeof value === "object" ? (value as Record<string, unknown>) : null;
  if (!record) return null;
  const source = record.source === "gps" || record.source === "manual" ? record.source : null;
  if (!source) return null;
  if (source === "manual") {
    const area = typeof record.label === "string" ? findArea(record.label.slice(0, 80)) : null;
    if (!area) return null;
    return { source, label: area.name, kind: area.kind, approximate: true, updatedAt: Date.now() };
  }
  const latitude = Number(record.latitude), longitude = Number(record.longitude);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null;
  if (Math.abs(latitude) < 0.01 && Math.abs(longitude) < 0.01) return null;
  // The app sends ~11 m, the website ~110 m; nothing finer than ~11 m is ever kept.
  return { source, label: "Current location", approximate: true, latitude: precise(latitude), longitude: precise(longitude), updatedAt: Date.now() };
}

/** What the model is told about the visitor's position (no more than it needs). */
export function describeLocationForModel(location: LocationContext, inside: boolean | null): Record<string, unknown> {
  if (location.source === "manual") {
    const area = findArea(location.label);
    return { area: location.label, area_type: area?.kind ?? "area", region: area?.context ?? "", source: "typed by the visitor", approximate: true, note: "start directions from this area; ask for a landmark if you need more precision" };
  }
  return {
    latitude: location.latitude, longitude: location.longitude, source: "the visitor's phone (GPS, Wi-Fi and mobile signal; within about 10-100 m)", approximate: true,
    note: `${inside === null ? "" : inside ? "inside" : "outside"} Epe Division; give directions from here when asked how to get somewhere`.trim(),
  };
}

/**
 * Where the visitor wants to go (owner brief, turn 101: "My location" plus a
 * destination picker). A destination is a place name the visitor picked or
 * typed, optionally with the point of a pin they chose. Journeys may start
 * outside Epe Division but always end inside it, so a destination point outside
 * the division is dropped (the name is still used).
 */
export type DestinationContext = {
  /** "area": an Epe Division town; "place": a place from an answer, the directory or typed. */
  kind: "area" | "place";
  label: string;
  latitude?: number;
  longitude?: number;
};

const DESTINATION_UNSAFE = /\d{6,}|@|https?:|www\.|[<>{}]/i;

/** Server-side check of the destination the device sent. Unknown shapes are dropped. */
export function parseDestination(value: unknown, inside: (lat: number, lon: number) => boolean): DestinationContext | null {
  const record = value && typeof value === "object" ? (value as Record<string, unknown>) : null;
  if (!record || typeof record.label !== "string") return null;
  const label = record.label.replace(/\s+/g, " ").trim().slice(0, 80);
  if (label.length < 2 || DESTINATION_UNSAFE.test(label)) return null;
  const kind = record.kind === "area" ? "area" : "place";
  const latitude = Number(record.latitude), longitude = Number(record.longitude);
  const point = record.latitude !== undefined && record.longitude !== undefined && inside(latitude, longitude)
    ? { latitude: Math.round(latitude * 100_000) / 100_000, longitude: Math.round(longitude * 100_000) / 100_000 }
    : {};
  return { kind, label, ...point };
}

/** What the model is told about the chosen destination. */
export function describeDestinationForModel(destination: DestinationContext): Record<string, unknown> {
  return {
    place: destination.label,
    type: destination.kind === "area" ? "town or area in Epe Division" : "place",
    ...(typeof destination.latitude === "number" ? { pinned_on_map: true } : {}),
    note: "the visitor picked this destination; answer about it and the way there",
  };
}

/**
 * Both ends of the journey are known: the model must give the way from one to
 * the other at once (owner brief: never ask where I am coming from when the
 * app already sent my position and the place I picked on the map).
 */
export function describeJourneyForModel(location: LocationContext, destination: DestinationContext): Record<string, unknown> {
  const both = typeof location.latitude === "number" && typeof location.longitude === "number"
    && typeof destination.latitude === "number" && typeof destination.longitude === "number";
  const km = both ? straightLineKm(location.latitude!, location.longitude!, destination.latitude!, destination.longitude!) : null;
  return {
    from: location.source === "manual" ? location.label : "USER_LOCATION (the visitor's position)",
    to: destination.label,
    ...(km !== null ? { straight_line_km: Math.round(km * 10) / 10 } : {}),
    instruction: "Give directions from the start to the destination now, with travel options. Do not ask where the visitor is or where they are coming from.",
  };
}

/** A reply that asks for the starting point (used to refuse it when the start is already known). */
export function asksForStart(answer: string): boolean {
  const text = answer.toLowerCase();
  return text.includes(LOCATION_QUESTION.toLowerCase())
    || /are you looking for directions within\b/.test(text)
    || /travel+ing to [^?.]{1,60} from another location/.test(text)
    || /where (are|will) you (be )?(coming|travel+ing|starting|leaving) from/.test(text)
    || /which (area|town|place) are you (currently )?(in|at|coming from)\b/.test(text);
}

function straightLineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const rad = (value: number) => (value * Math.PI) / 180;
  const h = Math.sin(rad(lat2 - lat1) / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lon2 - lon1) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}
