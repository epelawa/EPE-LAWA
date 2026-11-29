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

test('the find-your-way page is the assistant chat, with a greeting screen like the owner reference', () => {
  assert.match(page, /export default function MapPage\(\)/);
  assert.match(page, /return <MapAssistant \/>;/);
  assert.doesNotMatch(page, /MapSearch|PageFrame|businesses/);
  assert.match(assistant, /<section className=\{`\$\{styles\.root\} page-full-bleed map-shell`\}/);
  assert.match(assistant, /How can I help you today\?<\/h1>/);
  assert.match(assistant, /<BrainWaveMark \/>/);
  assert.match(assistant, /<form className=\{styles\.form\} onSubmit=\{submit\}/);
});

test('no suggestions and no correction form interrupt the chat; they live on /map/contribute', () => {
  assert.doesNotMatch(assistant, /SUGGESTIONS|suggested questions|map-corrections/);
  assert.match(assistant, /href="\/map\/contribute"/);
  assert.match(contributePage, /from\("published_businesses"\)\.select\("slug,name,category_label,area,address,landmark"\)/);
  assert.match(ui, /id="map-corrections"/);
});

test('no map iframe is requested on arrival; frames render only under assistant place replies', () => {
  const frameCount = (assistant.match(/<iframe/g) ?? []).length;
  assert.equal(frameCount, 1);
  const guardIndex = assistant.indexOf('turn.role === "assistant" && !turn.offTopic && turn.places?.length');
  assert.ok(guardIndex >= 0, 'the iframe stays behind the assistant-turn guard');
  assert.ok(guardIndex < assistant.indexOf('<iframe'));
  assert.doesNotMatch(page, /<iframe/);
});

test('assistant answers pinpoint the destination on Google Maps below the message', () => {
  assert.ok(assistant.includes('new URL("https://www.google.com/maps")'));
  assert.match(assistant, /url\.searchParams\.set\("output", "embed"\)/);
  assert.match(assistant, /url\.searchParams\.set\("q", coordinate\(place\) \?\? epeScopedQuery\(place\.query\)\)/);
  assert.match(assistant, /Google Maps preview for \$\{place\.name\}/);
  assert.match(assistant, /Human-verified EPE LAWA location/);
  assert.match(assistant, /Open pinned directions in Google Maps/);
  assert.match(assistant, /url\.searchParams\.set\("destination", coordinate\(place\) \?\? epeScopedQuery\(place\.query\)\)/);
  assert.doesNotMatch(assistant, /openstreetmap\.org\/export|OpenStreetMap preview/);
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

test('assistant ignores model coordinates and attaches only bounded verified evidence', () => {
  assert.match(ai, /from\("map_verified_knowledge"\)\.select\("place_name,details,directions_query,latitude,longitude,source_note"\)\.eq\("status", "active"\)/);
  assert.match(ai, /from\("tourism_destinations"\)\.select\([^\n]*latitude,longitude/);
  assert.match(ai, /Deliberately ignore all model-supplied coordinates and pin metadata/);
  assert.match(ai, /insideEpeDivision\(latitude, longitude\)/);
  assert.match(ai, /pinSource: match\.source/);
  // Pending correction submissions are intentionally absent from AI retrieval.
  assert.doesNotMatch(ai, /from\("map_correction_submissions"\)/);
  assert.doesNotMatch(ai, /places\.googleapis|maps\.googleapis|GOOGLE_MAPS_API_KEY/);
});

test('voice input transcribes live through the Web Speech API and degrades gracefully', () => {
  assert.match(assistant, /speechRecognition\(\)/);
  assert.match(assistant, /interimResults = true/);
  assert.match(assistant, /recognition\.lang = "en-NG"/);
  assert.match(assistant, /"en-US"/);
  assert.match(assistant, /Voice input is not available in this browser\. Please type your question instead\./);
  assert.match(assistant, /aria-label=\{listening \? "Stop voice input" : "Dictate your question"\}/);
  assert.match(assistantCss, /\.mic\[data-listening="true"\]/);
});

test('answers type in behind a typing token; thinking is never shown and the log never auto-scrolls', () => {
  assert.match(assistant, /typing\?: true \| undefined|typing\?: boolean|typing: true/);
  assert.match(assistant, /revealAnswer\(/);
  assert.match(assistant, /finishReveal\(/);
  assert.match(assistant, /The assistant is typing…/);
  assert.doesNotMatch(assistant, /is thinking/);
  assert.doesNotMatch(assistant, /scrollTop|scrollHeight/);
  assert.match(assistantCss, /\.form textarea:focus \{ outline: none; \}/);
  assert.match(assistantCss, /@keyframes micPulse/);
});

test('reduced-motion disables the trace and thinking animations', () => {
  assert.match(assistantCss, /@media \(prefers-reduced-motion: reduce\)/);
  assert.match(assistantCss, /\.waveTrace, \.thinking i, \.mic\[data-listening="true"\] svg \{ animation: none; \}/);
});

test('the assistant grounds answers in a bounded public web search for the latest updates', () => {
  assert.ok(ai.includes('html.duckduckgo.com/html/'), 'web search hits the bounded public endpoint');
  assert.match(ai, /WEB_SEARCH_HOSTS/);
  assert.match(ai, /WEB_SEARCH: fresh/);
  assert.match(ai, /maxBytes: 200_000/);
});

test('route questions get a journey comparison table with cost and time per way to travel', () => {
  assert.match(ai, /export type AssistantOption = \{ mode: string; cost: string; time: string; note: string \}/);
  assert.match(ai, /"options": 2-6 transport choices/);
  assert.match(ai, /"options" is empty unless a journey is asked about/);
  const validated = ai.match(/const options = Array\.isArray\(record\.options\)[\s\S]*?\.slice\(0, 6\)/)?.[0] ?? '';
  assert.ok(validated.includes('mode && cost && time'), 'rows without cost or time are dropped');
  assert.match(assistant, /Ways to travel · costs are estimates<\/caption>/);
  assert.match(assistant, /<th scope="col">Option<\/th><th scope="col">Cost<\/th><th scope="col">Time<\/th><th scope="col">Good to know<\/th>/);
  assert.match(assistantCss, /\.optionsTable \{/);
});

test('the assistant history button keeps conversations on the device and wipes them after 10 days', () => {
  assert.match(assistant, /<span>History<\/span>/);
  assert.match(assistant, /aria-expanded=\{historyOpen\}/);
  assert.match(assistant, /HISTORY_TTL = 10 \* 24 \* 60 \* 60 \* 1000/);
  assert.match(assistant, /loadHistory\(\)\.filter|entry\.at > floor/);
  assert.match(assistant, /wipe themselves after 10 days/);
  assert.match(assistantCss, /\.historyPanel \{/);
});

test('the chat page is a fixed, white-themed screen that never sways', () => {
  assert.match(assistantCss, /\.root \{[\s\S]*?height: calc\(100svh - 73px\);[\s\S]*?background: #ffffff;/);
  assert.match(assistantCss, /@media \(max-width: 960px\) \{ \.root \{ height: calc\(100svh - 65px\); \} \}/);
  assert.match(assistantCss, /\.composer \{ flex-shrink: 0;/);
  assert.match(assistantCss, /overscroll-behavior: contain/);
  assert.doesNotMatch(assistantCss, /animation:[^;]*scale|@keyframes orbBreathe|@keyframes orbHalo/);
  assert.match(assistant, /<div className=\{styles\.topbar\}>/);
  assert.match(globals, /body:has\(\.map-shell\) \.site-footer \{ display: none; \}/);
  assert.match(globals, /body:has\(\.map-shell\) \{ background: #ffffff; overscroll-behavior-y: none; \}/);
  assert.match(assistant, /page-full-bleed map-shell/);
});

test('the history panel closes with Escape, restores focus, and ignores picks while busy', () => {
  assert.match(assistant, /ref=\{historyButtonRef\}/);
  assert.match(assistant, /function closeHistory\(\) \{[\s\S]*?setHistoryOpen\(false\);[\s\S]*?historyButtonRef\.current\?\.focus\(\);/);
  assert.match(assistant, /if \(event\.key === "Escape"\) closeHistory\(\)/);
  assert.match(assistant, /function reopen\(entry: HistoryEntry\) \{\n    if \(busy\) return;[\s\S]*?conversationId\.current = entry\.id;/);
});

test('expired history entries are wiped from storage on read, not just hidden', () => {
  assert.match(assistant, /if \(entries\.length < parsed\.length\) \{\n      try \{ window\.localStorage\.setItem\(HISTORY_KEY, JSON\.stringify\(entries\)\); \} catch \{\}\n    \}/);
});

test('web search results require a snippet from the same result block as the title', () => {
  assert.ok(ai.includes('page.text.match(/<a[^>]+class="result__a"[^>]*>[\\s\\S]*?<\\/a>[\\s\\S]*?class="result__snippet"'), 'the row regex requires a snippet after the title');
  assert.ok(!ai.includes('(?:class="result__snippet"'), 'the snippet group is no longer optional');
});

test('map assistant text colors meet contrast on cobalt surfaces', () => {
  assert.match(assistantCss, /\.me p \{ background: #477fe0; border-color: #477fe0; color: var\(--palette-midnight, #0A1023\);/);
  assert.match(assistantCss, /\.me \.speaker \{ color: var\(--palette-royal-steel, #294B91\); \}/);
  assert.match(assistantCss, /\.directionsLink \{[\s\S]*?color: var\(--palette-midnight, #0A1023\);/);
  assert.match(pushCss, /@media \(forced-colors: active\) \{ \.title:focus, \.title:focus-visible \{ outline: 2px solid Highlight; outline-offset: 2px; box-shadow: none; \} \}/);
  // Owner brief: the programmatically focused heading carries no visible square ring.
  assert.match(pushCss, /\.title:focus, \.title:focus-visible \{ outline: none; box-shadow: none; border-radius: 6px; \}/);
});

test('the device location is requested only from an explicit button and stays session-only', () => {
  assert.match(assistant, /function requestOrigin\(\) \{[\s\S]*?navigator\.geolocation\.getCurrentPosition/);
  assert.ok(assistant.match(/getCurrentPosition/g)?.length === 1, 'geolocation is requested only from requestOrigin');
  assert.match(assistant, /originState === "prompting"/);
  assert.match(assistant, /error\.code === error\.PERMISSION_DENIED \? "denied" : "unavailable"/);
  assert.match(assistant, /Your location is only used to answer your question and is never saved\./);
  assert.match(assistant, /function originLabel\(\) \{[\s\S]*?insideEpeDivision\(origin\.latitude, origin\.longitude\)/);
  assert.match(assistant, /data-state=\{originState\}/);
  assert.match(assistantCss, /\.originChip\[data-state="granted"\]/);
  assert.match(assistantCss, /\.originChip\[data-state="denied"\], \.originChip\[data-state="unavailable"\]/);
});

test('the API validates the device origin before the assistant ever sees it', () => {
  assert.match(assistantRoute, /function parseOrigin\(value: unknown\): AssistantOrigin \| null \{/);
  assert.match(assistantRoute, /Math\.abs\(latitude\) > 90 \|\| Math\.abs\(longitude\) > 180 \|\| Math\.abs\(latitude\) < 0\.01 \|\| Math\.abs\(longitude\) < 0\.01/);
  assert.match(assistantRoute, /answerMapQuestion\(db, turns, deviceOrigin\)/);
  assert.match(ai, /export type AssistantOrigin = \{ latitude: number; longitude: number \}/);
  assert.match(ai, /deviceOrigin \? \{ USER_LOCATION/);
  assert.match(ai, /device GPS, unverified/);
  assert.match(ai, /give directions from here when asked how to get somewhere/);
});

test('directions start from the granted location, with distances and a closest badge', () => {
  assert.match(assistant, /function directionsHref\(place: Place, origin: DeviceOrigin \| null\) \{[\s\S]*?url\.searchParams\.set\("origin", `\$\{origin\.latitude\.toFixed\(6\)\},\$\{origin\.longitude\.toFixed\(6\)\}`\);/);
  assert.match(assistant, /href=\{directionsHref\(place, activeOrigin\)\}/);
  assert.match(assistant, /activeOrigin \? "Open directions from your location in Google Maps"/);
  assert.match(assistant, /function distanceKm\(from: DeviceOrigin, to: DeviceOrigin\): number \{/);
  assert.match(assistant, /function nearestPlaceIndex\(places: Place\[\], origin: DeviceOrigin\): number \{/);
  assert.match(assistant, /km\.toFixed\(1\)\} km from you/);
  assert.match(assistant, /<span className=\{styles\.closestBadge\}>Closest to you<\/span>/);
  assert.match(assistantCss, /\.distance \{/);
  assert.match(assistantCss, /\.closestBadge \{/);
});

test('every answer can be shared, copied, and heard, with a grounding stamp when web evidence was used', () => {
  assert.match(assistant, /function shareAnswer\(turn: Turn\) \{[\s\S]*?navigator\.share/);
  assert.match(assistant, /navigator\.clipboard\.writeText\(turn\.text\)/);
  assert.match(assistant, /window\.speechSynthesis/);
  assert.match(assistant, /speakingIndex === index \? "Stop" : "Listen"/);
  assert.match(assistant, /aria-pressed=\{speakingIndex === index\}/);
  assert.match(assistant, /\{turn\.grounded \? <span className=\{styles\.groundedBadge\}>Grounded in live web search<\/span> : null\}/);
  assert.match(assistant, /grounded: data\.reply\.grounded === true/);
  assert.match(ai, /grounded: fresh\.length > 0/);
  assert.match(assistantCss, /\.turnActions \{/);
  assert.match(assistantCss, /\.groundedBadge \{/);
});

test('the greeting screen offers starter questions and recent places from history', () => {
  assert.match(assistant, /const STARTERS = \[/);
  assert.match(assistant, /aria-label="Starter questions"/);
  assert.match(assistant, /aria-label="Places from your recent conversations"/);
  assert.match(assistant, /function recentPlaces\(\): Place\[\] \{[\s\S]*?found\.length >= 4/);
  assert.match(assistant, /const recent = empty \? recentPlaces\(\) : \[\];/);
  assert.match(assistantCss, /\.chip \{/);
});

test('low-data mode hides map frames and is remembered on the device', () => {
  assert.match(assistant, /const LOW_DATA_KEY = "epelawa_map_lowdata";/);
  assert.match(assistant, /window\.localStorage\.getItem\(LOW_DATA_KEY\) === "1"/);
  assert.match(assistant, /aria-pressed=\{lowData\}/);
  assert.match(assistant, /\{lowData \? <p className=\{styles\.lowDataNote\}>Map preview hidden to save data\.<\/p> : <div className=\{styles\.mapFrameWrap\}>/);
  assert.match(assistantCss, /\.historyButton\[data-on="true"\]/);
  assert.match(assistantCss, /\.lowDataNote \{/);
});

test('the history panel can wipe everything, errors offer retry, and / focuses the composer', () => {
  assert.match(assistant, /function clearHistory\(\) \{[\s\S]*?window\.localStorage\.removeItem\(HISTORY_KEY\);/);
  assert.match(assistant, /\{history\.length \? <button type="button" className=\{styles\.historyClear\} onClick=\{clearHistory\}>Clear all<\/button> : null\}/);
  assert.match(assistant, /function retry\(\) \{[\s\S]*?void ask\(lastQuestionRef\.current, base\);/);
  assert.match(assistant, /<button type="button" className=\{styles\.retry\} onClick=\{retry\}>Try again<\/button>/);
  assert.match(assistant, /if \(event\.key !== "\/" \|\| event\.metaKey \|\| event\.ctrlKey \|\| event\.altKey\) return;/);
  assert.match(assistant, /inputRef\.current\?\.focus\(\);/);
  assert.match(assistantCss, /\.historyClear \{/);
  assert.match(assistantCss, /\.retry \{/);
});

test('each pin frame links to a larger Google map and a correction route', () => {
  assert.match(assistant, /function googleMapHref\(place: Place\) \{/);
  assert.match(assistant, /href=\{googleMapHref\(place\)\}[\s\S]*?>Open larger map</);
  assert.match(assistant, /href=\{`\/map\/contribute\?about=\$\{encodeURIComponent\(place\.name \|\| place\.query\)\}`\}[\s\S]*?>Wrong place\? Report it</);
  assert.match(assistantCss, /\.destinationLinks \{/);
  assert.match(assistantCss, /\.mapLink \{/);
});

test('visitor corrections are private, rate-limited, size-limited, and pending-only until review', () => {
  assert.match(ui, /Submit private correction/);
  assert.match(ui, /private and will be checked by a human/);
  assert.match(ui, /<HumanCheck resetOn=\{humanRound\} \/>/);
  assert.match(ui, /hc_token: data\.get\("hc-token"\)/);
  assert.match(ui, /fetch\("\/api\/map\/corrections"/);
  assert.match(correctionApi, /origin !== new URL\(request\.url\)\.origin/);
  assert.match(correctionApi, /MAX_BYTES = 8 \* 1024/);
  assert.ok(correctionApi.indexOf("verifyHumanCheck(humanForm)") < correctionApi.indexOf("formRateAllowance(\"map_correction\""));
  assert.match(correctionApi, /formRateAllowance\("map_correction", RATE_LIMIT\)/);
  assert.match(correctionApi, /insert\(\{ \.\.\.correction, status: "pending" \}\)/);
  assert.match(correctionApi, /protocol !== "https:"/);
  assert.doesNotMatch(correctionApi, /latitude|longitude|coordinates|auth\.uid/);
});
