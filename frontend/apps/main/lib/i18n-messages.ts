export type SiteLanguage = "en" | "yo";
export const SITE_LANG_COOKIE = "ep_lang";

type Strings = Record<string, string>;

const en: Strings = {
  "footer.tagline": "Rooted in Epe. Connected everywhere.",
  "footer.newsletter": "Subscribe to our newsletter",
  "footer.newsletterNote": "Stories and updates from Epe, straight to your inbox.",
  "footer.photoCredits": "Photo credits",
  "footer.privacy": "Privacy",
  "footer.deleteAccount": "Delete account",
  "switch.language": "Switch to Yoruba",

  "nav:/news": "News",
  "nav:/itan-ilu-mi": "Ìtàn Ilú Mi",
  "nav:/forum": "Forum",
  "nav:/map": "Map",
  "nav:/business-directory": "Business",
  "nav:/tourism": "Tourism",
  "nav:/radio": "Radio",
  "nav:/broadcasters": "Broadcasters",
  "nav:/careers": "Careers",
  "nav:/who-is-who": "Who is Who",
  "nav:/about": "About",
  "nav:/contact": "Contact",
  "nav:/advertise": "Advertise",
  "nav:/events": "Events",
  "nav:/newsletter": "Newsletter",
  "nav:/support": "Support",
  "nav:group:community": "Community",
  "nav:group:discover": "Discover",
  "nav:group:about": "About",
  "nav:full:/map": "Map & Navigation",
  "nav:full:/business-directory": "Business Directory",

  "home.title.line1": "The Voice of",
  "home.title.line2": "Epe Division",
  "home.lede": "News, history, places, businesses and community voices from across Epe Division.",
  "home.cta.news": "Read latest news",
  "home.radio.subtitle": "Three Lagos stations streaming live. Press play and keep browsing.",
  "home.radio.cta": "Listen to radio",
  "home.shortcut.history": "Community history",
  "home.shortcut.forum": "Village Square chats",
  "home.shortcut.business": "Local businesses",
  "home.shortcut.events": "Community events",
  "home.shortcut.places": "Places to visit",
  "home.shortcut.map": "Find your way",
  "home.news.title": "Latest News",
  "home.news.viewAll": "View all news",
  "home.story.read": "Read story",
  "home.engagement.read": "min read",
  "home.engagement.views": "views",
  "home.engagement.comments": "comments",
  "home.byline.unavailable": "Byline unavailable",
  "home.community.title1": "Add your town's history",
  "home.community.body": "Write down what the elders remember, put your shop on the directory or announce a community event. An editor checks every entry before it goes live.",
  "home.community.cta": "Create an account",
  "home.community.guidelines": "Read the community guidelines",
  "home.community.contributeLabel": "Ways to contribute",
  "home.community.shareHistory": "Share a local history",
  "home.community.listBusiness": "List your business",
  "home.empty.title": "No stories published yet",
  "home.empty.body": "New reporting will appear here when it is published.",
  "home.empty.cta": "Visit the newsroom",
};

const yo: Strings = {
  "footer.tagline": "Gbajúmò ìlú Epe. Tí a so mọ́ gbogbo ayé.",
  "footer.newsletter": "Forukosilé sí ìwé-ìròyìn wa",
  "footer.newsletterNote": "Ìròyìn àti àwọn ohun tuntun láti Epe, tààrà sí àpótè ìmélì rẹ.",
  "footer.photoCredits": "Ọlá fún àwọn oníṣé òwò àwòrán",
  "footer.privacy": "Àṣírí",
  "footer.deleteAccount": "Pa àkántì rẹ́",
  "switch.language": "Kí a máa sọ̀rọ̀ ní Gẹ̀ésì",

  "nav:/news": "Ìròyìn",
  "nav:/itan-ilu-mi": "Ìtàn Ilú Mi",
  "nav:/forum": "Fọ́rọ́mù",
  "nav:/map": "Máàpù",
  "nav:/business-directory": "Ìṣẹ̀ òwò",
  "nav:/tourism": "Ìrìnkérindò",
  "nav:/radio": "Rédíò",
  "nav:/broadcasters": "Àwọn Àgbégbéròyọ́",
  "nav:/careers": "Iṣẹ́",
  "nav:/who-is-who": "Àwọn Ènìyàn",
  "nav:/about": "Nípa wa",
  "nav:/contact": "Kan sí wa",
  "nav:/advertise": "Ìpolówó",
  "nav:/events": "Àwọn ìṣẹ̀lẹ̀",
  "nav:/newsletter": "Ìwé ìròyìn",
  "nav:/support": "Ìrànlọ́wọ́",
  "nav:group:community": "Àwùjọ",
  "nav:group:discover": "Àwárí",
  "nav:group:about": "Nípa wa",
  "nav:full:/map": "Máàpù & Ìtọ́sọ́nà",
  "nav:full:/business-directory": "Àwọn Ìṣẹ̀ òwò",

  "home.title.line1": "The Voice of",
  "home.title.line2": "Epe Division",
  "home.lede": "Ìròyìn, ìtàn, ìrìnkérindò, ìṣẹ̀ òwò àti ohùn àwùjọ láti gbogbo Ẹpẹ́.",
  "home.cta.news": "Ka ìròyìn tuntun",
  "home.radio.subtitle": "Ilé-iṣẹ́ rédíò mẹ́ta láti Èkó, lórí afẹ́fẹ́ báyìí. Tẹ̀ ẹ́, kí o máa kiri lọ.",
  "home.radio.cta": "Gbọ́ rédíò",
  "home.shortcut.history": "Ìtàn ìlú wa",
  "home.shortcut.forum": "Wọ inú ìjírórò",
  "home.shortcut.business": "Ìṣẹ̀ òwò ìbílẹ̀",
  "home.shortcut.events": "Àwọn ìṣẹ̀lẹ̀ àwùjọ",
  "home.shortcut.places": "Ìrìnkérindò",
  "home.shortcut.map": "Máàpù",
  "home.news.title": "Ìròyìn tuntun",
  "home.news.viewAll": "Wo gbogbo ìròyìn",
  "home.story.read": "Ka ìtàn yìí",
  "home.engagement.read": "ìṣẹ́jú kíkà",
  "home.engagement.views": "ìwò",
  "home.engagement.comments": "ọ̀rọ̀",
  "home.byline.unavailable": "Orúkọ oníròyìn kọ̀",
  "home.community.title1": "Pín ìtàn ilú rẹ",
  "home.community.body": "Kọ ohun tí àwọn àgbà rántí sílẹ̀, fi ṣọ́ọ̀bù rẹ sínú àkójọ ìṣòwò, tàbí kéde ayẹyẹ àwùjọ. Olóòtú kan ń ṣàyẹ̀wò gbogbo rẹ̀ kí ó tó jáde.",
  "home.community.cta": "Ṣẹ̀dá àkántì",
  "home.community.guidelines": "Ka àwọn òfin àwùjọ",
  "home.community.contributeLabel": "Ọ̀nà láti kópa",
  "home.community.shareHistory": "Pín ìtàn ìlú rẹ",
  "home.community.listBusiness": "Fi ìṣẹ̀ òwò rẹ sílẹ̀",
  "home.empty.title": "Kò sí ìròyìn tí a tí fi sílẹ̀",
  "home.empty.body": "Ìròyìn tuntun yóò hàn níbí nígbà tí a bá ti fi sílẹ̀.",
  "home.empty.cta": "Wọ ilé ìròyìn",
};

const dictionaries: Record<SiteLanguage, Strings> = { en, yo };

export function yorubaInterfaceLabels(): Strings {
  return Object.fromEntries(Object.entries(en).flatMap(([key, value]) => yo[key] ? [[value, yo[key]]] : []));
}

export function isSiteLanguage(value: unknown): value is SiteLanguage {
  return value === "en" || value === "yo";
}

export function t(lang: SiteLanguage, key: string): string {
  return dictionaries[lang][key] ?? dictionaries.en[key] ?? key;
}

export function tt(lang: SiteLanguage, key: string, fallback: string): string {
  const value = dictionaries[lang][key] ?? dictionaries.en[key];
  return value ?? fallback;
}

const hrefKey = (href: string) => `nav:${href}`;
const groupKey = (label: string) => `nav:group:${label.toLowerCase()}`;

export function navLabel(lang: SiteLanguage, href: string, fallback: string): string {
  if (lang === "en") return fallback;
  return tt(lang, hrefKey(href), fallback);
}

export function navGroupLabel(lang: SiteLanguage, label: string): string {
  if (lang === "en") return label;
  return tt(lang, groupKey(label), label);
}

export function fullNavLabel(lang: SiteLanguage, href: string, fallback: string): string {
  if (lang === "en") return fallback;
  return tt(lang, `nav:full:${href}`, fallback);
}
