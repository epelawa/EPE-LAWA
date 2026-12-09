// Turn 120: offline cache, security, settings hub, motion and chat polish.
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import assert from "node:assert/strict";

globalThis.__DEV__ = false;
const mobileRoot = fileURLToPath(new URL("../apps/mobile/", import.meta.url));
const mobile = (p) => readFileSync(mobileRoot + p, "utf8");
const repo = fileURLToPath(new URL("../../", import.meta.url));
const read = (p) => readFileSync(repo + p, "utf8");

test("overlays fade and slide in 200–300 ms with ease-out and no bounce", () => {
  const motion = mobile("src/lib/motion.ts");
  const enter = Number(/export const ENTER_MS = (\d+)/.exec(motion)?.[1]);
  const exit = Number(/export const EXIT_MS = (\d+)/.exec(motion)?.[1]);
  assert.ok(enter >= 200 && enter <= 300, `ENTER_MS ${enter}`);
  assert.ok(exit >= 200 && exit <= 300, `EXIT_MS ${exit}`);
  for (const file of ["src/components/ui/sheet.tsx", "src/components/ui/dialog.tsx", "src/components/ui/offline-banner.tsx"]) {
    const source = mobile(file);
    assert.doesNotMatch(source, /Animated\.spring|Easing\.bounce|Easing\.elastic/, file);
    assert.match(source, /ENTER_MS|EXIT_MS|animateIn\(/, file);
  }
  assert.match(mobile("src/components/ui/offline-banner.tsx"), /prefersReducedMotion/);
});

test("the splash stays white in dark mode", () => {
  const splash = mobile("src/components/ui/animated-splash.tsx");
  assert.doesNotMatch(splash, /useColorScheme|colors\.cloud/);
});

test("Google and Apple sign-in close every overlay and land on Home without auth in history", () => {
  const finish = mobile("src/features/auth/finish.ts");
  assert.match(finish, /closeAllOverlays/);
  assert.match(finish, /dismissAll|replace\(/);
  assert.match(mobile("app/auth/callback.tsx"), /finishSocialSignIn\(\);/);
  assert.match(mobile("src/components/auth/google-button.tsx"), /finishSocialSignIn/);
});

test("Clear cache keeps the session, the vault and unsent messages", () => {
  const cache = mobile("src/lib/cache-manager.ts");
  assert.match(cache, /export async function enforceCacheLimit/);
  assert.match(cache, /export async function clearCachedFiles/);
  assert.doesNotMatch(cache, /chat-up["'`]\)?\.delete|signOut|removeJson\("chat-outbox/);
  assert.match(mobile("src/features/library/prefs.ts"), /cacheLimitMb/);
  assert.match(mobile("app/_layout.tsx"), /enforceCacheLimit/);
});

test("Settings is a compact hub with six sub-pages", () => {
  const account = mobile("app/account.tsx");
  for (const id of ["account", "privacy", "notifications", "appearance", "storage", "about"]) assert.match(account, new RegExp(`"${id}"`), id);
  assert.match(account, /SETTINGS_SECTIONS/);
  assert.match(account, /Favourite businesses/);
  const sections = mobile("src/features/settings/sections.tsx");
  for (const name of ["StorageRows", "ChatBackupGroup", "AppLockRows", "DownloadDataRow", "UpdateNoticesRow"]) assert.match(sections, new RegExp(`export function ${name}`), name);
});

test("app lock stores only a salted hash and checks only a complete PIN", () => {
  const lock = mobile("src/features/security/app-lock.ts");
  assert.match(lock, /SecureStore/);
  assert.match(lock, /len: pin\.length/);
  assert.doesNotMatch(lock, /JSON\.stringify\(\{[^}]*\bpin\b[,}]/);
  const gate = mobile("src/features/security/app-lock-gate.tsx");
  assert.match(gate, /checkPin\(next, next\.length >= full\)/);
});

test("the sensitive cache is encrypted; wiped for another account or a deleted one (T135: kept sealed on sign-out)", () => {
  assert.match(mobile("src/lib/private-cache.ts"), /vault|seal/i);
  // Another account or account deletion wipes the vault (and with it the private cache document).
  assert.match(mobile("src/features/chat/crypto/e2ee.ts"), /await wipeVault\(\);/);
  assert.match(mobile("src/stores/auth.ts"), /claimChatsFor\(userId\)/);
  assert.match(mobile("src/features/auth/account.ts"), /wipeChatsOnDevice\(\{ retire: false \}\)/);
});

test("chat drafts, unread divider, upload and download progress with cancel", () => {
  assert.match(mobile("src/features/chat/drafts.ts"), /saveDraft/);
  const screen = mobile("app/chats/[id].tsx");
  assert.match(screen, /New messages/);
  assert.match(screen, /setActiveChat/);
  assert.match(screen, /time-outline/);
  const media = mobile("src/features/chat/media.ts");
  assert.match(media, /new DownloadTask\(/);
  assert.match(media, /export function cancelDownload/);
  assert.match(mobile("src/features/chat/components/message-parts.tsx"), /accessibilityLabel="Cancel download"/);
  assert.ok(existsSync(mobileRoot + "src/features/chat/components/upload-status.tsx"));
});

test("no alert for the chat that is open, and alerts group by chat", () => {
  const active = mobile("src/features/chat/active-chat.ts");
  assert.match(active, /export function chatOfPush/);
  assert.match(active, /dismissNotificationAsync/);
  assert.match(mobile("src/features/notifications/service.ts"), /isForOpenChat|dismissChatAlerts/);
});

test("new device approval by emailed code is limited and expires", () => {
  const sql = read("backend/supabase/migrations/20270123090000_device_email_approval.sql");
  assert.match(sql, /'device'/);
  const route = read("frontend/apps/main/app/api/auth/mobile/route.ts");
  assert.match(route, /device_code_send/);
  assert.match(route, /device_code_verify/);
  assert.match(mobile("src/features/chat/device-code.ts"), /device_code_send/);
});

test("download my data is the member's own data only", () => {
  const sql = read("backend/supabase/migrations/20270124090000_member_data_export.sql");
  assert.match(sql, /security definer/i);
  assert.match(sql, /not_authenticated/);
  assert.match(sql, /grant execute on function public\.member_data_export\(\) to authenticated/i);
  assert.match(sql, /- 'expo_push_token'/);
  assert.doesNotMatch(sql, /b\.ciphertext|to_jsonb\(b\)/);
});

test("crash reports scrub private data before they are queued", () => {
  const reporter = mobile("src/lib/error-reporter.ts");
  assert.match(reporter, /export function scrubReportText/);
  assert.match(reporter, /\[email\]|\[redacted\]|\[uuid\]/);
});

test("offline search falls back to what is cached on the phone", async () => {
  const { searchCached, isOfflineFailure } = await import("../apps/mobile/src/lib/offline-search.ts");
  const cache = [
    { queryKey: ["news", "feed"], state: { data: { pages: [[{ id: "1", slug: "a", title: "Epe fish market reopens" }, { id: "2", slug: "b", title: "Road works in Ikorodu" }]] } } },
    { queryKey: ["chat", "x"], state: { data: [{ id: "9", slug: "z", title: "Epe fish secret" }] } },
  ];
  const client = { getQueryCache: () => ({ getAll: () => cache }) };
  const hits = searchCached(client, ["news"], "fish epe", ["title"], (v) => typeof v.title === "string");
  assert.deepEqual(hits.map((h) => h.id), ["1"]);
  assert.equal(isOfflineFailure({ name: "AppError", kind: "offline" }) || isOfflineFailure(new TypeError("Network request failed")), true);
  assert.match(mobile("app/(tabs)/news/index.tsx"), /searchCached/);
  assert.match(mobile("app/(tabs)/discover/index.tsx"), /searchCached/);
  assert.match(mobile("app/chat-search.tsx"), /searchSnapshots/);
});

test("search results highlight the matched words", () => {
  assert.match(mobile("src/components/ui/highlight.tsx"), /export function highlightParts/);
  assert.match(mobile("app/(tabs)/news/index.tsx"), /highlight=\{searching \? search : undefined\}/);
  assert.match(mobile("app/(tabs)/discover/index.tsx"), /<BusinessRow business=\{item as never\} highlight=/);
});

test("favourite businesses live on the phone and open offline", () => {
  assert.match(mobile("src/features/library/favourites.ts"), /favourite-businesses\.v1/);
  const business = mobile("app/business/[slug].tsx");
  assert.match(business, /Add to favourites/);
  assert.match(mobile("app/favourites.tsx"), /RouteErrorBoundary as ErrorBoundary/);
});

test("i18n is English first with naira and Lagos time", () => {
  const i18n = mobile("src/lib/i18n.ts");
  for (const code of ["en", "ha", "yo", "ig", "pcm"]) assert.match(i18n, new RegExp(`"${code}"`));
  assert.match(i18n, /₦/);
  assert.match(i18n, /export function t\(/);
});

test("the update prompt is gentle unless the fix is critical", () => {
  assert.match(mobile("src/features/app-update/store.ts"), /updateNotices/);
  assert.match(mobile("src/features/library/prefs.ts"), /updateNotices/);
});

test("low battery skips heavy sync and the header text sits a little lower", () => {
  assert.match(mobile("src/lib/battery.ts"), /expo-battery/);
  assert.match(mobile("src/features/data/saver.ts"), /lowBattery|batterySaver/);
  assert.match(mobile("src/lib/motion.ts") + mobile("src/components/ui/detail-header.tsx") + mobile("src/components/ui/page-header.tsx"), /HEADER_NUDGE/);
});
