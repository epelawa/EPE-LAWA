// Turn 132: chat privacy settings, 20 Square upgrades, 15 Map AI upgrades.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
const mobile = (path) => read(`frontend/apps/mobile/${path}`);

const inbox = await import("../apps/mobile/src/features/chat/inbox-tools.ts");
const tools = await import("../apps/mobile/src/features/map-ai/map-tools.ts");

const row = (over = {}) => ({
  id: "c1", kind: "dm", e2ee: true, role: "member", title: "Ada Lawal", photo_key: null,
  peer: { user_id: "u2", handle: "ada_epe", verified: false }, muted: false, muted_until: null, archived: false, pinned_at: null, locked: false,
  disabled: false, conversation_locked: false, post_policy: "all", last_message_at: "2026-11-26T10:00:00Z",
  last: { id: "m1", sender_id: "u2", kind: "e2ee", deleted: false, body: "See you at Oluwalogbon", created_at: "2026-11-26T10:00:00Z", sender_name: null },
  unread: 0, mentioned: false, members: null, ...over,
});

test("chat privacy: a Settings screen for every setting, enforced on the server both ways", () => {
  const screen = mobile("app/chat-privacy.tsx");
  for (const label of ["Last seen", "Online", "Profile photo", "About", "Read receipts", "Show when I'm typing", "Who can message me", "Default message timer", "Who can add me to groups", "Find me by phone number", "Blocked members"]) {
    assert.ok(screen.includes(`"${label}"`), label);
  }
  assert.match(screen, /save\.mutate\(\{ read_receipts: v \}\)/);
  assert.match(screen, /phoneSet\(await phoneHash\(normal\)\)/);
  assert.match(mobile("app/account.tsx"), /label="Last seen, online and read receipts"[^\n]*router\.push\("\/chat-privacy" as Href\)/);
  assert.match(mobile("app/_layout.tsx"), /<Stack\.Screen name="chat-privacy" \/>/);

  const sql = read("backend/supabase/migrations/20270127090000_privacy_online_receipts.sql");
  // "online" (active in the last 90 s) needs the online setting both ways; older times need last seen both ways.
  assert.match(sql, /when pr\.last_seen_at > now\(\) - interval '90 seconds' then\s+case when public\.chat_privacy_allows\(p_owner, p_viewer, 'online'\) and public\.chat_privacy_allows\(p_viewer, p_owner, 'online'\)/);
  assert.match(sql, /'last_seen_at', public\.chat_presence_visible\(p\.user_id, v_uid\),/);
  // Read receipts are mutual; your own read position always comes back.
  assert.match(sql, /'last_read_at', case when y\.user_id = v_uid or \(coalesce\(pv\.read_receipts, true\) and v_receipts\) then y\.last_read_at end,/);
  assert.match(sql, /revoke all on function public\.chat_presence_visible\(uuid, uuid\) from public, anon, authenticated;/);
  assert.match(sql, /grant execute on function public\.chat_presence_many\(uuid\[\]\) to authenticated;/);
  const timer = read("backend/supabase/migrations/20270127091000_disappearing_default.sql");
  assert.match(timer, /new\.kind in \('dm', 'group'\) and new\.disappearing_seconds is null and new\.created_by is not null/);
});

test("Square: filter chips, counts, search, previews and the ⋯ menu", () => {
  const rows = [
    row(),
    row({ id: "c2", kind: "group", title: "Epe Traders", unread: 3, mentioned: true, peer: null }),
    row({ id: "c3", kind: "saved", title: "Saved Messages", peer: null }),
    row({ id: "c4", kind: "dm", title: "Bola", unread: 1, muted: true, peer: { user_id: "u4", handle: "bola", verified: false } }),
  ];
  const counts = inbox.filterCounts(rows);
  assert.deepEqual(counts, { all: 4, unread: 2, mentions: 1, personal: 3, groups: 1 });
  assert.equal(inbox.unreadSummary(rows), "1 unread chat · 1 mention", "muted chats don't count as unread here");
  assert.ok(inbox.rowMatches(rows[0], "@ada_epe"), "search finds @handles");
  assert.ok(inbox.rowMatches(rows[0], "oluwalogbon"), "and the last message");
  assert.ok(!inbox.rowMatches(rows[1], "ada"));
  assert.deepEqual(inbox.matchRange("Epe Traders", "trad"), [4, 8]);
  assert.equal(inbox.previewIcon("e2ee", "Photo: market day"), "image-outline");
  assert.equal(inbox.previewIcon("voice", null), "mic-outline");
  assert.equal(inbox.previewIcon("e2ee", "🙂 Sticker"), "happy-outline");
  assert.equal(inbox.previewIcon("text", "hello"), null);
  assert.equal(inbox.compactCount(950), "950");
  assert.equal(inbox.compactCount(1250), "1.3k");
  assert.equal(inbox.compactCount(25400), "25k");
  assert.equal(inbox.PIN_LIMIT, 5);

  const square = mobile("app/(tabs)/square/index.tsx");
  for (const id of ["read", "group", "saved", "starred", "qr", "privacy", "devices"]) assert.match(square, new RegExp(`\\{ id: "${id}", label: `));
  assert.match(square, /label: chatsUnread \? `Chats · \$\{chatsUnread\}` : "Chats"/);
  assert.match(square, /presenceMany\(peerIds\)/);
  assert.match(square, /draft=\{drafts\[item\.id\]\}/);
  assert.match(square, /Search messages for “\{search\}”/);
  // T149: the long-press menu became Telegram's selection bar; the same actions live there.
  assert.match(square, /\{ id: "info", label: single\.kind === "dm" \? "View contact" : "View info"/);
  assert.match(square, /rows\.filter\(\(r\) => r\.pinned_at\)\.length \+ adding > PIN_LIMIT/);
  assert.match(square, /unread=\{archivedUnread\}/);
  assert.match(square, /accessibilityLabel="Back to the top of your chats"/);
  assert.match(square, /Offline · showing chats from/);
  assert.match(square, /label="Open" onPress=\{onOpen\}/);
  const item = mobile("src/features/chat/components/inbox-item.tsx");
  assert.match(item, /\$\{mine \? "You: " :/);
  assert.match(item, /<ChatAvatar kind=\{row\.kind\} title=\{row\.title\} photoKey=\{row\.photo_key\} online=\{online\} \/>/);
  assert.match(mobile("app/chat-search.tsx"), /useState\(typeof q === "string" \? q\.slice\(0, 100\) : ""\)/);
});

test("Map AI: categories, recent questions, places, arrival, weather and sharing", () => {
  assert.ok(tools.QUICK_CATEGORIES.length >= 8);
  assert.ok(tools.QUICK_CATEGORIES.some((c) => c.key === "hospital"));
  const conversations = [
    { id: "a", title: "x", updatedAt: 1, messages: [{ role: "user", text: "Old question" }] },
    { id: "b", title: "y", updatedAt: 2, messages: [{ role: "user", text: "Where is Epe garage?" }, { role: "assistant", text: "…", reply: null }, { role: "user", text: "And the fare?" }] },
  ];
  assert.deepEqual(tools.recentQuestions(conversations, 3), ["And the fare?", "Where is Epe garage?", "Old question"]);
  const d = tools.distanceMeters({ lat: 6.5841, lng: 3.9834 }, { lat: 6.6214, lng: 3.9835 });
  assert.ok(d > 4000 && d < 4300, `Epe to Poka ≈ 4.1 km, got ${d}`);
  assert.match(tools.arrivalTime(1800, Date.parse("2026-11-26T14:00:00Z")), /^3:30\s?pm$/, "Lagos is UTC+1");
  assert.equal(tools.pointLink({ lat: 6.5841, lng: 3.9834 }), "https://www.google.com/maps/search/?api=1&query=6.58410,3.98340");
  let saved = tools.toggleSaved([], { label: "Epe Fish Market", latitude: 6.58, longitude: 3.98 });
  assert.ok(tools.isSaved(saved, "epe fish market"));
  saved = tools.toggleSaved(saved, { label: "EPE FISH MARKET" });
  assert.equal(saved.length, 0);
  assert.deepEqual(tools.addRecent([{ label: "Poka" }, { label: "Eredo" }], { label: "eredo" }).map((p) => p.label), ["eredo", "Poka"]);
  assert.deepEqual(tools.sanitizePlaces([{ label: "Ok", latitude: 6.5, longitude: 3.9 }, { label: "" }, { nope: 1 }, { label: "No point", latitude: 999, longitude: 3 }]), [{ label: "Ok", latitude: 6.5, longitude: 3.9 }, { label: "No point" }]);
  const towns = [{ id: "epe", name: "Epe town", latitude: 6.5841, longitude: 3.9834 }, { id: "poka", name: "Poka", latitude: 6.6214, longitude: 3.9835 }];
  assert.equal(tools.weatherTownFor(towns, { label: "Epe" })?.id, "epe");
  assert.equal(tools.weatherTownFor(towns, { label: "A clinic", latitude: 6.62, longitude: 3.984 })?.id, "poka");
  assert.equal(tools.weatherTownFor(towns, { label: "Ikeja", latitude: 6.6, longitude: 3.35 }), null);
  const now = Date.parse("2026-11-26T13:20:00Z"); // 14:20 in Lagos
  const hours = [
    { time: "2026-11-26T13:00", temperature: 30, rainChance: 90 },
    { time: "2026-11-26T14:00", temperature: 29, rainChance: 10 },
    { time: "2026-11-26T15:00", temperature: 28, rainChance: 70 },
    { time: "2026-11-26T16:00", temperature: 27, rainChance: 20 },
  ];
  assert.equal(tools.tripWeatherLine("Poka", hours, now), "Rain likely in Poka in the next 3 hours (70%)");
  assert.equal(tools.tripWeatherLine("Poka", hours.map((h) => ({ ...h, rainChance: 5 })), now), "Poka 29° · low rain chance (5%) over the next 3 hours");

  const screen = mobile("app/map-ai/index.tsx");
  assert.match(screen, /QUICK_CATEGORIES\.map\(\(c\) =>/);
  // The welcome keeps it to three suggestions; past questions live only in Past conversations.
  assert.doesNotMatch(screen, /Asked recently/);
  assert.match(screen, /Recent questions live only in Past conversations/);
  assert.match(screen, /title="Past conversations"/);
  const suggestionsBlock = screen.slice(screen.indexOf("const SUGGESTIONS = ["), screen.indexOf("];", screen.indexOf("const SUGGESTIONS = [")));
  assert.equal((suggestionsBlock.match(/",\n/g) ?? []).length + (suggestionsBlock.endsWith('"]') ? 1 : 0), 3, "the welcome shows exactly three suggestions");
  assert.match(screen, /history\.setPref\("mapLayer", next\)/);
  assert.match(screen, /\{ id: "save", label: saved \? "Remove from saved places" : "Save this place" \}/);
  assert.match(screen, /\{ id: "towns", label: "Jump to a town" \}/);
  assert.match(screen, /accessibilityLabel=\{`Clear destination \$\{goal\.label\}`\}/);
  assert.match(screen, /AccessibilityInfo\.announceForAccessibility\("Map AI answered"\)/);
  assert.match(screen, /tripWeatherLine\(/);
  assert.match(mobile("src/features/map-ai/map-html.ts"), /L\.control\.scale\(\{ imperial: false, position: "bottomleft", maxWidth: 110 \}\)/);
  const answer = mobile("src/features/map-ai/ask-answer.tsx");
  assert.match(answer, /Arrive about \$\{arrivalTime\(result\.seconds\)\} if you leave now/);
  assert.match(answer, /accessibilityLabel=\{`Share directions from/);
  const picker = mobile("src/features/map-ai/destination-picker.tsx");
  assert.match(picker, />Saved places</);
  assert.match(picker, /accessibilityLabel="Clear recent destinations"/);
});

test("What's New mentions the member-facing map changes", () => {
  const sheet = mobile("src/features/library/whats-new.tsx");
  assert.ok(sheet.includes("Your arrow leads the way"), "the live arrow and one-tap Start Journey");
});
