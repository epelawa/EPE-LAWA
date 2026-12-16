/**
 * Which newsroom a story came from, from its URL. The admin editor detects the
 * platform as the source link is typed (and can correct it); the story page
 * renders "Read the original at …". Pure data, no imports, so it is testable.
 */
const PLATFORMS: { name: string; hosts: string[] }[] = [
  { name: "BBC News", hosts: ["bbc.co", "bbc.com"] },
  { name: "CNN", hosts: ["cnn.com", "edition.cnn.com"] },
  { name: "Reuters", hosts: ["reuters.com"] },
  { name: "Associated Press", hosts: ["apnews.com"] },
  { name: "Agence France-Presse", hosts: ["afp.com"] },
  { name: "Al Jazeera", hosts: ["aljazeera.com"] },
  { name: "Bloomberg", hosts: ["bloomberg.com"] },
  { name: "Channels Television", hosts: ["channelstv.com"] },
  { name: "Arise News", hosts: ["arise.tv", "arisenews.com"] },
  { name: "The Punch", hosts: ["punchng.com"] },
  { name: "Vanguard", hosts: ["vanguardngr.com"] },
  { name: "Premium Times", hosts: ["premiumtimesng.com"] },
  { name: "The Guardian Nigeria", hosts: ["guardian.ng"] },
  { name: "ThisDay", hosts: ["thisdaylive.com"] },
  { name: "TheCable", hosts: ["thecable.ng"] },
  { name: "Nairametrics", hosts: ["nairametrics.com"] },
  { name: "Daily Trust", hosts: ["dailytrust.com"] },
  { name: "Leadership", hosts: ["leadership.ng"] },
  { name: "The Nation", hosts: ["thenationonlineng.net"] },
  { name: "Nigerian Tribune", hosts: ["tribuneonlineng.com"] },
  { name: "Sahara Reporters", hosts: ["saharareporters.com"] },
  { name: "BusinessDay", hosts: ["businessday.ng"] },
  { name: "News Agency of Nigeria", hosts: ["nannews.ng"] },
  { name: "TV Continental", hosts: ["tvcnews.tv"] },
  { name: "Africa Independent Television", hosts: ["ait.live", "africanewstv.com"] },
  { name: "Plus TV Africa", hosts: ["plustvafrica.tv"] },
  { name: "Schengen News", hosts: ["schengenvisainfo.com", "schengen.news"] },
];

/** The outlet behind a source URL, by its host ("punchng.com" → "The Punch"). */
export function detectNewsPlatform(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:") return null;
    const host = url.hostname.toLowerCase().replace(/^www\./, "");
    const hit = PLATFORMS.find((entry) => entry.hosts.some((candidate) => host === candidate || host.endsWith(`.${candidate}`)));
    return hit?.name ?? null;
  } catch {
    return null;
  }
}
