// Turn 115: Phase E (account flows), G (small phones), H (review) and F (iOS).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const root = new URL("../../", import.meta.url);
const read = (path) => readFileSync(new URL(path, root), "utf8");
const mobile = (path) => read(`frontend/apps/mobile/${path}`);

test("E: sign-in messages point to the real recovery paths (codes, not links; Google accounts)", () => {
  const queries = mobile("src/features/auth/queries.ts");
  assert.doesNotMatch(queries, /Follow the link/, "the system sends 6-digit codes, not links");
  assert.match(queries, /Tap “Forgot password\?” for a 6-digit code — it confirms your email/);
  assert.match(queries, /If you joined with Google, use Continue with Google\./);
  // The reset code really confirms the email (so the hint is honest).
  assert.match(read("frontend/apps/main/app/api/auth/mobile/route.ts"), /updateUserById\(result\.userId, \{ password, email_confirm: true \}\)/);
});

test("G: small phones keep whole button labels, stack long dialog actions and fit chat bubbles", () => {
  const button = mobile("src/components/ui/button.tsx");
  assert.match(button, /export const NARROW_PHONE = 380;/);
  assert.match(button, /narrow && size !== "sm" && styles\.mdNarrow/);
  assert.match(button, /numberOfLines=\{1\} adjustsFontSizeToFit minimumFontScale=\{0\.8\}/);
  const dialog = mobile("src/components/ui/dialog.tsx");
  assert.match(dialog, /const stacked = request\.actions\.length > 2 \|\| \(narrow && request\.actions\.some\(\(action\) => action\.label\.length > 9\)\);/);
  const parts = mobile("src/features/chat/components/message-parts.tsx");
  for (const key of ["voice", "poll"]) {
    const width = Number(new RegExp(`${key}: \\{[^}]*minWidth: (\\d+)`).exec(parts)?.[1]);
    assert.ok(width > 0 && width <= 200, `${key} bubble fits a 320 dp phone (${width})`);
  }
  assert.match(mobile("app/chat-join/[code].tsx"), /<ScrollView contentContainerStyle=\{\{ paddingBottom: insets\.bottom \+ spacing\.xl \}\} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>/);
});

test("F: every iOS permission the app uses has its own explanation, plus background modes and a privacy manifest", () => {
  const app = JSON.parse(mobile("app.json")).expo;
  const plist = app.ios.infoPlist;
  for (const key of ["NSLocationWhenInUseUsageDescription", "NSLocationAlwaysAndWhenInUseUsageDescription", "NSCameraUsageDescription", "NSPhotoLibraryUsageDescription", "NSMicrophoneUsageDescription", "NSSpeechRecognitionUsageDescription", "NSFaceIDUsageDescription", "NSContactsUsageDescription"]) {
    assert.ok(typeof plist[key] === "string" && plist[key].includes("EPE LAWA") && !plist[key].includes("$(PRODUCT_NAME)"), key);
  }
  const plugin = (name) => app.plugins.find((entry) => (Array.isArray(entry) ? entry[0] : entry) === name);
  for (const name of ["expo-local-authentication", "expo-camera", "expo-contacts", "expo-apple-authentication"]) assert.ok(plugin(name), `${name} plugin listed`);
  const location = plugin("expo-location")[1];
  assert.equal(location.isIosBackgroundLocationEnabled, true, "journey guidance continues with the screen locked");
  // Android never requests background location: a running foreground service counts as
  // foreground access with the screen off (see src/features/journey/store.ts), so Google
  // Play sees no ACCESS_BACKGROUND_LOCATION permission at all.
  assert.equal(location.isAndroidBackgroundLocationEnabled, false);
  assert.equal(location.isAndroidForegroundServiceEnabled, true, "Android journey notification stays");
  assert.equal(plugin("expo-audio")[1].enableBackgroundPlayback, true, "radio keeps playing when the phone locks");
  assert.equal(app.ios.privacyManifests.NSPrivacyTracking, false);
  assert.ok(app.ios.privacyManifests.NSPrivacyAccessedAPITypes.some((entry) => entry.NSPrivacyAccessedAPIType === "NSPrivacyAccessedAPICategoryUserDefaults"));
  assert.ok(app.android.blockedPermissions.includes("android.permission.WRITE_CONTACTS"), "contacts are only read");
  assert.equal(app.version, "1.0.0", "the version is never raised by hand");
});

test("F: Sign in with Apple is native, nonce-protected and shown first on iPhone (guideline 4.8)", () => {
  const apple = mobile("src/features/auth/apple.ts");
  assert.match(apple, /digestStringAsync\(CryptoDigestAlgorithm\.SHA256, nonce\)/);
  assert.match(apple, /signInWithIdToken\(\{ provider: "apple", token: credential\.identityToken, nonce \}\)/);
  assert.match(apple, /"ERR_REQUEST_CANCELED"\) return "cancelled"/);
  assert.match(apple, /ensure_my_profile/);
  const button = mobile("src/components/auth/google-button.tsx");
  assert.ok(button.indexOf("<AppleButton") < button.indexOf("<Pressable onPress={() => void onPress()}"), "Apple above Google");
  assert.match(button, /AppleAuthenticationButton/);
  assert.equal(JSON.parse(mobile("app.json")).expo.ios.usesAppleSignIn, true);
  assert.ok(JSON.parse(mobile("package.json")).dependencies["expo-apple-authentication"]);
});

test("F: iPhone Google uses a URL scheme only when an iOS client is configured", () => {
  const config = mobile("app.config.js");
  assert.match(config, /EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID/);
  assert.match(config, /com\.googleusercontent\.apps\.\$\{match\[1\]\}/);
  assert.match(config, /IOSConfig\.Scheme\.appendScheme/);
});

test("F: the store-policy switch hides listing prices on iPhone until the owner turns it on", () => {
  const migration = read("backend/supabase/migrations/20270121090000_store_policy.sql");
  assert.match(migration, /\('store\.policy', '\{"ios_listing_prices": false\}'::jsonb, true\)/);
  assert.match(migration, /k <> 'ios_listing_prices'/);
  const policy = mobile("src/features/listings/store-policy.ts");
  assert.match(policy, /if \(os !== "ios"\) return true;/, "Android and the website are never affected");
  assert.match(policy, /if \(error\) return DEFAULT_STORE_POLICY;/, "unreadable = hidden on iPhone");
  const submit = mobile("app/business/submit.tsx");
  assert.match(submit, /\{prices \? \(\s*<>\s*<Section title="Listing plan \*"/);
  assert.match(submit, /negotiate: true, custom: draft\.plan\.custom\.trim\(\)\.length >= 5 \? draft\.plan\.custom : IOS_PLAN_NOTE/);
  const card = mobile("src/features/listings/order-card.tsx");
  assert.match(card, /\{prices && owing > 0 && \(status/, "no bank details on iPhone while off");
  assert.match(card, /!prices \? AGREED_WITH_ADMIN/);
  assert.match(mobile("app/my-businesses.tsx"), /prices && plan\.price_kobo > 0/);
  assert.match(mobile("app/admin/app-update.tsx"), /p_key: "store\.policy", p_value: \{ ios_listing_prices: next \}/);
  assert.match(read("frontend/apps/admin/app/(protected)/settings/app-update-actions.ts"), /p_key: "store\.policy"/);
});

test("F: iOS builds are manual only and never tag a release", () => {
  const flow = read(".github/workflows/ios-release.yml");
  assert.match(flow, /^on:\n  workflow_dispatch:/m);
  assert.doesNotMatch(flow, /^\s+push:|pull_request|tags:/m);
  assert.match(flow, /eas build --profile production --platform ios --non-interactive --no-wait \$SUBMIT/);
  assert.doesNotMatch(flow, /git tag "|git push/, "reads tags, never creates or pushes one");
  assert.match(flow, /contents: read/);
});
