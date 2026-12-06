import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import assert from "node:assert/strict";
import { answerText, historyBucket, MAX_CONVERSATIONS, sanitizeConversations, titleFor, upsertConversation } from "../apps/mobile/src/features/map-ai/history-core.ts";

const mobileRoot = fileURLToPath(new URL("../apps/mobile/", import.meta.url));
const mainRoot = fileURLToPath(new URL("../apps/main/", import.meta.url));
const mobile = (p) => readFileSync(mobileRoot + p, "utf8");

const reply = { answer: "Take a keke", options: [{ mode: "Keke", cost: "₦300", time: "10 min", note: "" }], places: [{ name: "Epe Garage", query: "Epe Garage" }], offTopic: false, grounded: false, unsure: false, park: "", followUps: [], verified: { fares: null, hours: null }, nearestKnown: null, language: "en", fallback: false };

test("history: titles, newest-first upsert, caps, empty chats never saved", () => {
  const msgs = [{ role: "user", text: "How do I get to Epe General Hospital from Lagos Road junction today please?" }, { role: "assistant", text: "Take a keke", reply }];
  assert.ok(titleFor(msgs).endsWith("…") && titleFor(msgs).length <= 60);
  let list = upsertConversation([], "a", msgs, 1);
  list = upsertConversation(list, "b", msgs, 2);
  assert.deepEqual(list.map((c) => c.id), ["b", "a"]);
  list = upsertConversation(list, "a", msgs, 3);
  assert.deepEqual(list.map((c) => c.id), ["a", "b"]);
  assert.equal(upsertConversation(list, "c", [], 4).length, 2);
  let many = [];
  for (let i = 0; i < 40; i++) many = upsertConversation(many, `id${i}`, msgs, i);
  assert.equal(many.length, MAX_CONVERSATIONS);
});

test("history: disk data is sanitised and never contains location", () => {
  const clean = sanitizeConversations([null, { id: 1 }, { id: "x", messages: [{ role: "user", text: "hi" }, { role: "hacker", text: 2 }], updatedAt: 5 }]);
  assert.equal(clean.length, 1);
  assert.equal(clean[0].messages.length, 1);
  const store = mobile("src/features/map-ai/history.ts");
  assert.ok(!/latitude|longitude|useMapLocation/.test(store), "history must never store location");
});

test("answers flatten to plain text for copy/share/read-aloud; buckets", () => {
  const text = answerText({ role: "assistant", text: "Take a keke", reply });
  assert.match(text, /Keke · ₦300 · 10 min/);
  assert.match(text, /Places: Epe Garage/);
  const now = new Date("2026-11-26T15:00:00").getTime();
  assert.equal(historyBucket(now - 1000, now), "Today");
  assert.equal(historyBucket(now - 30 * 86_400_000, now), "Earlier");
});

test("Map AI screen: history, voice, read aloud, auto-location, copy/share/retry", () => {
  const screen = mobile("app/map-ai/index.tsx");
  for (const needle of ["Past conversations", "useVoiceQuestion", "Ask with your voice", "readAloud", "Read answers aloud automatically", "autoLocation", "getLastKnownPositionAsync", "Copy answer", "Share answer", "Ask again", "Instant", "const MAX_TURNS = 6"]) {
    assert.ok(screen.includes(needle), `screen missing ${needle}`);
  }
  const voice = mobile("src/features/map-ai/voice.ts");
  assert.match(voice, /ExpoSpeechRecognitionModule\.start\(/);
  assert.match(voice, /requestPermissionsAsync/);
  assert.match(voice, /Speech\.speak/);
  assert.ok(JSON.parse(mobile("package.json")).dependencies["expo-speech"]);
});

test("server answers faster: shared 30-day answer cache and a short lookup budget", () => {
  const server = readFileSync(mainRoot + "lib/ai/map-assistant.ts", "utf8");
  assert.match(server, /recentAnswer\(db, cacheTarget\)/);
  assert.match(server, /const LOOKUP_BUDGET_MS = 2500/);
  assert.match(server, /within\(openStreetMap\(question\), LOOKUP_BUDGET_MS/);
  assert.match(server, /cached: true/);
  assert.match(server, /const CACHE_FRESH_MS = ANSWER_CACHE_MS/);
  // Served from the first ask: no "asked at least twice" rule on the lookup.
  const lookup = server.slice(server.indexOf("async function recentAnswer"), server.indexOf("export type PopularRoute"));
  assert.doesNotMatch(lookup, /gte\("asks"/);
});
