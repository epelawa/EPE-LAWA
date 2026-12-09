// T133: reliable sends, re-sent messages, offline chats, phone contacts,
// expressive emoji, message tools, auto-update and dark-mode fills.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import assert from "node:assert/strict";

const mobileRoot = fileURLToPath(new URL("../apps/mobile/", import.meta.url));
const mobile = (path) => readFileSync(`${mobileRoot}${path}`, "utf8");

const rules = await import("../apps/mobile/src/features/chat/rules.ts");
const format = await import("../apps/mobile/src/features/chat/format.ts");
const emojiData = await import("../apps/mobile/src/features/chat/emoji-data.ts");

test("a queued message keeps one send id across retries and restarts", () => {
  const id = rules.clientUuid("local-1700000000000-abc123");
  assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.equal(rules.clientUuid("local-1700000000000-abc123"), id, "stable");
  assert.notEqual(rules.clientUuid("local-1700000000000-abc124"), id, "different messages differ");
  const many = new Set(Array.from({ length: 2000 }, (_, i) => rules.clientUuid(`local-${i}`)));
  assert.equal(many.size, 2000);
  // The send passes it, and the screen hides a pending copy once the real one arrived.
  assert.match(mobile("src/features/chat/api.ts"), /p_client_id: a\.clientId \?\? null/);
  const screen = mobile("app/chats/[id].tsx");
  assert.match(screen, /arrived\.has\(clientUuid\(m\.localId\)\)/);
});

test("a phone asks once for messages it can't read, and the sender seals each once", () => {
  const now = 1_000_000_000_000;
  const hours = (h) => h * 60 * 60 * 1000;
  assert.deepEqual(rules.idsToAsk(["a", "b", "a", "c"], { b: now - hours(1), c: now - hours(7) }, now), ["a", "c"]);
  assert.equal(rules.idsToAsk(Array.from({ length: 250 }, (_, i) => `m${i}`), {}, now).length, 100, "at most 100 per call");
  const grouped = rules.groupAsks([
    { message_id: "m1", conversation_id: "c1", user_id: "u1", device_id: 2 },
    { message_id: "m1", conversation_id: "c1", user_id: "u1", device_id: 2 },
    { message_id: "m1", conversation_id: "c1", user_id: "u2", device_id: 1 },
    { message_id: "m2", conversation_id: "c1", user_id: "u1", device_id: 2 },
  ]);
  assert.deepEqual(grouped, [
    { messageId: "m1", conversationId: "c1", targets: [{ u: "u1", d: 2 }, { u: "u2", d: 1 }] },
    { messageId: "m2", conversationId: "c1", targets: [{ u: "u1", d: 2 }] },
  ]);
  const screen = mobile("app/chats/[id].tsx");
  // T135: no "waiting" bubble; an unreadable message is left out until it arrives (cloud copy or re-send).
  assert.match(screen, /!\(m\.state === "locked" && chat\?\.e2ee\)/);
  // The fix arrives as an "edit": the bubble refreshes itself.
  assert.match(screen, /event === "edit" \|\| event === "reaction"/);
});

test("inbox and alerts show the real text instead of a placeholder", () => {
  const service = mobile("src/features/notifications/service.ts");
  assert.match(service, /export function isPlaceholderBody/);
  assert.match(service, /readablePushTextSoon\(chat\)/);
});

test("recent chats are kept for offline reading, sparingly", () => {
  const row = (id, extra = {}) => ({ id, archived: false, locked: false, disabled: false, unread: 0, last: { id: `${id}-last` }, ...extra });
  const rows = [row("a"), row("b", { unread: 2 }), row("c", { archived: true }), row("d", { locked: true }), row("e", { last: null }), row("f"), row("g")];
  assert.deepEqual(rules.chatsToPrefetch(rows, new Set(["a", "b"])).map((r) => r.id), ["b", "f", "g"], "only chats with news or not kept yet");
  assert.deepEqual(rules.chatsToPrefetch(rows, new Set(), 2).map((r) => r.id), ["a", "b"]);
  const prefetch = mobile("src/features/chat/prefetch.ts");
  assert.match(prefetch, /status !== "online"/);
  assert.match(prefetch, /dataSaver \|\| prefs\.saverOnMobileData/);
  assert.match(prefetch, /shouldSaveBattery\(\)/);
  assert.match(prefetch, /saveSnapshot/);
  assert.match(mobile("src/features/chat/hooks.ts"), /import\("\.\/prefetch"\)/);
});

test("phone numbers are normalised the Nigerian way before hashing", () => {
  for (const raw of ["0803 123 4567", "+234 803 123 4567", "002348031234567", "8031234567", "+234 0803 123 4567"]) {
    assert.equal(rules.normalisePhone(raw), "2348031234567", raw);
  }
  assert.equal(rules.normalisePhone("+44 20 7946 0958"), "442079460958");
  for (const bad of ["12345", "", "hello", "+234 803 123"]) assert.equal(rules.normalisePhone(bad), null, bad);
  // Sign-up keeps the number on the phone for at most a week, then links only its hash.
  assert.match(mobile("src/features/chat/phone-link.ts"), /7 \* 24 \* 60 \* 60 \* 1000/);
  assert.match(mobile("src/features/chat/contacts.ts"), /epelawa-phone:v1:/);
  assert.match(mobile("app/auth/sign-up.tsx"), /rememberSignupPhone\(phone\)/);
});

test("emoji on their own are counted for the big, animated display", () => {
  for (const one of ["😂", "👍🏽", "❤️", "🇳🇬", "👨‍👩‍👧"]) assert.equal(format.emojiOnlyCount(one), 1, one);
  assert.equal(format.emojiOnlyCount("😂😂"), 2);
  assert.equal(format.emojiOnlyCount(" 🔥 🔥 🔥 "), 3);
  for (const no of ["😂😂😂😂", "hi 😂", "1", "#", "", null]) assert.equal(format.emojiOnlyCount(no), 0, String(no));
  assert.match(mobile("app/chats/[id].tsx"), /<BigEmoji text=\{c\.body\} count=\{emojiCount\}/);
  const parts = mobile("src/features/chat/components/message-parts.tsx");
  assert.match(parts, /export function BigEmoji/);
});

test("phone numbers and email addresses in messages can be tapped", () => {
  const kinds = (text) => format.segments(text).filter((s) => s.type !== "text").map((s) => s.type);
  assert.deepEqual(kinds("Call 0803 123 4567"), ["phone"]);
  assert.deepEqual(kinds("or +2348031234567"), ["phone"]);
  assert.deepEqual(kinds("mail me@epelawa.com"), ["email"]);
  const parts = mobile("src/features/chat/components/message-parts.tsx");
  assert.match(parts, /tel:/);
  assert.match(parts, /mailto:/);
});

test("recent emoji come first, and \":word\" suggests emoji", () => {
  assert.deepEqual(rules.pushRecent(["a", "b", "c"], "b"), ["b", "a", "c"]);
  assert.deepEqual(rules.pushRecent(["a", "b"], "c", 2), ["c", "a"]);
  assert.equal(rules.pushRecent(Array.from({ length: 40 }, (_, i) => `e${i}`), "x").length, rules.RECENT_MAX);
  assert.deepEqual(emojiData.emojiShortcuts("fire"), ["🔥"]);
  assert.ok(emojiData.emojiShortcuts("lau").includes("😂"));
  assert.deepEqual(emojiData.emojiShortcuts("f"), [], "needs two letters");
  assert.deepEqual(emojiData.emojiShortcuts("zzzz"), []);
  assert.ok(emojiData.emojiShortcuts("he").length <= 8);
  const composer = mobile("src/features/chat/components/composer.tsx");
  assert.match(composer, /emojiShortcuts\(emojiQuery\)/);
  // The panel sits under the input (not over it) and a sticker closes it.
  assert.match(composer, /<ExpressionPanel/);
  assert.match(composer, /const sendSticker = \(sticker: Sticker\) => \{\n\s+setExpressionsOpen\(false\);/);
  assert.match(mobile("src/features/chat/components/emoji-grid.tsx"), /key: "recent"/);
});

test("message tools: double-tap ❤️, reply privately, info, share, export, character count", () => {
  const screen = mobile("app/chats/[id].tsx");
  assert.match(screen, /onReact\("❤️"\)/);
  assert.match(screen, /now - lastTap\.current < 300/);
  for (const id of ["reply-private", "info", "share"]) assert.match(screen, new RegExp(`id: "${id}"`), id);
  assert.match(screen, /function messageInfo\(/);
  assert.match(screen, /await openDm\(m\.sender_id\)/);
  assert.match(mobile("app/chat-info/[id].tsx"), /label=\{exporting \? "Exporting…" : "Export chat"\}/);
  const exporter = mobile("src/features/chat/export.ts");
  assert.match(exporter, /EXPORT_MAX = 1000/);
  assert.match(exporter, /This file is not encrypted/);
  assert.match(mobile("src/features/chat/components/composer.tsx"), /characters left/);
});

test("every member can see a group's members", () => {
  assert.match(mobile("src/features/chat/api.ts"), /"chat_members_list"/);
  assert.match(mobile("app/chat-info/[id].tsx"), /membersList\(id, query, rows\.length\)/);
});

test("voice notes stop at the end and show their speed", () => {
  const parts = mobile("src/features/chat/components/message-parts.tsx");
  assert.match(parts, /const SPEEDS = \[1, 1\.5, 2\] as const/);
  assert.match(parts, /status\.didJustFinish/);
});

test("Update automatically: off by default, Wi-Fi only, once per version", () => {
  const prefs = mobile("src/features/library/prefs.ts");
  assert.match(prefs, /autoUpdate: false/);
  assert.match(prefs, /autoUpdate: file\?\.autoUpdate === true/);
  const prompt = mobile("src/features/app-update/update-prompt.tsx");
  assert.match(prompt, /if \(!prefs\.autoUpdate \|\| prefs\.cellular\) return;/);
  assert.match(prompt, /AUTO_OPENED_FILE = "app-update-auto-opened\.v1"/);
  assert.match(mobile("src/features/settings/sections.tsx"), /label="Update automatically"/);
  assert.match(mobile("app/account.tsx"), /<AutoUpdateRow/);
});

test("swiping between sections is on by default (T135); tabs inside a section stay tap-only", () => {
  assert.match(mobile("src/features/gestures/store.ts"), /GESTURE_DEFAULTS: GesturePrefs = \{ sections: true, subTabs: false, haptics: true \}/);
});

test("dark mode: white labels sit on fills made for them", () => {
  const tokens = mobile("src/theme/tokens.ts");
  for (const fill of ["successFill", "warningFill", "accentFill", "badgeFill", "dangerFill"]) assert.ok(tokens.split(`${fill}:`).length >= 3, `${fill} in both palettes`);
  assert.match(mobile("src/components/ui/tab-bar.tsx"), /meAdminBadge: \{[^}]*backgroundColor: colors\.warningFill/);
  assert.match(mobile("src/features/listings/order-card.tsx"), /dotDone: \{ backgroundColor: colors\.successFill/);
});

test("What's New lists the T133 changes for members", () => {
  const sheet = mobile("src/features/library/whats-new.tsx");
  for (const title of ["Messages that never go missing", "Chats without signal", "Big, lively emoji", "Find friends from your contacts", "Who's in the group", "Update automatically"]) {
    assert.ok(sheet.includes(title), title);
  }
});
