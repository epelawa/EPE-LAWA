import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const ui = await readFile(new URL('../apps/main/app/map/map-search.tsx', import.meta.url), 'utf8');
const page = await readFile(new URL('../apps/main/app/map/page.tsx', import.meta.url), 'utf8');
const contributePage = await readFile(new URL('../apps/main/app/map/contribute/page.tsx', import.meta.url), 'utf8');
const assistant = await readFile(new URL('../apps/main/app/map/map-assistant.tsx', import.meta.url), 'utf8');
const assistantCss = await readFile(new URL('../apps/main/app/map/map-assistant.module.css', import.meta.url), 'utf8');
const footer = await readFile(new URL('../apps/main/components/site-footer.tsx', import.meta.url), 'utf8');
const csp = await readFile(new URL('../apps/main/lib/csp.ts', import.meta.url), 'utf8');
const ai = await readFile(new URL('../apps/main/lib/ai/map-assistant.ts', import.meta.url), 'utf8');
const globals = await readFile(new URL('../apps/main/app/globals.css', import.meta.url), 'utf8');
const correctionApi = await readFile(new URL('../apps/main/app/api/map/corrections/route.ts', import.meta.url), 'utf8');
const pushCss = await readFile(new URL('../apps/main/components/push-onboarding.module.css', import.meta.url), 'utf8');
const assistantRoute = await readFile(new URL('../apps/main/app/api/map/assistant/route.ts', import.meta.url), 'utf8');
const popularRoute = await readFile(new URL('../apps/main/app/api/map/popular/route.ts', import.meta.url), 'utf8');
const support = await readFile(new URL('../apps/main/components/floating-support.tsx', import.meta.url), 'utf8');
const openrouter = await readFile(new URL('../apps/main/lib/ai/openrouter.ts', import.meta.url), 'utf8');

test('the find-your-way page is the assistant chat with a short intro and four equal suggestion cards', () => {
  assert.match(page, /export default function MapPage\(\)/);
  assert.match(page, /return <MapAssistant \/>;/);
  assert.doesNotMatch(page, /MapSearch|PageFrame|businesses/);
  assert.match(page, /interactiveWidget: "resizes-content"/);
  assert.match(assistant, /<section className=\{`\$\{styles\.root\} page-full-bleed map-shell`\}/);
  // T146: the same intro as the app's Map AI sheet.
  assert.match(assistant, /Where do you want to go\?/);
  assert.match(assistant, /Routes, fares, opening hours and places anywhere in Epe Division, shown on the map\. English, Yorùbá and Pidgin all work\./);
  assert.match(assistant, /const QUICK_CATEGORIES/);
  assert.match(assistant, /const SUGGESTIONS: ReadonlyArray<\{ icon: "route" \| "market" \| "ride" \| "clock"/);
  assert.equal((assistant.match(/\{ icon: "(route|market|ride|clock)", label:/g) ?? []).length, 4);
  // T146: the suggestions are the app's one-column "Try asking" rows.
  assert.match(assistantCss, /\.suggestions \{ display: grid; grid-template-columns: minmax\(0, 1fr\);/);
  assert.match(assistant, /<form className=\{styles\.form\} onSubmit=\{submit\}/);
});

test('no generic brain icon: the greeting uses the EPE LAWA mark with a map pin', () => {
  assert.doesNotMatch(assistant, /BrainWaveMark|brainOutline|waveTrace/);
  assert.match(assistant, /<AssistantMark \/>/);
  assert.match(assistant, /src="\/brand-mark-128\.webp"/, "the same EPE LAWA artwork, resized for a 52px slot");
  assert.match(assistantCss, /\.markPin \{/);
});

test('the top chips are gone: location sits in the input bar, low data and history live in the menu', () => {
  assert.doesNotMatch(assistant, /originChip|historyButton/);
  assert.match(assistant, /className=\{styles\.locate\} data-state=\{location \? "granted" : originState\} onClick=\{\(\) => setLocationOpen\(\(open\) => !open\)\}/);
  const form = assistant.slice(assistant.indexOf('<form className={styles.form}'), assistant.indexOf('</form>'));
  assert.ok(form.includes('styles.locate'), 'the location button is inside the input bar');
  assert.match(assistant, /role="menu" aria-label="Assistant menu"/);
  assert.match(assistant, /role="menuitemcheckbox" aria-checked=\{lowData\}/);
  assert.match(assistant, /role="menuitem" className=\{styles\.menuItem\} onClick=\{openHistory\}/);
});

test('the composer is sticky at the bottom of a dynamic-viewport shell, so nothing pushes it up', () => {
  assert.match(assistantCss, /\.root \{[\s\S]*?height: calc\(100dvh - 73px\);/);
  assert.match(assistantCss, /\.composer \{\n  position: sticky;\n  bottom: 0;/);
  assert.match(assistantCss, /\.log \{[\s\S]*?flex: 1 1 auto;[\s\S]*?min-height: 0;[\s\S]*?overflow-y: auto;/);
  assert.match(assistantCss, /overscroll-behavior: contain/);
  assert.match(globals, /body:has\(\.map-shell\) \.site-footer \{ display: none; \}/);
});

test('the floating support bubble is hidden on /map', () => {
  assert.match(support, /if \(pathname === "\/map"\) return null;/);
});

test('Recent shows only real, answered questions from this device', () => {
  assert.match(assistant, /function answeredPairs\(entries: HistoryEntry\[\]\): SavedAnswer\[\]/);
  assert.match(assistant, /turn\.offTopic \|\| turn\.unsure \|\| turn\.offline/);
  assert.match(assistant, /previous\.text\.trim\(\)\.split\(\/\\s\+\/\)\.length < 3/);
  assert.match(assistant, /\{recentQuestions\.length \? <div className=\{styles\.recent\}/);
  assert.doesNotMatch(assistant, /recentPlaces/);
});

test('one small footnote line replaces the two separate rows', () => {
  assert.match(assistant, /<p className=\{styles\.footnote\}>AI can be wrong, so confirm fares and routes locally · <a href="\/map\/contribute">Improve the map<\/a><\/p>/);
  assert.doesNotMatch(assistant, /Teach the assistant or correct the map/);
});

test('place cards show the name, Directions, Open in Google Maps and Share via WhatsApp', () => {
  const card = assistant.slice(assistant.indexOf('function PlaceCard('), assistant.indexOf('export default function MapAssistant'));
  assert.match(card, /<strong>\{place\.name\}<\/strong>/);
  assert.match(card, /<span>Directions<\/span>/);
  assert.match(card, /<span>Open in Google Maps<\/span>/);
  assert.match(card, /<span>Share via WhatsApp<\/span>/);
  assert.match(card, /href=\{whatsappHref\(placeShareText\(place, activeOrigin\)\)\}/);
  assert.match(assistant, /new URL\("https:\/\/wa\.me\/"\)/);
  assert.match(assistant, /url\.searchParams\.set\("destination", coordinate\(place\) \?\? epeScopedQuery\(place\.query\)\)/);
  assert.match(assistant, /url\.searchParams\.set\("output", "embed"\)/);
  assert.match(assistant, /Human-verified EPE LAWA location/);
});

test('map frames render only under assistant answers and never in low-data mode', () => {
  assert.equal((assistant.match(/<iframe/g) ?? []).length, 1);
  // Turn 28: tap-to-load — the Google embed loads only after "Show map preview".
  // C7: with the live map open a pinned place shows there; otherwise low-data hides the preview.
  assert.match(assistant, /\{onLiveMap \? <button[\s\S]*?Show on map[\s\S]*?: lowData \? null : showMap \? <div className=\{styles\.mapFrameWrap\}>/);
  assert.match(assistant, /onClick=\{\(\) => setShowMap\(true\)\}/);
  assert.doesNotMatch(page, /<iframe/);
});

test('transport answers compare bike, cab and bus with fares, times, the boarding point and a verified label', () => {
  assert.match(ai, /always bike \(okada\), cab \(car or ride-hailing\) and bus \(danfo or BRT\)/);
  assert.match(ai, /set "park" to the nearest motor park, bus stop or junction/);
  const validated = ai.match(/const options = Array\.isArray\(record\.options\)[\s\S]*?\.slice\(0, 6\)/)?.[0] ?? '';
  assert.ok(validated.includes('mode && cost && time'), 'rows without cost or time are dropped');
  assert.match(assistant, /function modeIcon\(mode: string\)/);
  assert.match(assistant, /<strong>Board at:<\/strong> \{turn\.park\}/);
  assert.match(assistant, /Fares are estimates · \{verifiedLabel\(turn\.verified\?\.fares, "fares"\)\}/);
  assert.match(assistant, /verifiedLabel\(turn\.verified\?\.hours, "Opening hours"\)/);
});

test('"Last verified" dates come only from staff-reviewed records', () => {
  assert.match(ai, /"Last verified" dates come only from staff-reviewed records, never from the model or the web/);
  assert.match(ai, /fares: latest\(local\.verified\.filter/);
  assert.match(ai, /select\("place_name,details,directions_query,latitude,longitude,source_note,verified_at"\)\.eq\("status", "active"\)/);
});

test('every answer has quick replies and a Report wrong info button', () => {
  assert.match(assistant, /role="group" aria-label="Quick replies"/);
  assert.match(assistant, /<span>Report wrong info<\/span>/);
  assert.match(assistant, /\/map\/contribute\?\$\{params\.toString\(\)\}#map-corrections/);
  assert.match(contributePage, /reportAbout=\{reportAbout\} reportQuestion=\{reportQuestion\}/);
  assert.match(ui, /defaultValue=\{reportAbout\}/);
  assert.match(ai, /Show cheaper option/);
  assert.match(ai, /Avoid traffic/);
});

test('when the assistant is not sure it offers the nearest known place and a correction prompt', () => {
  assert.match(ai, /start the answer with "I'm not sure" and set "unsure": true/);
  assert.match(ai, /nearestKnown: result\.data\.unsure/);
  assert.match(ai, /fallback: true/);
  assert.match(assistant, /I&apos;m not sure — here&apos;s the nearest known place/);
});

test('replies stream as NDJSON so words appear at once on weak networks', () => {
  assert.match(assistantRoute, /"content-type": "application\/x-ndjson; charset=utf-8"/);
  assert.match(assistantRoute, /answerMapQuestionStream\(db, turns, location, send, destination\)/);
  assert.match(openrouter, /export async function chatStream<T>/);
  assert.match(openrouter, /stream: true/);
  assert.match(ai, /FORMAT \(strict\): first write the answer text/);
  assert.match(assistant, /event\.type === "delta"/);
  assert.match(assistant, /event\.type === "reset"/);
  assert.match(assistant, /accept: "application\/x-ndjson"/);
});

test('low-data mode switches on by itself on slow connections and the visitor can override it', () => {
  assert.match(assistant, /info\.saveData \|\| info\.effectiveType === "slow-2g" \|\| info\.effectiveType === "2g"/);
  assert.match(assistant, /const LOW_DATA_KEY = "epelawa_map_lowdata";/);
  assert.match(assistant, /else if \(slowConnection\(\)\) \{ setLowData\(true\); setLowDataAuto\(true\); \}/);
  assert.match(assistant, /On · your connection looks slow/);
});

test('local names, Yoruba and Pidgin feed the search and the prompt', () => {
  assert.match(ai, /import \{ detectLanguage, matchAliases, searchText, type AssistantLanguage \} from "\.\.\/map-aliases";/);
  assert.match(ai, /searchText\(text\)\.split/);
  assert.match(ai, /LOCAL_NAMES: aliases/);
  assert.match(ai, /Understand English, Nigerian Pidgin and Yoruba/);
});

test('the 20 most-asked routes are cached on the device for offline answers', () => {
  assert.match(popularRoute, /popularRoutes\(formAdminClient\(\)\)/);
  assert.match(ai, /\.gte\("asks", 2\)\.not\("question_key", "like", "%@%"\)\.order\("asks", \{ ascending: false \}\)[\s\S]*?\.limit\(20\)/);
  assert.match(ai, /answerCacheTarget\(turns, location, destination\)/);
  assert.match(assistant, /const POPULAR_KEY = "epelawa_map_popular";/);
  assert.match(assistant, /closestQuestion\(question, \[\.\.\.loadPopular\(\), \.\.\.answeredPairs\(loadHistory\(\)\)\]\)/);
  assert.match(assistant, /Saved answer · you&apos;re offline/);
});

test('voice input works through the Web Speech API, is clearly labelled and explains errors', () => {
  assert.match(assistant, /speechRecognitionCtor\(\)/);
  assert.match(assistant, /recognition\.interimResults = true;/);
  assert.match(assistant, /recognition\.lang = "en-NG";/);
  assert.match(assistant, /"en-US"/);
  assert.match(assistant, /aria-label=\{listening \? "Stop voice input" : "Speak your question"\}/);
  assert.match(assistant, /\{listening \? "Stop" : "Speak"\}/);
  assert.match(assistant, /Listening… speak now\./);
  assert.match(assistant, /"not-allowed": "Microphone blocked\./);
  assert.match(assistant, /\{voiceSupported \? <button type="button" className=\{styles\.mic\}/);
  assert.match(assistantCss, /\.mic\[data-listening="true"\]/);
});

test('the device location is requested only after a tap, coarsely, with a manual fallback (turn 28)', () => {
  assert.match(assistant, /function requestOrigin\(\) \{[\s\S]*?navigator\.geolocation\.getCurrentPosition/);
  assert.equal(assistant.match(/getCurrentPosition/g)?.length, 1);
  assert.match(assistant, /error\.code === error\.PERMISSION_DENIED \? "denied" : error\.code === error\.TIMEOUT \? "timeout" : "unavailable"/);
  assert.match(assistant, /enableHighAccuracy: false/);
  assert.match(assistant, /latitude: coarse\(position\.coords\.latitude\)/);
  assert.match(assistant, /Your location stays on this device and is only used to answer your questions\./);
  assert.match(assistantCss, /\.locate\[data-state="granted"\]/);
  assert.match(assistantRoute, /function parseLocation\(location: unknown, legacyOrigin: unknown\): LocationContext \| null \{/);
  assert.match(ai, /describeLocationForModel\(location/);
});

test('directions start from the granted location, with distances and a closest badge', () => {
  assert.match(assistant, /function directionsHref\(place: Place, origin: DeviceOrigin \| null\) \{[\s\S]*?url\.searchParams\.set\("origin"/);
  assert.match(assistant, /km\.toFixed\(1\)\} km from you/);
  assert.match(assistant, /<span className=\{styles\.closestBadge\}>Closest to you<\/span>/);
});

test('history stays on the device, wipes after 10 days, and closes with Escape', () => {
  assert.match(assistant, /HISTORY_TTL = 10 \* 24 \* 60 \* 60 \* 1000/);
  assert.match(assistant, /wipe themselves after 10 days/);
  assert.match(assistant, /function clearHistory\(\) \{[\s\S]*?window\.localStorage\.removeItem\(HISTORY_KEY\);/);
  assert.match(assistant, /if \(event\.key !== "Escape"\) return;/);
  assert.match(assistant, /function reopen\(entry: HistoryEntry\) \{\n    if \(busy\) return;/);
});

test('assistant ignores model coordinates and attaches only bounded verified evidence', () => {
  assert.match(ai, /from\("tourism_destinations"\)\.select\([^\n]*latitude,longitude/);
  assert.match(ai, /Deliberately ignore all model-supplied coordinates and pin metadata/);
  assert.match(ai, /insideEpeDivision\(latitude, longitude\)/);
  assert.match(ai, /pinSource: match\.source/);
  assert.doesNotMatch(ai, /from\("map_correction_submissions"\)/);
  assert.doesNotMatch(ai, /places\.googleapis|maps\.googleapis|GOOGLE_MAPS_API_KEY/);
});

test('map assistant text colours keep contrast on cobalt surfaces', () => {
  assert.match(assistantCss, /\.me > p \{ background: #477fe0; border-color: #477fe0; color: var\(--palette-midnight, #0A1023\);/);
  assert.match(assistantCss, /\.primaryAction \{ background: #477fe0; color: var\(--palette-midnight, #0A1023\); \}/);
  assert.match(assistantCss, /@media \(prefers-reduced-motion: reduce\)/);
});

test('the content security policy frames Google Maps and no longer OpenStreetMap on the public app', () => {
  assert.ok(csp.includes("frame-src https://www.google.com https://maps.google.com"));
  assert.doesNotMatch(csp, /openstreetmap/);
});

test('the site footer stays off the chat page and elsewhere unchanged', () => {
  assert.match(footer, /pathname === "\/map"/);
});

test('the manual tools page keeps location click-only, local to this tab, and never sent to EPE LAWA', () => {
  assert.match(ui, /onClick=\{requestLocation\}/);
  assert.match(ui, /const requestLocation = \(\) => \{\s*setLocation\(null\);\s*setMapVisible\(true\);[\s\S]*?navigator\.geolocation\.getCurrentPosition/);
  assert.equal((ui.match(/navigator\.geolocation\.getCurrentPosition/g) ?? []).length, 1);
  assert.match(ui, /if \(!window\.isSecureContext\)/);
  assert.match(ui, /error\.PERMISSION_DENIED/);
  assert.match(ui, /error\.TIMEOUT/);
  assert.match(ui, /You can still search manually/);
  assert.doesNotMatch(ui, /localStorage|sessionStorage|navigator\.geolocation\.watchPosition/);
  assert.match(ui, /setLocation\(`\$\{position\.coords\.latitude\},\$\{position\.coords\.longitude\}`\)/);
  assert.doesNotMatch(contributePage, /navigator\.geolocation|service_role|SUPABASE_SERVICE/);
});

test('the manual map preview still needs an explicit interaction and now embeds Google Maps', () => {
  assert.match(ui, /const \[mapVisible, setMapVisible\] = useState\(false\)/);
  assert.match(ui, /\{mapVisible \? <Panel[\s\S]*?<iframe\s+title="Epe Division map on Google Maps"[\s\S]*?: <p className="ui-muted">The map preview stays closed/);
  assert.match(ui, /Search and show map/);
  assert.match(ui, /googleEmbedUrl\(/);
  assert.doesNotMatch(ui, /osmEmbedUrl|osmSearchUrl|export\/embed\.html/);
});

test('the map preview iframe never receives device coordinates or typed destinations', () => {
  assert.match(ui, /googleEmbedUrl\("Epe Division"\)/);
  assert.doesNotMatch(ui, /googleEmbedUrl\([^)]*\$\{lat/);
  assert.doesNotMatch(ui, /googleEmbedUrl\([^)]*(destination|selectedDestination)/);
  assert.match(ui, /Device coordinates never enter this preview/);
});

test('Google Maps outbound links use a fixed HTTPS origin and encoded scoped locations', () => {
  assert.match(ui, /const MAPS_ORIGIN = "https:\/\/www\.google\.com\/maps\/"/);
  assert.match(ui, /new URL\("search\/", MAPS_ORIGIN\)/);
  assert.match(ui, /new URL\("dir\/", MAPS_ORIGIN\)/);
  assert.match(ui, /url\.searchParams\.set\("query", epeScopedQuery\(query\)\)/);
  assert.match(ui, /url\.searchParams\.set\("destination", epeScopedQuery\(destination\)\)/);
  assert.match(ui, /target="_blank" rel="noopener noreferrer"/);
  assert.doesNotMatch(ui, /href=\{\s*(query|destination|location)/);
});

test('manual directions accept a visitor-entered origin and destination without sending them to EPE LAWA', () => {
  assert.match(ui, /id="map-origin"/);
  assert.match(ui, /id="map-destination"/);
  assert.match(ui, /mapsDirectionsUrl\(destination\.trim\(\), location \|\| origin\.trim\(\) \|\| undefined\)/);
  assert.match(ui, /Open directions in Google Maps/);
  assert.doesNotMatch(correctionApi, /\b(?:destination|location|latitude|longitude)\b/i);
});

test('a selected published business becomes the manual directions destination', () => {
  assert.match(ui, /selectedBusinessSlug/);
  assert.match(ui, /aria-pressed=\{selected\}/);
  assert.match(ui, /setSelectedBusinessSlug\(business\.slug\)/);
  assert.match(ui, /setDestination\(address\)/);
  assert.match(ui, /Get directions to \$\{selectedBusiness\.name\}/);
  assert.match(ui, /setSelectedBusinessSlug\(null\)/);
});

test('published business data remains minimal and bounded', () => {
  assert.match(contributePage, /from\("published_businesses"\)\.select\("slug,name,category_label,area,address,landmark"\)/);
  assert.match(contributePage, /\.limit\(100\)/);
  assert.doesNotMatch(contributePage, /places\.googleapis|maps\.googleapis|NEXT_PUBLIC_.*MAP|GOOGLE_MAPS_API_KEY/);
  assert.match(contributePage, /let businessError = false/);
  assert.match(contributePage, /businessError = true/);
});

test('business query errors are distinct from true no-match results', () => {
  assert.match(ui, /Local business data unavailable/);
  assert.match(ui, /manual street and landmark search remains available/);
});

test('the assistant grounds answers in a bounded public web search for the latest updates', () => {
  assert.ok(ai.includes('html.duckduckgo.com/html/'), 'web search hits the bounded public endpoint');
  assert.match(ai, /WEB_SEARCH_HOSTS/);
  assert.match(ai, /WEB_SEARCH: fresh/);
  assert.match(ai, /maxBytes: 200_000/);
});

test('expired history entries are wiped from storage on read, not just hidden', () => {
  assert.match(assistant, /if \(entries\.length < parsed\.length\) \{\n      try \{ window\.localStorage\.setItem\(HISTORY_KEY, JSON\.stringify\(entries\)\); \} catch \{\}\n    \}/);
});

test('web search results require a snippet from the same result block as the title', () => {
  assert.ok(ai.includes('page.text.match(/<a[^>]+class="result__a"[^>]*>[\\s\\S]*?<\\/a>[\\s\\S]*?class="result__snippet"'), 'the row regex requires a snippet after the title');
  assert.ok(!ai.includes('(?:class="result__snippet"'), 'the snippet group is no longer optional');
});

test('visitor corrections are private, rate-limited, size-limited, and pending-only until review', () => {
  assert.match(ui, /Submit private correction/);
  assert.match(ui, /private and will be checked by a human/);
  assert.doesNotMatch(ui, /HumanCheck|hc_token|turnstile/);
  assert.match(ui, /website: data\.get\("website"\)/, "the honeypot stays");
  assert.match(ui, /fetch\("\/api\/map\/corrections"/);
  assert.match(correctionApi, /origin !== new URL\(request\.url\)\.origin/);
  assert.match(correctionApi, /MAX_BYTES = 8 \* 1024/);
  assert.doesNotMatch(correctionApi, /verifyHumanCheck|turnstile/);
  assert.match(correctionApi, /formRateAllowance\("map_correction", RATE_LIMIT\)/);
  assert.match(correctionApi, /insert\(\{ \.\.\.correction, status: "pending" \}\)/);
  assert.match(correctionApi, /protocol !== "https:"/);
  assert.doesNotMatch(correctionApi, /latitude|longitude|coordinates|auth\.uid/);
});
