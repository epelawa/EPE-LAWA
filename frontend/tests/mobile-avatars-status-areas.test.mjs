import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
const mobile = (path) => read(`frontend/apps/mobile/${path}`);

test("group chats show other members' photos beside their messages", () => {
  const chat = mobile("app/chats/[id].tsx");
  // Name on the first message of a run, photo beside the last (the list is inverted).
  assert.match(chat, /showSender=\{fromOthers && !continues\}/);
  assert.match(chat, /avatar=\{fromOthers \? \(grouped \? "space" : "show"\) : undefined\}/);
  assert.match(chat, /const fromOthers = chat\?\.kind !== "dm" && chat\?\.kind !== "saved" && m\.sender_id !== userId && m\.kind !== "system";/);
  assert.match(chat, /<Avatar name=\{senderName\} uri=\{publicMediaUrl\(m\.sender\?\.avatar_key\)\} size=\{AVATAR_SIZE\} \/>/);
  // Google members' photos reach everyone through avatar_key (migration 20270126090000).
  const sql = read("backend/supabase/migrations/20270126090000_sign_in_photo_avatars.sql");
  assert.match(sql, /create trigger profiles_avatar_from_sign_in\s+before insert on public\.profiles/);
  assert.match(sql, /if new\.avatar_key is distinct from public\.member_sign_in_photo\(new\.user_id\) then\s+raise exception using errcode = '42501', message = 'avatar_not_owned'/);
  assert.match(sql, /revoke all on function public\.member_sign_in_photo\(uuid\) from public, anon, authenticated;/);
});

test("the compact Settings hub shows the same badges and status icons as the pages inside", () => {
  const account = mobile("app/account.tsx");
  assert.match(account, /if \(id === "account" && session && unread > 0\) return <CountBadge count=\{unread\} \/>;/);
  assert.match(account, /if \(id === "notifications" && pushBlocked\) return <Ionicons name="alert-circle"/);
  assert.match(account, /if \(id === "about" && updateReady\) return <CountBadge count=\{1\} \/>;/);
  assert.match(account, /note=\{hubNote\(item\.id\)\} right=\{hubStatus\(item\.id\)\}/);
});

test("Epe Division areas: Iraye, Poka, Odomola, Noforija and the rest, on the website and the app", () => {
  for (const file of ["frontend/apps/main/lib/map-location.ts", "frontend/apps/mobile/src/features/map-ai/areas.ts"]) {
    const src = read(file);
    for (const town of ["Iraye", "Poka", "Odomola", "Noforija", "Odoragunsin", "Igbooye", "Imokun", "Siriwon"]) {
      assert.ok(src.includes(`"${town}"`), `${file} is missing ${town}`);
    }
  }
  const weather = mobile("src/features/weather/places.ts");
  assert.match(mobile("src/features/weather/forecast.ts"), /export \{ WEATHER_PLACES \} from "\.\/places"/);
  for (const id of ["iraye", "odomola", "poka", "noforija", "eredo", "odoragunsin", "lakowe", "awoyaya", "akodo"]) {
    assert.match(weather, new RegExp(`id: "${id}"`), `weather is missing ${id}`);
  }
  // Noforija and Ejinrin sit where Wikipedia/OpenStreetMap put them (north of Epe, and west by the lagoon).
  assert.match(weather, /id: "noforija", name: "Noforija", latitude: 6\.6292, longitude: 3\.9836/);
  assert.match(weather, /id: "ejinrin", name: "Ejinrin", latitude: 6\.6143, longitude: 3\.8904/);
  assert.match(mobile("app/weather.tsx"), /\{place\.name\} · \{place\.area\}/);
});
