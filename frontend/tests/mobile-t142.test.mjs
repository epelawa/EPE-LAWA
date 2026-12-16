// T142: a lighter app (thumbnails, cache caps, heavy parts loaded on demand),
// chats that open instantly from the phone's copy, and a guide that covers the app.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import assert from "node:assert/strict";

const repo = fileURLToPath(new URL("../../", import.meta.url));
const read = (path) => readFileSync(`${repo}${path}`, "utf8");
const mobile = (path) => read(`frontend/apps/mobile/${path}`);

const { thumbUrl } = await import("../apps/mobile/src/features/data/images-core.ts");

// ---- B: lighter app -----------------------------------------------------------

test("small pictures always come resized; Data Saver still wins; big covers stay sharp", () => {
  const base = "https://pub-x.r2.dev";
  const site = "https://epelawa.com";
  const url = `${base}/stores/logo.jpg`;
  assert.equal(thumbUrl(url, 320, false, base, site), url, "big pictures without Data Saver: the original");
  assert.equal(thumbUrl(url, 320, false, base, site, true), `${site}/api/media/thumb?key=stores%2Flogo.jpg&w=320&q=70`, "small: resized at quality 70");
  assert.equal(thumbUrl(url, 320, true, base, site, true), `${site}/api/media/thumb?key=stores%2Flogo.jpg&w=320`, "Data Saver: quality 45 (default)");
  assert.equal(thumbUrl("https://elsewhere.example/x.jpg", 320, false, base, site, true), "https://elsewhere.example/x.jpg", "never someone else's picture");

  const route = read("frontend/apps/main/app/api/media/thumb/route.ts");
  assert.match(route, /const QUALITIES = new Set\(\[45, 70\]\);/, "only two qualities, so the CDN keeps few copies");
  assert.match(route, /!WIDTHS\.has\(width\) \|\| !QUALITIES\.has\(quality\)\) return/);
  assert.match(route, /\{ maxSide: width, quality, effort: THUMBNAIL_WEBP_EFFORT \}/);

  assert.match(mobile("src/features/data/images.ts"), /export function smallImageUrl\([\s\S]*?thumbUrl\(url, width, saver, MEDIA_BASE_URL, SITE_ORIGIN, true\)/);
  assert.match(mobile("src/components/ui/avatar.tsx"), /smallImageUrl\(uri, 320, saver\)/, "avatars");
  assert.match(mobile("app/stores/index.tsx"), /smallImageUrl\(publicMediaUrl\(item\.cover_key\), 320, saver\)/, "store list thumbnails");
  assert.match(mobile("app/stores/[slug].tsx"), /smallImageUrl\(publicMediaUrl\(product\.photo_key\), width > 300 \? 720 : 480, saver\)/, "product tiles");
  const itan = mobile("src/features/itan/cards.tsx");
  assert.match(itan, /smallImageUrl\(itanMediaUrl\(story\.cover_key\), 320, saver\)/, "Itan row thumbnails");
  assert.match(itan, /savedImageUrl\(itanMediaUrl\(story\.cover_key\), 720, saver\)/, "the big Itan card follows Data Saver");
});

test("the cache stays inside its limit during long sessions and lets go under memory pressure", () => {
  const manager = mobile("src/lib/cache-manager.ts");
  assert.match(manager, /export const ENFORCE_EVERY_MS = 30 \* 60 \* 1000;/);
  assert.match(manager, /status !== "background" \|\| Date\.now\(\) - lastEnforced < ENFORCE_EVERY_MS/, "checked again when the app is put away");
  assert.match(manager, /AppState\.addEventListener\("memoryWarning"[\s\S]*?Image\.clearMemoryCache\(\)/, "low memory: pictures in memory go");
  assert.match(manager, /export const MAX_USED_ENTRIES = 2_000;/, "the last-used list can't grow forever");
  assert.match(manager, /filter\(\(\[name\]\) => present\.has\(name\)\)/, "stamps of deleted files are dropped");
  assert.match(manager, /KEEP = new Set\(\["chat-up"/, "unsent attachments are never cleared");
  assert.match(mobile("app/_layout.tsx"), /watchCache\(\(\) => void import\("\.\.\/src\/features\/chat\/snapshot"\)[\s\S]*?trimSnapshots\(activeChat\(\)\)/);
  const snapshot = mobile("src/features/chat/snapshot.ts");
  assert.match(snapshot, /export const MEMORY_CHATS = 60;/);
  assert.match(snapshot, /while \(memory\.size > MEMORY_CHATS\)/, "chat copies in memory are bounded (the sealed copy stays)");
  assert.match(snapshot, /export function trimSnapshots\(keep: string \| null\)/);
});

test("heavy parts load when first needed, not with every launch", () => {
  const hooks = mobile("src/features/chat/hooks.ts");
  assert.ok(!/from "\.\/engine"/.test(hooks), "the tab bar's unread counts don't pull in the encryption library");
  assert.match(hooks, /const engine = \(\) => import\("\.\/engine"\);/);
  const actions = mobile("src/features/chat/notification-actions.ts");
  assert.ok(!/from "\.\/engine"/.test(actions));
  assert.match(actions, /const \{ sendContent \} = await import\("\.\/engine"\);/);
  const home = mobile("src/features/live/home-live.tsx");
  assert.ok(!/from "\.\/live-player"/.test(home), "the video player isn't loaded with Home");
  assert.match(home, /const LivePlayer = lazy\(\(\) => import\("\.\/live-player"\)/);
  assert.match(home, /<Suspense fallback=\{<View style=\{styles\.poster\} \/>\}>/);
  const tour = mobile("src/features/tour/coach-tour.tsx");
  assert.ok(!/from "\.\/previews"/.test(tour), "the guide's animations load only when it runs");
  assert.match(tour, /const TourPreviewView = lazy\(/);
  assert.match(tour, /if \(active\) void loadPreviews\(\)/, "fetched as the guide starts");
});

// ---- C: chats open instantly -------------------------------------------------

test("chats open instantly: top chats are read into memory ahead of a tap", () => {
  const snapshot = mobile("src/features/chat/snapshot.ts");
  assert.match(snapshot, /export const WARM_CHATS = 20;/);
  assert.match(snapshot, /export function warmSnapshots\(conversationIds: readonly string\[\], limit = WARM_CHATS\)/);
  assert.match(snapshot, /for \(const id of todo\) await readSnapshot\(id\)/, "one at a time, so the phone stays smooth");
  const hooks = mobile("src/features/chat/hooks.ts");
  assert.match(hooks, /warmSnapshots\(warmKey\.split\(","\)\)/, "as soon as the inbox is known (restored at launch)");
  assert.match(mobile("src/features/chat/components/inbox-item.tsx"), /onPressIn=\{\(\) => \{ void readSnapshot\(row\.id\)/, "touch-down starts reading the tapped chat");
  const screen = mobile("app/chats/[id].tsx");
  assert.match(screen, /const \[initial\] = useState\(\(\) => \(id \? peekSnapshot\(id\) : null\)\);/, "first frame shows the copy in memory");
  assert.match(screen, /useState<UiMessage\[\]>\(\(\) => initial\?\.messages \?\? \[\]\)/);
  const prefetch = mobile("src/features/chat/prefetch.ts");
  assert.match(prefetch, /export const PREFETCH_CHATS = 10;/, "more chats kept fresh in the background");
  assert.match(prefetch, /chatsToPrefetch\(top, kept, PREFETCH_CHATS\)/);
});

// ---- F: a guide that covers almost all of the app ------------------------------

const { TOURS, TOUR_VERSION } = await import("../apps/mobile/src/features/tour/steps.ts");

test("the guide covers the whole app and is shown again once", () => {
  assert.equal(TOUR_VERSION.app, 3, "everyone sees the new guide once");
  const steps = TOURS.app;
  assert.equal(steps.length, 16);
  const covered = steps.flatMap((step) => (step.preview ? [`preview.${step.preview.kind}`] : step.targets.map((t) => t.id)));
  for (const part of ["nav.pill", "nav.rail", "preview.swipe", "home.shortcuts", "preview.news", "nav.square", "preview.chat", "nav.itan", "preview.radio", "nav.discover", "nav.more", "preview.business", "preview.stores", "preview.help", "home.mapai", "home.bell", "nav.me", "preview.settings"]) {
    assert.ok(covered.includes(part), part);
  }
  for (const step of steps) {
    for (const tip of step.preview ? [step.preview] : step.targets) {
      assert.equal(tip.body.split(/[.!?](\s|$)/).filter((p) => p && p.trim()).length, 1, `one sentence: ${tip.body}`);
      assert.ok(tip.body.length <= 110, tip.body);
    }
  }
  // Only real, reachable features are promised.
  assert.match(mobile("app/account.tsx"), /label="Emergency help" note="Call 112 or 767/);
  assert.match(mobile("app/account.tsx"), /<Group label="App lock">/);
  assert.match(mobile("app/account.tsx"), /label="Data saver"/);
  assert.match(mobile("app/stores/[slug].tsx"), /label="Checkout on WhatsApp"/);
  assert.match(mobile("app/(tabs)/home/index.tsx"), /<TourSpot id="home\.shortcuts">\s*<View style=\{styles\.shortcuts\}>/);
});

test("the new previews follow the guide's rules: hand, loops, native driver, still with reduce motion", () => {
  const src = mobile("src/features/tour/previews.tsx");
  for (const name of ["ChatPreview", "StoresPreview", "HelpPreview", "SettingsPreview"]) {
    assert.ok(src.includes(`function ${name}(`), name);
    const kind = name.replace("Preview", "").toLowerCase();
    assert.ok(src.includes(`case "${kind}":\n      return <${name} `), `${kind} is dispatched`);
  }
  assert.ok(!/useNativeDriver: false/.test(src), "native-driver animations only");
  assert.ok(!/toLocaleString/.test(src), "no Intl dependence in the guide");
  assert.match(src, /useState<string \| null>\(reduce \? "❤️" : null\)/, "reduce motion: the finished picture");
  assert.match(src, /new Animated\.Value\(reduce \? 1 : 0\)/);
  assert.match(src, /accessibilityLabel=\{label\}/, "each preview is described for screen readers");
});

// ---- H: What's New -------------------------------------------------------------

test("What's New lists the current update for members, newest first", () => {
  const sheet = mobile("src/features/library/whats-new.tsx");
  const list = sheet.slice(sheet.indexOf("export const WHATS_NEW"), sheet.indexOf("];", sheet.indexOf("export const WHATS_NEW")));
  for (const title of ["Map AI shows where you are", "Read your chats with no data", "Hold a message for the full menu", "Blocked words stop before sending"]) assert.ok(list.includes(title), title);
  assert.ok(list.indexOf("Map AI shows where you are") < list.indexOf("Blocked words stop before sending"), "newest first");
  // Section swipes are on by default (T135); nothing tells members to turn them on.
  assert.match(mobile("src/features/gestures/store.ts"), /GESTURE_DEFAULTS: GesturePrefs = \{ sections: true/);
  assert.doesNotMatch(list, /off unless you turn it on|Turn on swiping between sections/);
  assert.doesNotMatch(list, /Account → /, "the app calls it Me");
  assert.doesNotMatch(list, /admin|Admin|AI desk|broadcaster|owner authority/, "admin tools never appear (T130)");
  assert.match(mobile("app/account.tsx"), /label="Take the app tour"/);
  assert.match(mobile("app/account.tsx"), /<Group label="Data and storage">/);
});
