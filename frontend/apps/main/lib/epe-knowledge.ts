/**
 * EPE LAWA's place-and-route knowledge base for Epe Division (owner brief, T143):
 * the two research files the owner supplied, turned into data the Map AI reads
 * with every question. It is a place-and-relationship guide, NOT a live map:
 * routes, distances and times still come from map data, and pins come only from
 * verified records or OpenStreetMap (never from this file or the model).
 *
 * Confidence tags, kept from the research:
 *   [S] backed by a published source (Wikipedia, state road lists, ward lists,
 *       Estate Intel, LASEPA, Tribune, Vanguard, Channels, BusinessDay and others)
 *       — the assistant may state it;
 *   [V] lower confidence — the assistant says "reportedly" / "check the map".
 *
 * Deliberately absent (the research found no reliable public source): street
 * lists for Noforija, Imokun, Ilara, Mojoda, Itoikin, Ejinrin and Poka,
 * house-level addresses, and coordinates for most villages. Nothing is invented.
 *
 * No server-only imports: pure data plus matching, testable in Node.
 */
import { plainText } from "./map-aliases";
import { closeKeys, nameGrams, soundKey } from "./place-spelling";

export type Confidence = "S" | "V";
export type PlaceKind = "town" | "ward" | "area" | "landmark" | "road" | "junction" | "water" | "institution" | "market" | "project";
export type KnowledgePlace = {
  name: string;
  /** Other spellings and what people call it (matched as whole words, accents ignored). */
  aliases?: readonly string[];
  /** Council or area it belongs to. */
  area: string;
  kind: PlaceKind;
  c: Confidence;
  facts: readonly string[];
  /** Names it is next to or on the way to (from the research). */
  near?: readonly string[];
  /** A look-alike name the assistant must not confuse it with. */
  trap?: string;
};

const EPE = "Epe LGA";
const IBL = "Ibeju-Lekki LGA";

/** The 19 ward names of Epe LGA in an older list [S: Legit.ng ward list]; many are still used as community names. */
export const EPE_LGA_WARDS = [
  "Abomiti", "Agbowa", "Agbowa-Ikosi", "Ago-Owu", "Ajaganabe", "Ejirin", "Etita/Ebode", "Ibonwon", "Ilara", "Ise/Igbogun",
  "Itoikin", "Lagbade", "Odomola", "Odoragunsin", "Oke-Balogun", "Oriba/Ladaba", "Orugbo", "Poka", "Popo-Oba",
] as const;

/** The 11 ward names of Ibeju-Lekki LGA in an older list [S: Legit.ng ward list]. */
export const IBEJU_LEKKI_WARDS = [
  "Orimedu I", "Orimedu II", "Orimedu III", "Ibeju I", "Ibeju II", "Iwerekun I", "Iwerekun II", "Lekki I", "Lekki II",
  "Siriwon/Igbekodo I", "Siriwon/Igbekodo II",
] as const;

/** Current electoral wards from LASIEC, the Lagos electoral body (owner's knowledge bank, S4) — preferred for official questions. */
export const LASIEC_WARDS = {
  epe: ["Poka", "Epe", "Popo-Obadore", "Odo-Egiri", "Lagos Road", "Epe II", "Ajegunle", "Itoikin", "Ogunmodi", "Ilara"],
  epeEast: ["Odo-Egiri", "Ilara", "Ogunmodi", "Itoikin", "Ajegunle"],
  epeWest: ["Popo-Obadore", "Lagos Road", "Poka", "Epe", "Epe II"],
  ibejuLekki: ["Akodo", "Eleko", "Lakowe", "Ajah", "Ibeju", "Okun Ajah", "Abule Panshire", "Ibeju II", "Lakowe II", "Ajah II"],
} as const;

/** Always sent: how the division fits together and how to get around it. */
export const EPE_CORE_FACTS: readonly string[] = [
  "Lagos State has five divisions: Ikeja, Ikorodu, Epe, Badagry, Lagos Island [S]. Epe Division = Epe LGA + Ibeju-Lekki LGA; Epe town is the divisional headquarters [S].",
  "Epe town, Epe LGA and Epe Division are different things: Epe town is the headquarters; Epe LGA is the council area with many towns and villages; Epe Division is the wider historical area (Epe LGA plus Ibeju-Lekki LGA). Ibeju-Lekki is a separate LGA: never say its places are in Epe LGA [S].",
  "Epe LGA: seat at Itamarun, Epe [S] (street address not verified); about 965 km² [S]; known for fishing, farming and trading, the 'fish basket of Lagos State' [S]. A published directory lists 142 settlements in four traditional districts: Epe, Ejinrin, Eredo, Agbowa (not wards or LCDAs) [S]. Postal codes: 106101 Epe town, 106102–106104 outlying areas [S].",
  `Current electoral wards (LASIEC) — Epe LGA: ${LASIEC_WARDS.epe.join(", ")}; Epe East LCDA: ${LASIEC_WARDS.epeEast.join(", ")}; Epe West LCDA: ${LASIEC_WARDS.epeWest.join(", ")}; Ibeju-Lekki LGA: ${LASIEC_WARDS.ibejuLekki.join(", ")} [S]. Other sources name the LCDAs Eredo and Ikosi-Ejinrin [V]. Older ward names, still used for communities — Epe: ${EPE_LGA_WARDS.join(", ")}; Ibeju-Lekki: ${IBEJU_LEKKI_WARDS.join(", ")} [S]. Ibeju-Lekki headquarters at Akodo [V].`,
  "Epe town is on the north side of the Lekki Lagoon [S]; postal code 106101 [S]; a range of hills divides the town in two [S]. Nickname Epe Alaro; Oloja of Epe, with Eko Epe and Ijebu Epe communities each having a monarch [S].",
  "Two main road links to Lagos: the Lekki side (Lekki–Epe Expressway, south of the lagoon) and the Ikorodu side (Ikorodu–Itoikin–Epe, north) [S]. The Epe–Ikorodu road is the shortest link to Ikorodu but was reported in poor condition (2023, 2026) [S].",
  "Lekki–Epe corridor, roughly west to east: Lekki Toll Gate, Ajah, Sangotedo (Eti-Osa LGA), Awoyaya, Abijo, Lakowe, Bogije, Eleko Junction, Akodo, then Epe T-Junction [V order]. The six-lane 18.7 km road runs Eleko Junction to Epe T-Junction [S].",
  "Epe–Ijebu-Ode road: Oke-Osho, Temu, Odomola, Mojoda (the Lagos/Ogun boundary), then Ijebu-Ode [S]; Poka and Ibonwon are on this road [S]. Oke-Osho–Araga–Poka is the shortcut from the Ajah and Ikorodu axes to the Ijebu-Ode road [S].",
  "Ketu-Ereyun (\"Ketu\" in Epe, not Ketu in Lagos Mainland) is the junction joining Epe, Ejinrin and Itoikin [S]. State roads: Ketu Roundabout–Epe, Ketu–Itoikin, Ketu–Ejinrin, Omu-Ijebu–Ketu, Agbowa–Ikosi, Orungbo–Ido, Agbowa–Itoikin, Ikorodu–Itoikin [S].",
  "Landmarks to use in directions: the giant Fish sculpture at the Epe entrance junction from the Lekki–Epe Expressway (Epe T-Junction), Epe Roundabout, Epe Marina, Oluwo Fish Market, Sandfill Bus Stop, Eleko Junction, Pan-Atlantic University, Lekki Free Zone [S].",
  "Riverine communities (Oriba, Ebute-Afuye, Odo-Noforija and others) rely on fishing and boats [S]; boat schedules are informal [V]. Low-lying roads flood in the rainy season, about April–October [V].",
  "Coastal Highway (Lagos–Calabar, about 700 km): a 30 km stretch of Section 1 was opened temporarily and Lekki–Epe residents use it to save time [S]; Lekki–Epe roadworks push traffic onto it [S]. The 25 km 7th Axial Road (Lekki Port Access Road) will link Lekki Deep Sea Port to Epe and Ijebu-Ode [S]. Road status changes: never say a road is open, closed or good without live data.",
];

export const EPE_PLACES: readonly KnowledgePlace[] = [
  // ---- Epe town: areas, offices, streets and junctions ----
  { name: "Epe town", aliases: ["epe", "epe town", "epe alaro", "igbo obo"], area: EPE, kind: "town", c: "S",
    facts: ["Divisional headquarters and main commercial centre; north side of the Lekki Lagoon [S].", "Earlier called Igbo Obo, \"forest of monkeys\"; also glossed \"forest of black ants\" [S, conflicting traditions].", "Key spots: Fish sculpture/T-Junction, Epe Roundabout, Epe Marina, Oluwo Fish Market, LG Secretariat at Itamarun, General Hospital area [V for exact spots]."],
    trap: "\"Epe\" can mean the town, the LGA or the division." },
  { name: "Itamarun", aliases: ["itamarun", "ita marun", "ita-marun"], area: EPE, kind: "area", c: "S",
    facts: ["An area of Epe town; Epe LGA's seat (the Local Government Secretariat) is described as Itamarun, Epe [S]."], near: ["Epe Local Government Secretariat"] },
  { name: "Epe Local Government Secretariat", aliases: ["epe local government", "epe local govt", "epe lg", "epe lga", "epe lga secretariat", "local government secretariat", "lg secretariat", "council secretariat", "epe council", "local government office", "epe secretariat"], area: EPE, kind: "institution", c: "S",
    facts: ["Seat of Epe Local Government, at Itamarun, Epe [S]. People asking for \"Epe local government\" usually mean this secretariat; give directions to it.", "Its exact street address and entrance point are not verified [S]: never make one up; guide to Itamarun in Epe town and point to the map pin for the last part."], near: ["Itamarun", "Epe town"] },
  { name: "Oke-Osho", aliases: ["oke osho", "oke-osho", "okeosho"], area: EPE, kind: "area", c: "S",
    facts: ["Area of Epe town (Lagos Road / T-Junction side) and the start of the Oke-Osho–Araga–Poka link road and the Epe–Ijebu-Ode road works [S]."], near: ["Araga", "Temu", "Epe T-Junction"] },
  { name: "Epe T-Junction", aliases: ["t junction", "t-junction", "epe t junction", "tjunction", "fish junction", "giant fish", "fish statue", "fish sculpture"], area: EPE, kind: "junction", c: "S",
    facts: ["Where the Lekki–Epe Expressway ends [S]; the giant fish sculpture stands at this entrance junction [S]."], near: ["Oke-Osho", "Lagos Road"] },
  { name: "Epe Roundabout", aliases: ["epe roundabout", "roundabout"], area: EPE, kind: "junction", c: "S", facts: ["Central junction of Epe town, with Epe Express Road the main road through town [S]."] },
  { name: "Ayetoro Roundabout", aliases: ["ayetoro", "ayetoro road", "ayetoro roundabout"], area: EPE, kind: "junction", c: "S",
    facts: ["Ayetoro Road and Roundabout are in Epe town [S]; the Ajagannabe–Ayetoro link road was reported dilapidated in September 2026 [S]."], near: ["Ajaganabe"] },
  { name: "Central Mosque Junction", aliases: ["central mosque", "central mosque junction", "orita marun"], area: EPE, kind: "junction", c: "S", facts: ["Central Mosque Junction and Orita Marun Stream are in Epe town [S]."] },
  { name: "Epe Marina", aliases: ["marina", "epe marina", "marina road", "recreation centre", "epe jetty", "jetty"], area: EPE, kind: "landmark", c: "S",
    facts: ["Waterfront with boat activity on the lagoon and the Recreation Centre, Epe Marina [S]; Marina Road is in Epe town [S]."] },
  { name: "Epe town streets", aliases: ["hospital road", "femi agbalajobi", "kasali oluwa", "ekundayo street", "ota road", "olofin road", "lagos road", "hassan abeni sokoto", "odumeru road", "epe township road", "epe express road"], area: EPE, kind: "road", c: "S",
    facts: ["Named roads in Epe town: Lagos Road (Oke-Osho/T-Junction), Marina Road, Hospital Road, Femi Agbalajobi Road, Kasali Oluwa Street, Ekundayo Street, Ota Road, Olofin Road, Hassan Abeni Sokoto Street, Epe Township Road, Odumeru Road, Epe Express Road [S]; exact positions: check the map [V]."] },
  { name: "Michael Otedola Housing Estate", aliases: ["otedola estate", "michael otedola estate", "lsdpc estate epe"], area: EPE, kind: "landmark", c: "S", facts: ["LSDPC estate in Epe, 362 units, completed 2010 [S]."] },
  { name: "Oluwo Fish Market", aliases: ["oluwo", "oluwo market", "oluwo fish market", "oja oluwo"], area: EPE, kind: "market", c: "S", facts: ["The largest fish market in Lagos State, in Epe [S]."] },
  { name: "Ebute-Afuye", aliases: ["ebute afuye", "ebute-afuye", "afuye"], area: EPE, kind: "area", c: "S", facts: ["Fish-processing cluster in Epe; a riverine community [S]."] },
  { name: "Murtala Mohammed Botanical Garden", aliases: ["botanical garden", "murtala mohammed botanical garden"], area: EPE, kind: "landmark", c: "S", facts: ["Botanical garden in Epe [S]."] },
  { name: "LASU Epe campus", aliases: ["lasu", "lasu epe", "lagos state university epe"], area: EPE, kind: "institution", c: "S", facts: ["Lagos State University has an Epe campus [S]."] },
  { name: "YABATECH Epe campus", aliases: ["yabatech", "yaba college", "yabatech epe"], area: EPE, kind: "institution", c: "S", facts: ["Yaba College of Technology has an Epe campus [S]."] },

  // ---- Epe LGA towns and wards ----
  { name: "Odo-Noforija", aliases: ["noforija", "naforija", "norforija", "odo noforija", "odo-noforija"], area: EPE, kind: "town", c: "S",
    facts: ["Small fishing community in Epe LGA (about 6.63 N, 3.985 E) [S]; Eredo traditional district [S]; ruler: the Aladeshonyin of Odo-Noforija [S].", "Hosts Lagos State University of Education (LASUED, formerly Michael Otedola College of Primary Education, MOCPED) [S].", "A map site lists nearby: Procare Hospital, Atlantic Hall, Ten X City Estate, Ontario by Dukia Afrika, SEED Estate and a toll gate, near Poka and Eredo [V].", "INEC 2015 polling units for Noforija primary school sit under Poka Registration Area [S].", "No street list exists publicly: never give street-level directions inside it."],
    near: ["Imokun", "Poka", "Eredo"], trap: "Noforija, Naforija, Norforija and Odo-Noforija are one place; the directory also has a separate \"Naforija\" in Epe District that may be the same." },
  { name: "LASUED (formerly MOCPED)", aliases: ["lasued", "mocped", "michael otedola college", "lagos state university of education"], area: EPE, kind: "institution", c: "S", facts: ["Lagos State University of Education, formerly Michael Otedola College of Primary Education, at Noforija, Epe [S]."], near: ["Odo-Noforija"] },
  { name: "Imokun", aliases: ["imokun", "shiraye"], area: EPE, kind: "town", c: "S", facts: ["Neighbouring community of Odo-Noforija, also called Shiraye [S]; Eredo traditional district [S].", "INEC's 2015 directory lists Imokun Town Hall under Poka Registration Area [S]; another list has a polling unit in front of No. 2 Itunkeji Street, Imokun [V]. These are electoral reference points, not a street directory: no other street-level data."], near: ["Odo-Noforija", "Poka"] },
  { name: "Poka", aliases: ["poka", "atlantic hall"], area: EPE, kind: "town", c: "S",
    facts: ["Town on the Epe–Ijebu-Ode road; hosts Atlantic Hall school [S]. Name linked to the hunter Uraka and his popoka stick [S]. End of the Oke-Osho–Araga–Poka shortcut [S]."], near: ["Araga", "Oke-Osho"] },
  { name: "Araga", aliases: ["araga"], area: EPE, kind: "town", c: "S", facts: ["Community on the Oke-Osho to Poka link road [S]."], near: ["Oke-Osho", "Poka"] },
  { name: "Temu", aliases: ["temu"], area: EPE, kind: "town", c: "S", facts: ["Community on the Epe–Ijebu-Ode road, between Oke-Osho and Odomola [S]."], near: ["Oke-Osho", "Odomola"] },
  { name: "Odomola", aliases: ["odomola", "odo mola", "odo-mola"], area: EPE, kind: "ward", c: "S", facts: ["Ward and town between Temu and Mojoda on the Epe–Ijebu-Ode road [S].", "In the Epe traditional district of Epe LGA (directory listing; confirmed by EPE LAWA) [S]."], near: ["Temu", "Mojoda"] },
  { name: "Mojoda", aliases: ["mojoda"], area: EPE, kind: "town", c: "S", facts: ["Town on the Epe–Ijebu-Ode road at the Lagos/Ogun State boundary [S]. The 14 km Ijebu-Ode–Mojoda–Epe section on the Ogun side was announced as tolled on completion (2020) [S]."], near: ["Odomola"] },
  { name: "Ibonwon", aliases: ["ibonwon", "ibowon"], area: EPE, kind: "ward", c: "S", facts: ["Ward on the Epe–Ijebu-Ode road [S]; Immaculate Conception Catholic Church, Ibonwon [S, listing]."], trap: "Ibonwon and Ibowon are the same place." },
  { name: "Ilara (Epe)", aliases: ["ilara", "ilara epe", "augustine university", "ogun street ilara"], area: EPE, kind: "ward", c: "S",
    facts: ["Ward of Epe LGA; Augustine University Ilara is here [S]; 1 Ogun Street, Ilara, Epe appears in a listing [S]."],
    trap: "Ilara in Epe, Lagos is NOT Ilara-Ogudo (Yewa, Ogun State, near the Benin border)." },
  { name: "Ejinrin", aliases: ["ejinrin", "ejirin", "ejirin market", "ejinrin market", "oja ejinrin"], area: EPE, kind: "ward", c: "S",
    facts: ["Ward and town; market established in 1836 by the Awujale Figbajoye Anikilaya [S]; seat of the Ikosi-Ejinrin LCDA area [V]. Reached via the Ketu–Ejinrin road [S]."], near: ["Ketu-Ereyun"], trap: "Ejirin, Ejinrin and Ejirin Market are the same place." },
  { name: "Itoikin", aliases: ["itoikin", "itokin"], area: EPE, kind: "ward", c: "S",
    facts: ["Town linking Ikorodu, Agbowa and Ijebu-Ode [S]; on the Ikorodu–Itoikin–Epe route [S]. A planned eight-lane Ikorodu–Agbowa–Itoikin–Ijebu-Ode road has Itoikin–Epe as a connector [S]."], near: ["Ketu-Ereyun", "Agbowa"] },
  { name: "Ketu-Ereyun", aliases: ["ketu ereyun", "ketu-ereyun", "ereyun", "ketu roundabout"], area: EPE, kind: "junction", c: "S",
    facts: ["Major junction connecting Epe, Ejinrin and Itoikin [S]."], trap: "Ketu here is Ketu-Ereyun in Epe, not Ketu in Lagos Mainland or in Benin." },
  { name: "Agbowa-Ikosi", aliases: ["agbowa ikosi", "agbowa-ikosi", "agbowa"], area: EPE, kind: "ward", c: "S",
    facts: ["On the Ikorodu side of the division, sharing a boundary with Ikorodu [S]; about 35 km from Epe towards Ikorodu [S]; once headquarters of the Ikosi District Council [S].", "Nearby communities: Ikosi Beach, Ota-Ikosi, Igbalu, Igbene, Oke-Olisa, Gberigbe, Oko-Ito, Imope, Iganke, Ado-Ikosi, Odo-Ayandelu [S]."],
    trap: "Agbowa and Agbowa-Ikosi are two separate wards, both in Epe LGA." },
  { name: "Orugbo-Ido", aliases: ["orugbo", "orungbo", "orugbo ido", "orungbo ido", "orugbo iddo"], area: EPE, kind: "ward", c: "S", facts: ["Community on the Agbowa side with a named state road, Orungbo–Ido [S]."], near: ["Agbowa-Ikosi"] },
  { name: "Igbodu (CERUD)", aliases: ["igbodu", "cerud", "centre for rural development"], area: EPE, kind: "town", c: "S", facts: ["Hosts the Centre for Rural Development (CERUD) complex and botanical garden [S]."] },
  { name: "Ita-Oko", aliases: ["ita oko", "ita-oko"], area: EPE, kind: "water", c: "S", facts: ["Island in the lagoon, reached by boat; Youth Rehabilitation and Development Centre [S]."] },
  { name: "Oriba", aliases: ["oriba", "ladaba", "museyo"], area: EPE, kind: "ward", c: "S", facts: ["Riverine community (ward Oriba/Ladaba) [S]; Museyo is linked to Oriba by the self-help Museyo–Oriba Road, about 7 km [S]."] },
  { name: "Ajaganabe", aliases: ["ajaganabe", "ajagannabe"], area: EPE, kind: "ward", c: "S", facts: ["Ward of Epe LGA; Ajagannabe–Ayetoro, Etitun and Nitel-Odubote link roads were reported dilapidated in September 2026 [S]."], near: ["Ayetoro Roundabout"] },
  { name: "Etita/Ebode", aliases: ["etita", "ebode", "etitun"], area: EPE, kind: "ward", c: "S", facts: ["Ward of Epe LGA [S]; exact position: check the map [V]."] },
  { name: "Epe wards without positions", aliases: ["abomiti", "lagbade", "odoragunsin", "popo oba", "popo-oba", "oke balogun", "oke-balogun", "ago owu", "ago-owu", "ise", "igbogun"], area: EPE, kind: "ward", c: "V",
    facts: ["Abomiti, Lagbade, Odoragunsin, Popo-Oba, Oke-Balogun, Ago-Owu and Ise/Igbogun are named Epe LGA wards [S]; their exact positions are not in EPE LAWA's records — use the map pin [V]."],
    trap: "Ise also appears around Ibeju-Lekki: confirm which LGA." },
  { name: "Eredo", aliases: ["eredo"], area: EPE, kind: "town", c: "V", facts: ["Town that gives its name to Eredo LCDA [V]."] },
  { name: "Idotun", aliases: ["idotun"], area: "Epe Division", kind: "town", c: "V", facts: ["A name used both in Epe LGA and near the Lekki Deep Sea Port area of Ibeju-Lekki [V]."], trap: "Idotun appears in both LGAs: ask which one." },

  // ---- Ibeju-Lekki ----
  { name: "Eleko Junction", aliases: ["eleko", "eleko junction", "eleko beach"], area: IBL, kind: "junction", c: "S", facts: ["Start of the 18.7 km six-lane road to Epe T-Junction [S]; Eleko Beach is nearby [V]."] },
  { name: "Akodo", aliases: ["akodo", "eko tourist beach"], area: IBL, kind: "town", c: "S", facts: ["Hosts Eko Tourist Beach Resort [S]; Ibeju-Lekki LGA headquarters reportedly here [V]; the planned Lekki airport is reportedly near [V]."] },
  { name: "Lekki Town", aliases: ["lekki town", "brazilian architecture"], area: IBL, kind: "town", c: "S", facts: ["Relics of Brazilian architecture and Atlantic slave-trade history [S]."] },
  { name: "Iwerekun", aliases: ["iwerekun", "okun ajah", "okun mopo", "okun-ajah", "okun-mopo"], area: IBL, kind: "ward", c: "S", facts: ["On the road line Okun-Ajah – Okun-Mopo – Lekki – Iwerekun – Eleko – Epe [S]."] },
  { name: "Orimedu", aliases: ["orimedu"], area: IBL, kind: "ward", c: "S", facts: ["Town with three wards (Orimedu I–III) [S]; gives its name to Orimedu LCDA [V]."], trap: "Confirm the LGA if Orimedu comes up with Epe-side names." },
  { name: "Siriwon/Igbekodo", aliases: ["siriwon", "igbekodo"], area: IBL, kind: "ward", c: "S", facts: ["Siriwon and Igbekodo form a ward pair in Ibeju-Lekki [S]."] },
  { name: "Lekki Free Zone", aliases: ["lekki free zone", "lekki free trade zone", "lftz", "free zone", "dangote refinery", "dangote"], area: IBL, kind: "landmark", c: "S", facts: ["Lekki Free Trade Zone complex [S]; the Dangote Refinery is inside it [S]."] },
  { name: "Lekki Deep Sea Port", aliases: ["lekki port", "deep sea port", "lekki deep sea port", "7th axial road", "port access road"], area: IBL, kind: "landmark", c: "S", facts: ["Delivered by China Harbour Engineering Company [S]; the 25 km 7th Axial Road (Port Access Road) will link it to Epe and Ijebu-Ode [S]."] },
  { name: "Pan-Atlantic University", aliases: ["pan atlantic", "pan-atlantic university", "pau"], area: IBL, kind: "institution", c: "S", facts: ["On the Lekki–Epe Expressway corridor [S]."] },
  { name: "Lekki–Epe corridor settlements", aliases: ["lakowe", "awoyaya", "abijo", "bogije", "eputu", "magbon", "sandfill"], area: IBL, kind: "area", c: "V", facts: ["Lakowe (golf community), Awoyaya, Abijo, Bogije, Eputu and Magbon are on or near the expressway [V]; Sandfill Bus Stop is on the expressway [S]."] },
  { name: "Ajah and Sangotedo", aliases: ["ajah", "sangotedo", "lekki toll gate", "toll gate"], area: "Eti-Osa LGA (outside Epe Division)", kind: "area", c: "S", facts: ["In Eti-Osa LGA, not Epe Division [S]; common starting points for trips to Epe along the Lekki–Epe Expressway."] },

  // ---- Roads, water and festivals ----
  { name: "Lekki–Epe Expressway", aliases: ["lekki epe", "lekki-epe expressway", "lekki epe expressway", "expressway"], area: "Eti-Osa to Epe", kind: "road", c: "S", facts: ["Starts in Eti-Osa and runs east to Epe, ending at Epe T-Junction [S]; reconstruction has pushed vehicles onto the Coastal Road [S]."] },
  { name: "Epe–Ijebu-Ode road", aliases: ["ijebu ode road", "epe ijebu ode", "epe-ijebu-ode road", "ijebu road"], area: EPE, kind: "road", c: "S", facts: ["Through Oke-Osho, Temu, Odomola, Poka, Ibonwon and Mojoda to Ijebu-Ode [S]; dualisation planned in phases Oke-Osho–Temu–Odomola, Odomola–Mojoda, Mojoda–Ijebu-Ode [S]."] },
  { name: "Ikorodu–Itoikin–Epe road", aliases: ["ikorodu road", "ikorodu itoikin", "epe ikorodu road", "ikorodu-itoikin road"], area: EPE, kind: "road", c: "S", facts: ["The northern route Ikorodu → Itoikin → Epe [S]; shortest to Ikorodu but reported in poor condition [S]; traders going to Mile 12 reported fearing it [S]."] },
  { name: "Lagos–Calabar Coastal Highway", aliases: ["coastal highway", "coastal road", "lagos calabar"], area: "Lagos coast", kind: "project", c: "S", facts: ["About 700 km planned; Section 1 about 47 km with a 30 km stretch opened temporarily [S]; status and legal questions change: check live news [V]."] },
  { name: "Lekki Lagoon", aliases: ["lekki lagoon", "epe lagoon", "lagoon"], area: "Epe Division", kind: "water", c: "S", facts: ["Epe town is on its north side [S]; Epe Lagoon and Lagos Lagoon link to it [S]; boats serve riverine communities [V]."] },
  { name: "Epe festivals", aliases: ["kayokayo", "ebi day", "ojude oba", "epe day"], area: EPE, kind: "landmark", c: "S", facts: ["Kayokayo, Ebi Day, Ojude-Oba and Epe Day [S]; festivals can slow traffic in town [V]."] },
];

/** `spelling`: matched a close misspelling (T145), `said` is what the visitor wrote. */
export type KnowledgeMatch = { place: KnowledgePlace; said: string; spelling?: boolean };

/** Every name and alias, squashed and sound-keyed once, for misspelling checks. */
const SPELLINGS = EPE_PLACES.flatMap((place) => [place.name, ...(place.aliases ?? [])]
  .map((name) => plainText(name).replace(/\s+/g, ""))
  .filter((key) => key.length >= 5)
  .map((key) => ({ place, key, sound: soundKey(key) })));

/**
 * Places named in the text (accents ignored, whole words), most specific
 * (longest name) first; then close misspellings of a name ("Itamaru",
 * "Oluwoo market", "Noforja") for words no exact name explained.
 */
export function knowledgeFor(text: string, limit = 8): KnowledgeMatch[] {
  const plain = ` ${plainText(text)} `;
  const found: KnowledgeMatch[] = [];
  for (const place of EPE_PLACES) {
    const said = [place.name, ...(place.aliases ?? [])]
      .map((name) => plainText(name))
      .filter((name) => name.length > 2)
      .sort((a, b) => b.length - a.length)
      .find((name) => plain.includes(` ${name} `));
    if (said) found.push({ place, said });
  }
  const words = plain.trim().split(" ").filter(Boolean);
  const explained = new Set(found.flatMap((match) => match.said.split(" ")));
  for (const gram of nameGrams(words)) {
    if (gram.words.some((word) => explained.has(word))) continue;
    const key = gram.words.join("");
    const sound = soundKey(key);
    const hit = SPELLINGS.find((entry) => !found.some((match) => match.place === entry.place) && closeKeys(key, sound, entry.key, entry.sound));
    if (!hit) continue;
    found.push({ place: hit.place, said: gram.text, spelling: true });
    for (const word of gram.words) explained.add(word);
  }
  // "Epe local government" should rank the secretariat above Epe town; exact names before guesses.
  return found.sort((a, b) => Number(Boolean(a.spelling)) - Number(Boolean(b.spelling)) || b.said.length - a.said.length).slice(0, limit);
}

function line(place: KnowledgePlace, match?: KnowledgeMatch): string {
  const near = place.near?.length ? ` Near: ${place.near.join(", ")}.` : "";
  const trap = place.trap ? ` CAUTION: ${place.trap}` : "";
  const spelling = match?.spelling ? ` [spelling match: the visitor wrote "${match.said}"]` : "";
  return `- ${place.name}${spelling} (${place.area}; ${place.kind}) ${place.facts.join(" ")}${near}${trap}`;
}

/** Block of text for the model: the core facts plus the places this question names. */
export function knowledgeForModel(text: string, maxChars = 4200): string {
  const matched = knowledgeFor(text);
  const parts = [
    "CORE:",
    ...EPE_CORE_FACTS.map((fact) => `- ${fact}`),
    matched.length ? "PLACES IN THIS QUESTION:" : "PLACES IN THIS QUESTION: none matched EPE LAWA's list.",
    ...matched.map((match) => line(match.place, match)),
  ];
  let out = "";
  for (const part of parts) {
    if (out.length + part.length + 1 > maxChars) break;
    out += `${part}\n`;
  }
  return out.trim();
}

/** Instruction-style sentences meant for the model, never shown to visitors. */
const FOR_MODEL_ONLY = /\b(people asking|usually mean|give directions|ask which|do not|never|confirm with|check live|check the map|map pin|exact positions?|no street-level|reported in poor|reportedly|traders)\b/i;
/** Ordinary first words that read better in lower case after "Name: ". */
const COMMON_START = /^(a|an|the|ward|wards|town|area|community|seat|small|major|island|riverine|central|named|waterfront|botanical|fish-processing|on|in|where|hosts|neighbouring|start|starts|delivered|about|relics|largest|neighbour)\b/i;
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/**
 * One or two plain sentences a visitor can read when the model returned only
 * structured data for a place EPE LAWA knows ("Itamarun is an area of Epe
 * town…"). Source tags are stripped; unconfirmed [V] facts are left out.
 */
export function visitorSummary(place: KnowledgePlace): string {
  const sentences = place.facts
    .flatMap((fact) => (/\[V[\],]/.test(fact) && !/\[S/.test(fact) ? [] : [fact]))
    .map((fact) => fact.replace(/\s*\[(S|V)[^\]]*\]/g, "").trim())
    .flatMap((fact) => fact.split(/(?<=\.)\s+|;\s+/))
    .map((part) => part.trim().replace(/[.;]+$/, ""))
    .filter((part) => part && !FOR_MODEL_ONLY.test(part) && !/^key spots/i.test(part));
  const where = place.area && !place.area.includes(place.name) ? ` (${place.area})` : "";
  const first = sentences[0] ?? "";
  if (!first) return `${place.name}${where} is in Epe Division.`;
  const startsWithName = first.toLowerCase().startsWith(place.name.toLowerCase().split(/[ (/]/)[0]!);
  const lead = startsWithName ? capital(first) : `${place.name}${where}: ${COMMON_START.test(first) ? first.charAt(0).toLowerCase() + first.slice(1) : first}`;
  return `${lead}.${sentences[1] ? ` ${capital(sentences[1])}.` : ""}`.replace(/\s+/g, " ").slice(0, 320);
}

/** "Key spots" of a town, for quick replies ("Epe Marina", "Oluwo Fish Market"…). */
export function keySpots(place: KnowledgePlace, limit = 3): string[] {
  const fact = place.facts.find((f) => /^key spots:/i.test(f));
  if (!fact) return [];
  return fact.replace(/^key spots:\s*/i, "").replace(/\s*\[[^\]]*\]\.?$/, "").replace(/\.$/, "").split(/,\s*/).map((s) => s.trim()).filter(Boolean).slice(0, limit);
}
