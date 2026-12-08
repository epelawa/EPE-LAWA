// Turn 118/119: Telegram-style reactions, emoji and stickers, @all, delete with
// no trace, the outbox, group and personal QR codes, dark mode and branded screenshots.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import assert from "node:assert/strict";

globalThis.__DEV__ = false;
const mobileRoot = fileURLToPath(new URL("../apps/mobile/", import.meta.url));
const mobile = (p) => readFileSync(mobileRoot + p, "utf8");
const repo = fileURLToPath(new URL("../../", import.meta.url));
const read = (p) => readFileSync(repo + p, "utf8");

test("@all is tokenized as everyone, never as a user called all", async () => {
  const format = await import("../apps/mobile/src/features/chat/format.ts");
  assert.equal(format.mentionsEveryone("hello @all"), true);
  assert.equal(format.mentionsEveryone("hello @everyone!"), true);
  assert.equal(format.mentionsEveryone("mail me at ade@all.com"), false);
  assert.equal(format.mentionsEveryone("@allison"), false);
  const parts = mobile("src/features/chat/components/message-parts.tsx");
  assert.match(parts, /"everyone"/);
  const composer = mobile("src/features/chat/components/composer.tsx");
  assert.match(composer, /Everyone in this chat/);
  assert.match(composer, /mentionsEveryone\(body\)/, "encrypted groups list every member");
  const sql = read("backend/supabase/migrations/20270122090000_chat_stickers_friends.sql");
  assert.match(sql, /everyone/);
});

test("reactions open as a floating pill above the message, with + for every emoji", async () => {
  const data = await import("../apps/mobile/src/features/chat/emoji-data.ts");
  assert.deepEqual(data.QUICK_REACTIONS, ["👍", "❤️", "😂", "😮", "😢", "🙏"]);
  assert.ok(data.EMOJI_GROUPS.length >= 8);
  for (const group of data.EMOJI_GROUPS) assert.ok(group.emoji.length > 10, group.label ?? group.key);
  const menu = mobile("src/features/chat/components/message-menu.tsx");
  assert.match(menu, /QUICK_REACTIONS\.map/);
  assert.match(menu, /accessibilityLabel="More reactions"/);
  assert.match(menu, /<EmojiGrid/);
  const screen = mobile("app/chats/[id].tsx");
  assert.match(screen, /<MessageMenu/);
  assert.doesNotMatch(screen, /const QUICK = /);
});

test("delete for everyone leaves no trace", () => {
  const screen = mobile("app/chats/[id].tsx");
  assert.doesNotMatch(screen, /Message deleted/);
  assert.match(screen, /messages\.filter\(\(m\) => !m\.deleted\)/);
  assert.doesNotMatch(mobile("src/features/chat/components/inbox-item.tsx"), /Message deleted/);
});

test("unsent messages survive leaving the chat", () => {
  const outbox = mobile("src/features/chat/outbox.ts");
  assert.match(outbox, /export function releaseChat/);
  assert.match(outbox, /OUTBOX_MAX_AGE_MS/);
  const screen = mobile("app/chats/[id].tsx");
  assert.match(screen, /await putOutbox\(id, job\)/, "written down before sending");
  assert.match(screen, /releaseChat\(id, userRef\.current\)/);
  assert.match(screen, /Load earlier messages/);
  assert.match(screen, /Jump to latest/);
  assert.match(mobile("src/stores/auth.ts"), /clearOutbox\(\)/, "sign-out clears it");
});

test("stickers: photo, video and WhatsApp imports, sent as a sticker message", async () => {
  const stickers = mobile("src/features/chat/stickers.ts");
  for (const fn of ["stickerFromPhoto", "stickerFromVideo", "importStickers", "saveReceivedSticker", "isAnimatedImage"]) assert.match(stickers, new RegExp(`export (async )?function ${fn}`), fn);
  assert.match(stickers, /image\/webp/);
  const sheet = mobile("src/features/chat/components/expression-sheet.tsx");
  assert.match(sheet, /Import WhatsApp stickers/);
  const screen = mobile("app/chats/[id].tsx");
  assert.match(screen, /<StickerPart/);
  assert.match(screen, /Add to my stickers/);
  const api = mobile("src/features/chat/api.ts");
  assert.match(api, /"sticker"/);
});

test("group QR is prominent and personal QR codes add friends", () => {
  assert.match(mobile("app/chat-info/[id].tsx"), /label="Group QR code"/);
  const mine = mobile("app/my-qr.tsx");
  assert.match(mine, /\$\{siteUrl\(\)\}\/friend\/\$\{code\.data\}/);
  assert.match(mine, /friendCodeMine\(true\)/, "can be reset");
  assert.match(mine, /export \{ RouteErrorBoundary as ErrorBoundary \}/);
  assert.match(mobile("app/friend-add/[code].tsx"), /friendAddByCode\(code\)/);
  assert.match(mobile("src/lib/deep-links.ts"), /first === "friend"/);
  assert.match(mobile("app.json"), /"pathPrefix": "\/friend\/"/);
  assert.match(read("frontend/apps/main/lib/app-links.ts"), /"\/friend\/\*"/);
  assert.match(read("frontend/apps/main/app/friend/[code]/page.tsx"), /robots: \{ index: false, follow: false \}/);
  assert.match(read("frontend/apps/main/public/manus-routes.json"), /"\/friend\/:code"/);
});

test("settings: dark mode and branded screenshots", () => {
  const account = mobile("app/account.tsx");
  assert.match(account, /<Group label="Appearance">/);
  assert.match(account, /reloadAppAsync\(/);
  assert.match(account, /label="Branded screenshots"/);
  const mode = mobile("src/theme/mode.ts");
  assert.match(mode, /Object\.assign\(colors as Record<string, string>, darkColors\)/);
  const shot = mobile("src/features/screenshot/branded-screenshot.tsx");
  assert.match(shot, /addScreenshotListener/);
  assert.match(shot, /captureRef\(/);
  assert.match(shot, /Sharing\.shareAsync/);
  assert.match(mobile("app/_layout.tsx"), /<BrandedScreenshot \/>/);
  const app = JSON.parse(mobile("app.json"));
  assert.ok(app.expo.android.blockedPermissions.includes("android.permission.READ_MEDIA_IMAGES"), "never asks for photo access just for screenshots");
});
