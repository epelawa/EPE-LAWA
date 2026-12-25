import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import assert from "node:assert/strict";
import { MAX_RELOADS, WINDOW_MS, mayReload, recentReloads, withReload } from "../apps/mobile/src/lib/recovery-core.ts";
import { INACTIVITY_LIMIT_MS, TOUCH_EVERY_MS, isInactive, shouldTouch } from "../apps/mobile/src/features/auth/session-policy-core.ts";

const repoRoot = fileURLToPath(new URL("../../", import.meta.url));
const read = (p) => readFileSync(repoRoot + p, "utf8");
const mobile = (p) => read(`frontend/apps/mobile/${p}`);
const main = (p) => read(`frontend/apps/main/${p}`);
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

// ---- Retry recovery (item 8) -----------------------------------------------

test("Retry reloads at most twice in three minutes, so it can never loop", () => {
  assert.equal(MAX_RELOADS, 2);
  assert.equal(WINDOW_MS, 3 * 60_000);
  const t0 = 1_000_000;
  let log = null;
  assert.equal(mayReload(log, t0), true);
  log = withReload(log, t0);
  assert.equal(mayReload(log, t0 + 10_000), true);
  log = withReload(log, t0 + 10_000);
  assert.equal(mayReload(log, t0 + 20_000), false, "third reload inside the window is refused");
  assert.equal(mayReload(log, t0 + 10_000 + WINDOW_MS), true, "allowed again once the window has passed");
  // Corrupt or hostile log files never block recovery forever or crash it.
  assert.equal(mayReload({ at: "nope" }, t0), true);
  assert.equal(mayReload({ at: [t0 + 999_999, t0 + 999_999] }, t0), true, "future timestamps are ignored");
  assert.deepEqual(recentReloads(undefined, t0), []);
  assert.ok(withReload({ at: [1, 2, 3, 4, 5] }, t0).at.length <= MAX_RELOADS);
});

test("Retry clears caches only: never sign-in, downloads, saved stories or settings", () => {
  const recovery = code(mobile("src/lib/recovery.ts"));
  assert.match(recovery, /dropOfflineSnapshot\(\)/);
  assert.match(recovery, /queryClient\.clear\(\)/);
  assert.match(recovery, /Image\.clearDiskCache\(\)/);
  assert.match(recovery, /new Directory\(Paths\.cache\)/);
  assert.match(recovery, /if \(!mayReload\(log, now\)\) return "gave-up";/);
  assert.match(recovery, /reloadAppAsync\(/);
  for (const banned of [/SecureStore/, /signOut/, /Paths\.document/, /recordings/i, /saved/i, /removeItem/, /\.delete\(\)[^;]*document/]) {
    assert.doesNotMatch(recovery, banned, `recovery.ts must not touch ${banned}`);
  }
  // Downloads live in documents, never in the cache folder that Retry empties.
  assert.match(mobile("src/features/recordings/downloads.ts"), /new Directory\(Paths\.document, "recordings"\)/);
  assert.match(mobile("src/lib/storage.ts"), /new File\(Paths\.document, `epelawa-\$\{name\}\.json`\)/);
});

test("both error screens use the cache-clearing Retry and stop offering it after giving up", () => {
  for (const file of ["src/components/ui/route-error.tsx", "src/components/ui/error-boundary.tsx"]) {
    const src = mobile(file);
    assert.match(src, /import \{ recoverAndReload \} from "\.\.\/\.\.\/lib\/recovery";/, file);
    assert.match(src, /label="Retry"/, file);
    assert.match(src, /signed in/, `${file} tells people they stay signed in`);
  }
  assert.match(mobile("src/components/ui/route-error.tsx"), /\{gaveUp \? null : <Button label="Retry"/);
});

test("an offline snapshot written by a different app build is dropped, not restored", () => {
  const cache = mobile("src/lib/offline-cache.ts");
  assert.match(cache, /version: APP_BUILD_ID/);
  assert.match(cache, /export function dropOfflineSnapshot/);
  assert.match(mobile("src/lib/config.ts"), /APP_BUILD_ID/);
});

// ---- Sessions and Google sign-in (item 6) ----------------------------------

test("members are signed out locally only after 7 days without opening the app", () => {
  assert.equal(INACTIVITY_LIMIT_MS, 7 * 24 * 60 * 60 * 1000);
  const now = Date.UTC(2026, 11, 10);
  assert.equal(isInactive(now - INACTIVITY_LIMIT_MS + 60_000, now), false, "6 days 23:59 is still active");
  assert.equal(isInactive(now - INACTIVITY_LIMIT_MS - 60_000, now), true, "just over 7 days signs out");
  assert.equal(isInactive(null, now), false, "unknown last-active never signs anyone out");
  assert.equal(isInactive(Number.NaN, now), false);
  assert.equal(isInactive(now + 10 * 60_000, now), false, "a clock moved backwards is treated leniently");
  // The last-active file is written rarely (no flood of writes).
  assert.equal(shouldTouch(undefined, now), true);
  assert.equal(shouldTouch(now - TOUCH_EVERY_MS + 1, now), false);
  assert.equal(shouldTouch(now - TOUCH_EVERY_MS, now), true);
});

test("the auth store applies the inactivity rule before restoring a session", () => {
  const auth = mobile("src/stores/auth.ts");
  assert.match(auth, /if \(await sessionExpiredByInactivity\(\)\)/);
  assert.match(auth, /touchActive\(\);/);
  assert.match(auth, /watchActivity\(\);/);
});

test("Google sign-in on Android is the native sheet only, never a browser (turn 115)", () => {
  const google = mobile("src/features/auth/google.ts");
  assert.match(google, /signInWithIdToken\(\{ provider: "google", token: idToken \}\)/);
  assert.match(google, /const wanted = Platform\.OS === "android" \|\| \(Platform\.OS === "ios" && Boolean\(GOOGLE_IOS_CLIENT_ID\)\);/);
  assert.match(google, /if \(native === "signed_in" \|\| native === "cancelled"\) return native;/);
  assert.match(google, /code === "10" \|\| code === "DEVELOPER_ERROR"/);
  // Every Android failure becomes a plain message; the browser is reachable only on iOS without a native client.
  assert.match(google, /if \(Platform\.OS === "android" \|\| native !== "unavailable"\) \{\s*throw new AppError/);
  assert.ok(google.indexOf('if (Platform.OS === "android" || native !== "unavailable")') < google.indexOf("return signInWithGoogleInBrowser();"));
  // The OAuth client ID is public configuration, not an API credential. Pin it
  // independently: google-services.json must be injected by the build, not read
  // from the repository by tests. Provider-side project alignment is a release check.
  const firebaseWeb = "751874381073-pjh9847itoo5u8dsmkbmdf5aadms69c1.apps.googleusercontent.com";
  assert.ok(google.includes(`"${firebaseWeb}"`), "native server client retains its public Firebase OAuth audience");
  assert.match(google, /webClientId: GOOGLE_NATIVE_SERVER_CLIENT_ID,/);
  assert.match(google, /lastGoogleFailure = \{ result, code, at: Date\.now\(\) \}/);
  assert.doesNotMatch(google.match(/GOOGLE_FAILURE_COPY[\s\S]*?\};/)[0], /DEVELOPER_ERROR|SHA|OAuth|client/i, "no technical words for members");
  // The installed build's signing fingerprint is readable on the phone (Account → long press the version).
  assert.match(mobile("modules/epe-traffic/android/src/main/java/expo/modules/epetraffic/EpeTrafficModule.kt"), /MessageDigest\.getInstance\("SHA-1"\)/);
  assert.match(mobile("app/account.tsx"), /onLongPress=\{Platform\.OS === "android" \? \(\) => void showSignature\(\) : undefined\}/);
  assert.match(google, /redirectTo: GOOGLE_REDIRECT, skipBrowserRedirect: true/);
  assert.match(google, /GOOGLE_REDIRECT = "epelawa:\/\/auth\/callback"/);
  assert.match(mobile("app/auth/callback.tsx"), /completeGoogleRedirect/);
  assert.match(google, /statusCodes\.SIGN_IN_CANCELLED/);
  assert.doesNotMatch(google, /client_secret|GOCSPX-/i, "no OAuth client secret in the app");
  const pkg = JSON.parse(mobile("package.json"));
  assert.ok(pkg.dependencies["@react-native-google-signin/google-signin"]);
  const app = JSON.parse(mobile("app.json"));
  assert.ok(app.expo.plugins.includes("@react-native-google-signin/google-signin"), "Expo must run the package config plugin during prebuild");
});

// ---- Sharing (item 4) -------------------------------------------------------

test("photo shares send the real picture type and live links have real previews", () => {
  const sheet = mobile("src/components/ui/share-sheet.tsx");
  assert.match(sheet, /if \(path\.endsWith\("\.webp"\)\) return \{ ext: "webp", mime: "image\/webp" \};/);
  assert.match(sheet, /mimeType: imageType\(r\.imageUrl!\)\.mime/);
  assert.match(mobile("app/person/[slug].tsx"), /siteLink\(`\/who-is-who\//);
  const live = main("app/live/page.tsx");
  assert.match(live, /export async function generateMetadata/);
  assert.match(live, /LIVE: /);
});

// ---- Frosted glass (item 5) -------------------------------------------------

test("glass blurs only where it is cheap and falls back to a solid tint elsewhere", () => {
  const glass = mobile("src/components/ui/glass.tsx");
  assert.match(glass, /if \(reduce\) return false;/, "respects Reduce transparency");
  assert.match(glass, /Number\(Platform\.Version\) >= 31 && Boolean\(target\)/, "Android blur only on 12+ with a blur source");
  assert.match(glass, /blurMethod="dimezisBlurViewSdk31Plus"/);
  assert.match(mobile("app/_layout.tsx"), /<BlurTargetView ref=\{glassTarget\}/);
  assert.match(mobile("src/components/ui/mini-player.tsx"), /<GlassFill/);
  for (const file of ["src/components/ui/sheet.tsx", "src/components/ui/dialog.tsx"]) {
    assert.doesNotMatch(mobile(file), /experimentalBlurMethod/, `${file} must not blur on old Android`);
  }
});
