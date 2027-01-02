import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import assert from "node:assert/strict";

const mobileRoot = fileURLToPath(new URL("../apps/mobile/", import.meta.url));
const mainRoot = fileURLToPath(new URL("../apps/main/", import.meta.url));
const mobile = (p) => readFileSync(mobileRoot + p, "utf8");
const main = (p) => readFileSync(mainRoot + p, "utf8");

test("tab icons resolve for expo-router's folder routes (no fallback dots)", () => {
  const bar = mobile("src/components/ui/tab-bar.tsx");
  assert.match(bar, /export function tabKey/);
  assert.match(bar, /ICONS\[tabKey\(route\.name\)\]/);
  assert.ok(!/ICONS\[route\.name\]/.test(bar), "raw route.name lookup misses 'home/index'");
});

test("the status bar strip blends with the top of each screen", () => {
  const layout = mobile("app/_layout.tsx");
  const scrim = mobile("src/components/ui/status-bar-scrim.tsx");
  assert.match(layout, /<StatusBarScrim launching=\{!splashDone\} \/>/);
  assert.ok(!/StatusBar style="dark"/.test(layout));
  // Navy mastheads/heroes: navy strip, white icons. Everything else: light strip, dark icons.
  for (const route of ['"(tabs)/home"', '"(tabs)/radio"', '"article/[slug]"', '"chats/[id]"']) assert.ok(scrim.includes(route), route);
  assert.match(scrim, /band: colors\.midnight, icons: "light"/);
  assert.match(scrim, /icons: "dark"/);
  assert.match(scrim, /<StatusBar style=\{tone\.icons\}/);
  assert.match(scrim, /height: insets\.top/);
  assert.match(scrim, /launching \? \{ band: LAUNCH_WHITE, icons: "dark" \}/);
});

test("stopping the radio silences it before the native player is released", () => {
  const store = mobile("src/features/radio/store.ts");
  const release = store.slice(store.indexOf("function releasePlayer"));
  const mute = release.indexOf("current.pause()");
  const remove = release.indexOf("current.remove()");
  assert.ok(mute > -1 && remove > -1 && mute < remove, "pause/mute must come before remove()");
  assert.match(store, /hideMiniPlayer: \(\) => get\(\)\.stop\(\)/);
  assert.match(store, /setSleepTimer/);
});

test("push failures are explained, and a missing Firebase config is not a 'try again'", () => {
  const service = mobile("src/features/notifications/service.ts");
  assert.match(service, /push_not_configured/);
  assert.match(service, /export function pushFailureMessage/);
  const prompt = mobile("src/components/ui/notification-prompt.tsx");
  assert.match(prompt, /pushFailureMessage\(result\.reason\)/);
  const config = mobile("app.config.js");
  assert.match(config, /googleServicesFile/);
  assert.match(config, /GOOGLE_SERVICES_JSON/);
});

test("account lifecycle runs through the website's endpoint with the member's own token", () => {
  const account = mobile("src/features/auth/account.ts");
  for (const intent of ["reset_request", "reset_complete", "change_password", "delete_account"]) {
    assert.match(account, new RegExp(`"${intent}"`));
  }
  assert.match(account, /accessToken: accessToken/);
  assert.ok(!/service_role|sb_secret|admin\.|resetPasswordForEmail|updateUser\(/.test(account));

  const route = main("app/api/auth/mobile/route.ts");
  assert.match(route, /"reset_request", "reset_complete", "change_password", "delete_account"/);
  assert.match(route, /Type DELETE to confirm/);
  assert.match(route, /staff_profiles/);
  assert.match(route, /revokeSessions/);
  assert.match(route, /memberClient\(jwt\)\.rpc\("member_delete_self"/);
  assert.doesNotMatch(route, /db\.auth\.admin\.deleteUser\(user\.id\)/);
  assert.doesNotMatch(route, /purchase records we're required to keep/);
});

test("password reset requests never reveal whether an account exists", () => {
  const route = main("app/api/auth/mobile/route.ts");
  const body = route.slice(route.indexOf("async function resetRequest"), route.indexOf("async function resetComplete"));
  assert.ok(!/cooldown|limited/.test(body.replace(/\/\/.*$/gm, "")), "per-account outcomes must not change the reply");
  assert.match(body, /reply\(200, notice\)/);
});

test("profile screen offers change password, sign out everywhere and delete account", () => {
  const screen = mobile("app/account.tsx");
  assert.match(screen, /\/security\/change-password/);
  assert.match(screen, /\/security\/delete-account/);
  assert.match(screen, /signOutEverywhere/);
  assert.match(screen, /Sign out/);
  for (const p of ["app/security/change-password.tsx", "app/security/delete-account.tsx", "app/saved.tsx"]) {
    assert.ok(existsSync(mobileRoot + p), `missing ${p}`);
  }
  const del = mobile("app/security/delete-account.tsx");
  assert.match(del, /confirm\.trim\(\) === "DELETE"/);
});

test("in-app forgot password keeps the website as a fallback", () => {
  const screen = mobile("app/auth/forgot-password.tsx");
  assert.match(screen, /requestPasswordReset/);
  assert.match(screen, /completePasswordReset/);
  assert.match(screen, /CodeInput/);
  assert.match(screen, /Linking\.openURL\(siteLink\("\/forgot-password"\)\)/);
});

test("the on-phone library is private and stored in the app sandbox", () => {
  const storage = mobile("src/lib/storage.ts");
  assert.match(storage, /Paths\.document/);
  const library = mobile("src/features/library/store.ts");
  assert.match(library, /toggleSaved/);
  assert.match(library, /markRead/);
  assert.match(library, /TEXT_SCALES/);
  assert.ok(!/fetch\(|siteRequest|supabase/.test(library), "the library never leaves the phone");
});

test("launch splash: bold capital company credit, plain one-line tagline", () => {
  const splash = mobile("src/components/ui/animated-splash.tsx");
  assert.match(splash, /SPLASH_CREDIT = "TOYIN KAWOJUE COMMUNICATIONS"/);
  assert.match(splash, /credit: \{ fontFamily: DISPLAY_FONT, fontSize: 22/);
  assert.match(splash, />\s+The voice of Epe Division\s+</);
  assert.doesNotMatch(splash, /volume-high|liveDot|speaker/);
});
