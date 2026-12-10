/**
 * Epe Division area list for the mobile app — copied from the website's
 * public map-location module (frontend/apps/main/lib/map-location.ts) so the
 * manual location picker offers exactly the same areas. Keep in sync: the
 * source pins compare the two files. Area names only leave the device; GPS
 * is rounded to ~11 m (precise()) before anything is sent.
 */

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
  return scored.sort((a, b) => a.score - b.score || a.area.name.localeCompare(b.area.name)).slice(0, limit).map((entry) => entry.area);
}

export function findArea(name: string): Area | null {
  const q = fold(name);
  return AREAS.find((area) => fold(area.name) === q) ?? null;
}

/** ~110 m: enough for "nearest bus stop", not enough to pinpoint a house. */
export function coarse(value: number): number {
  return Math.round(value * 1000) / 1000;
}

/** ~11 m: the phone's position for directions, exactly like the server keeps it. */
export function precise(value: number): number {
  return Math.round(value * 10000) / 10000;
}
