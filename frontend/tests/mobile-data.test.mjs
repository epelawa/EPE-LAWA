import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  addUsage,
  attribute,
  dayKey,
  emptyUsage,
  formatBytes,
  measuredSaving,
  normaliseUsage,
  recentDays,
  totalOf,
} from "../apps/mobile/src/features/data/usage-core.ts";
import { thumbUrl } from "../apps/mobile/src/features/data/images-core.ts";
import { lowestVariantManifest, variantsOf } from "../apps/mobile/src/features/live/quality-core.ts";
import { approxDownloadBytes, fileNameFor, formatDuration, percent, toRecording } from "../apps/mobile/src/features/recordings/core.ts";
import { resolveDeepLink } from "../apps/mobile/src/lib/deep-links.ts";
import { androidFingerprints, appleAssociation, assetLinks, APP_LINK_PATHS } from "../apps/main/lib/app-links.ts";

const repoRoot = fileURLToPath(new URL("../../", import.meta.url));
const read = (p) => readFileSync(repoRoot + p, "utf8");
const mobile = (p) => read(`frontend/apps/mobile/${p}`);

// ---- Data usage maths -------------------------------------------------------

test("usage is booked per Lagos day and month, per activity, and pruned", () => {
  const at = Date.UTC(2026, 11, 31, 23, 30); // 00:30 on 1 Jan 2027 in Lagos
  assert.equal(dayKey(at), "2027-01-01");
  let state = emptyUsage(at);
  state = addUsage(state, { category: "news", bytes: 1000, at, cellular: true });
  state = addUsage(state, { category: "radio", bytes: 500, at });
  assert.equal(state.days["2027-01-01"].news, 1000);
  assert.equal(state.months["2027-01"].radio, 500);
  assert.equal(totalOf(state.days["2027-01-01"]), 1500);
  assert.equal(state.cellularDays["2027-01-01"], 1000);
  for (let i = 0; i < 80; i += 1) state = addUsage(state, { category: "news", bytes: 1, at: at + i * 86_400_000 });
  assert.ok(Object.keys(state.days).length <= 62, "days are pruned");
  assert.equal(recentDays(state, at + 79 * 86_400_000, 7).length, 7);
});

test("negative, NaN and junk never corrupt the meter; unreadable files start fresh", () => {
  const state = addUsage(emptyUsage(0), { category: "news", bytes: Number.NaN, at: 0 });
  assert.deepEqual(state.days, {});
  const restored = normaliseUsage({ version: 1, since: 5, days: { "2026-12-01": { news: -5, live: "12", hack: 9 }, "../x": { news: 1 } }, rates: { live: { saver: { bytes: 10, seconds: 20 } } } });
  assert.equal(restored.days["2026-12-01"].news, 0);
  assert.equal(restored.days["2026-12-01"].live, 12);
  assert.equal(restored.days["../x"], undefined);
  assert.equal(restored.rates.live.saver.seconds, 20);
  assert.equal(normaliseUsage("garbage").version, 1);
  assert.equal(normaliseUsage({ version: 2 }).since > 0, true);
});

test("a saving is shown only when BOTH modes were measured long enough — never from estimates", () => {
  let state = emptyUsage(0);
  const at = 1_000_000;
  // 4 minutes each: not enough for radio (5 min minimum) → no figure.
  state = addUsage(state, { category: "radio", bytes: 5_760_000, at, rate: { mode: "normal", seconds: 240 } });
  state = addUsage(state, { category: "radio", bytes: 960_000, at, rate: { mode: "saver", seconds: 240 } });
  assert.equal(measuredSaving(state, "radio"), null);
  // Estimated bytes never count toward rates.
  state = addUsage(state, { category: "radio", bytes: 99_999_999, at, estimated: true, rate: { mode: "normal", seconds: 9999 } });
  assert.equal(measuredSaving(state, "radio"), null);
  assert.deepEqual(state.estimated, ["radio"]);
  // Another 2 minutes each → 6 minutes measured in both modes.
  state = addUsage(state, { category: "radio", bytes: 2_880_000, at, rate: { mode: "normal", seconds: 120 } });
  state = addUsage(state, { category: "radio", bytes: 480_000, at, rate: { mode: "saver", seconds: 120 } });
  const saving = measuredSaving(state, "radio");
  assert.ok(saving);
  assert.equal(saving.percent, 83); // 192 → 32 kbit/s
  assert.equal(measuredSaving(state, "live"), null);
});

test("counter deltas: exact download bytes first, then the running activity", () => {
  assert.deepEqual(attribute(1000, 300, { live: false, radio: true, foreground: true }), [{ category: "downloads", bytes: 300 }, { category: "radio", bytes: 700 }]);
  assert.deepEqual(attribute(1000, 0, { live: true, radio: true, foreground: true }), [{ category: "live", bytes: 1000 }]);
  assert.deepEqual(attribute(1000, 0, { live: false, radio: false, foreground: false }), [{ category: "other", bytes: 1000 }]);
  assert.deepEqual(attribute(100, 500, { live: false, radio: false, foreground: true }), [{ category: "downloads", bytes: 100 }]);
  assert.equal(formatBytes(1536), "1.5 KB");
  assert.equal(formatBytes(5 * 1024 * 1024), "5.0 MB");
});

// ---- Data Saver pictures ----------------------------------------------------

test("Data Saver pictures go through our resizer only for our own media", () => {
  const base = "https://pub-x.r2.dev";
  const site = "https://epelawa.com";
  assert.equal(thumbUrl(`${base}/news/a b.jpg`, 480, false, base, site), `${base}/news/a b.jpg`);
  assert.equal(thumbUrl(`${base}/news/a%20b.jpg`, 480, true, base, site), `${site}/api/media/thumb?key=news%2Fa%20b.jpg&w=480`);
  assert.equal(thumbUrl("https://elsewhere.example/x.jpg", 480, true, base, site), "https://elsewhere.example/x.jpg");
  assert.equal(thumbUrl(null, 480, true, base, site), null);
  const route = read("frontend/apps/main/app/api/media/thumb/route.ts");
  assert.match(route, /publicMediaUrl\(key\)/, "only R2 keys — never an arbitrary URL (no open proxy)");
  assert.match(route, /WIDTHS = new Set\(\[320, 480, 720\]\)/);
  assert.match(route, /"Cache-Control": THUMB_CACHE/);
  assert.match(read("frontend/apps/main/lib/thumb-cache.ts"), /THUMB_CACHE = "public, max-age=604800, s-maxage=2592000/, "CDN caches each size so the server resizes rarely");
  assert.match(route, /small\.bytes\.byteLength >= input\.byteLength\) return original\("not_smaller"\)/, "never bigger than the original");
});

// ---- Live lowest quality ----------------------------------------------------

const MASTER = `#EXTM3U
#EXT-X-VERSION:6
#EXT-X-INDEPENDENT-SEGMENTS
#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="group_audio",NAME="original",DEFAULT=YES,URI="stream_t1.m3u8"
#EXT-X-STREAM-INF:RESOLUTION=1280x720,CODECS="avc1.4d401f,mp4a.40.2",BANDWIDTH=3000000,AUDIO="group_audio"
stream_t5.m3u8
#EXT-X-STREAM-INF:RESOLUTION=426x240,CODECS="avc1.42c015,mp4a.40.2",BANDWIDTH=280000,AUDIO="group_audio"
stream_t2.m3u8
#EXT-X-STREAM-INF:RESOLUTION=854x480,CODECS="avc1.4d401e,mp4a.40.2",BANDWIDTH=1100000,AUDIO="group_audio"
https://customer-x.cloudflarestream.com/abc/manifest/stream_t3.m3u8
`;

test("Data Saver Live keeps only the lowest rendition, with absolute URIs", () => {
  const base = "https://customer-x.cloudflarestream.com/abc/manifest/video.m3u8";
  assert.equal(variantsOf(MASTER, base).length, 3);
  const out = lowestVariantManifest(MASTER, base);
  assert.ok(out);
  assert.equal(out.bandwidth, 280000);
  assert.match(out.manifest, /^#EXTM3U/);
  assert.match(out.manifest, /RESOLUTION=426x240/);
  assert.doesNotMatch(out.manifest, /1280x720|854x480/);
  assert.match(out.manifest, /\nhttps:\/\/customer-x\.cloudflarestream\.com\/abc\/manifest\/stream_t2\.m3u8\n/);
  assert.match(out.manifest, /URI="https:\/\/customer-x\.cloudflarestream\.com\/abc\/manifest\/stream_t1\.m3u8"/);
  assert.equal(lowestVariantManifest("not a playlist", base), null);
  assert.equal(lowestVariantManifest("#EXTM3U\n#EXTINF:4,\nseg1.ts\n", base), null, "media playlists are played as they are");
  assert.equal(lowestVariantManifest(MASTER.replace("stream_t2.m3u8", "http://insecure/x.m3u8").replace("stream_t5.m3u8", "http://a/b").replace("https://customer-x.cloudflarestream.com/abc/manifest/stream_t3.m3u8", "http://c/d"), base), null);
  const player = mobile("src/features/live/live-player.tsx");
  assert.match(player, /liveSource\(hls, true\)/);
  assert.match(player, /setLiveActive\(isPlaying/);
});

// ---- Live on Home -----------------------------------------------------------

test("Live on Home autoplays muted only while visible, has pause/mute, hides when ended", () => {
  const home = mobile("src/features/live/home-live.tsx");
  assert.match(home, /useState\(true\)/);
  assert.match(home, /const mounted = canPlay && focused && foreground;/);
  assert.match(home, /if \(status === "ended"\) return null;/);
  assert.match(home, /if \(!broadcast\) return null;/);
  assert.match(home, /pausedBroadcasts/);
  assert.match(home, /label=\{muted \? "Turn sound on" : "Mute"\}/);
  assert.match(home, /"Pause live video"/);
  assert.match(home, /Live video uses data\. Downloads in Past shows play offline\./);
  const screen = mobile("app/(tabs)/home/index.tsx");
  assert.match(screen, /<HomeLive \/>\s*<LiveStrip \/>/);
  assert.match(screen, /key: "live", label: "Live"/);
  assert.match(screen, /refetchInterval: saver \? false : 5 \* 60 \* 1000/);
});

// ---- Past shows -------------------------------------------------------------

test("past-show rows are validated; only Cloudflare audio downloads are accepted", () => {
  const id = "0b9d2c62-7f1f-4a40-9a51-2f0f3b1c9a10";
  const good = { id, title: " Morning news ", audio_url: `https://customer-ab12.cloudflarestream.com/${"a".repeat(32)}/downloads/audio.m4a`, recorded_at: "2026-12-01T09:00:00Z", expires_at: "2026-12-31T09:00:00Z", duration_seconds: 3725 };
  const show = toRecording(good);
  assert.equal(show?.title, "Morning news");
  assert.equal(show?.durationSeconds, 3725);
  assert.equal(toRecording({ ...good, audio_url: "https://evil.example/audio.m4a" }), null);
  assert.equal(toRecording({ ...good, id: "../../etc" }), null);
  assert.equal(formatDuration(3725), "1:02:05");
  assert.equal(formatDuration(65), "1:05");
  assert.equal(approxDownloadBytes(3600), 57_600_000);
  assert.equal(percent(50, 200), 25);
  assert.equal(percent(5, 0), 0);
  assert.equal(fileNameFor(id), `${id}.m4a`);
  assert.doesNotMatch(fileNameFor("../../x"), /[./]{2}|\//, "no path tricks in file names");
});

test("past shows: progress, size, cancel, delete, offline playback and clear labels", () => {
  const downloads = mobile("src/features/recordings/downloads.ts");
  assert.match(downloads, /File\.downloadFileAsync\(show\.audioUrl, target/);
  assert.match(downloads, /onProgress:/);
  assert.match(downloads, /signal: controller\.signal/);
  assert.match(downloads, /noteDownloadBytes\(/);
  assert.match(downloads, /entry instanceof File && !saved\[id\]\) entry\.delete\(\)/, "partial files are tidied on launch");
  const screen = mobile("app/past-shows.tsx");
  for (const text of ["Live needs data. Downloads are recordings", "Delete all", "Cancel download of", "Playing offline · no data", "of ${formatBytes(progress.total)}"]) assert.ok(screen.includes(text), text);
  assert.match(screen, /export \{ RouteErrorBoundary as ErrorBoundary \}/);
  const player = mobile("src/features/recordings/player.ts");
  assert.match(player, /radioHooks\.beforePlay = stopShowPlayback;/);
  assert.match(mobile("src/features/radio/store.ts"), /radioHooks\.beforePlay\(\);/);
});

test("live_recordings migration: public sees ready + unexpired only, staff manage", () => {
  const sql = read("backend/supabase/migrations/20261218090000_live_recordings.sql");
  assert.match(sql, /enable row level security/);
  assert.match(sql, /for select to anon, authenticated\s+using \(status = 'ready' and expires_at > now\(\)\)/);
  assert.match(sql, /has_capability\('article\.publish'\)/);
  assert.match(sql, /cloudflarestream/);
  const actions = read("frontend/apps/admin/app/(protected)/live/actions.ts");
  assert.match(actions, /p_capability: "admin\.access"/);
  assert.match(actions, /createAudioDownload/);
  assert.match(read("frontend/apps/admin/lib/navigation.ts"), /"\/live": \["admin\.access"\]/);
});

// ---- Data usage screen and Data Saver --------------------------------------

test("Data usage screen: activities, day and month, reset, measured-only savings", () => {
  const screen = mobile("app/data-usage.tsx");
  assert.match(screen, /measuredSaving\(usage, category\)/);
  assert.match(screen, /Not measured yet/);
  assert.match(screen, /Reset data usage/);
  assert.match(screen, /"This month"/);
  assert.match(screen, /Savings are never shown from estimates/);
  assert.match(screen, /export \{ RouteErrorBoundary as ErrorBoundary \}/);
  const meter = mobile("src/features/data/meter.ts");
  assert.match(meter, /appTotalBytes\(\)/);
  assert.doesNotMatch(meter, /fetch\(|siteRequest|supabase/, "the meter never makes a network request");
  const native = mobile("modules/epe-traffic/android/src/main/java/expo/modules/epetraffic/EpeTrafficModule.kt");
  assert.match(native, /TrafficStats\.getUidRxBytes\(uid\)/);
  assert.match(native, /TrafficStats\.getUidTxBytes\(uid\)/);
  const saver = mobile("src/features/data/saver.ts");
  assert.match(saver, /refetchOnWindowFocus: !enabled/);
  assert.match(saver, /staleTime: enabled \? 15 \* 60 \* 1000/);
  const radio = mobile("src/features/radio/store.ts");
  assert.match(radio, /lowDataUrl\(station, RADIO_LOW_DATA_BASE\)/);
});

// ---- Deep links / App Links ------------------------------------------------

test("App Links: website URLs open the matching app screen; others stay on the website", () => {
  assert.equal(resolveDeepLink("https://epelawa.com/news/fish-market"), "/article/fish-market");
  // The forum is gone: old forum links open the Square chat hub.
  assert.equal(resolveDeepLink("https://epelawa.com/forum/thread/roads-1"), "/(tabs)/square");
  assert.equal(resolveDeepLink("https://epelawa.com/business-directory/mama-put"), "/business/mama-put");
  assert.equal(resolveDeepLink("https://epelawa.com/who-is-who/ade"), "/person/ade");
  assert.equal(resolveDeepLink("https://epelawa.com/live"), "/live");
  assert.equal(resolveDeepLink("https://epelawa.com/map"), "/map-ai");
  assert.equal(resolveDeepLink("https://epelawa.com/radio"), "/(tabs)/radio");
  assert.equal(resolveDeepLink("https://epelawa.com/events"), "/events");
  assert.equal(resolveDeepLink("https://evil.example/news/x"), null);
  assert.equal(resolveDeepLink("epelawa://past-shows"), "/past-shows");
  // Member profiles, chats and group invites (website and in-app scheme).
  assert.equal(resolveDeepLink("https://epelawa.com/members/ade_ola"), "/member/ade_ola");
  assert.equal(resolveDeepLink("epelawa://member/ade_ola"), "/member/ade_ola");
  assert.equal(resolveDeepLink("https://epelawa.com/messages"), "/(tabs)/square");
  assert.equal(resolveDeepLink("https://epelawa.com/chats/2b7c0b52-7f0e-4a51-9b4e-3a3f8b8e9c11"), "/chats/2b7c0b52-7f0e-4a51-9b4e-3a3f8b8e9c11");
  assert.equal(resolveDeepLink("https://epelawa.com/chats/not-a-conversation"), "/(tabs)/square");
  assert.equal(resolveDeepLink("https://epelawa.com/join/Ab3dE6gH9k"), "/chat-join/Ab3dE6gH9k");
  assert.equal(resolveDeepLink("https://epelawa.com/join/x"), null);
  assert.equal(resolveDeepLink("https://epelawa.com/members/bad%20name"), null);
  assert.ok(APP_LINK_PATHS.includes("/members/*") && APP_LINK_PATHS.includes("/chats/*") && APP_LINK_PATHS.includes("/join/*"), "profiles, chats and invites are universal links");
  const intent = mobile("app/+native-intent.tsx");
  assert.match(intent, /auth\\\/callback/);
  assert.match(intent, /return "\/";/);
  const app = JSON.parse(mobile("app.json")).expo;
  const filter = app.android.intentFilters.find((f) => f.autoVerify);
  assert.ok(filter, "an autoVerify intent filter exists");
  const hosts = filter.data.map((d) => d.host);
  assert.ok(hosts.every((h) => h === "epelawa.com"), "never www");
  assert.ok(filter.data.some((d) => d.pathPrefix === "/events"), "event pages are verified on Android");
  assert.ok(filter.data.some((d) => d.pathPrefix === "/members/") && filter.data.some((d) => d.pathPrefix === "/chats") && filter.data.some((d) => d.pathPrefix === "/join/"), "profiles, chats and invites are verified on Android");
  assert.ok(APP_LINK_PATHS.includes("/events"), "event pages are included in iOS universal links");
  assert.ok(app.ios.associatedDomains.includes("applinks:epelawa.com"));
});

test("assetlinks.json lists the package and the keys from ANDROID_CERT_SHA256 only; iOS file only with a Team ID", () => {
  const [entry] = assetLinks({});
  assert.equal(entry.target.package_name, "com.epelawa.mobile");
  assert.deepEqual(entry.target.sha256_cert_fingerprints, [], "no key is hard-coded in the repo");
  const upload = "AB:".repeat(31) + "CD";
  const play = "12:".repeat(31) + "EF";
  assert.deepEqual(androidFingerprints({ ANDROID_CERT_SHA256: ` ${upload.toLowerCase()} , junk, ${play}, ${upload} ` }), [upload, play]);
  assert.doesNotMatch(read("frontend/apps/main/lib/app-links.ts"), /([0-9A-F]{2}:){31}[0-9A-F]{2}/, "no fingerprint literal in code");
  assert.equal(appleAssociation({}), null);
  const ios = appleAssociation({ APPLE_TEAM_ID: "abcde12345" });
  assert.deepEqual(ios.applinks.details[0].appIDs, ["ABCDE12345.com.epelawa.mobile"]);
  assert.equal(ios.applinks.details[0].components.length, APP_LINK_PATHS.length);
  assert.ok(existsSync(repoRoot + "frontend/apps/main/app/.well-known/assetlinks.json/route.ts"));
  assert.match(read("frontend/apps/main/lib/maintenance.ts"), /\/\.well-known\//);
});
