import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import assert from "node:assert/strict";
import { questionKey } from "../apps/main/lib/map-aliases.ts";
import { ANSWER_CACHE_DAYS, answerCacheTarget, areaKey } from "../apps/main/lib/map-answer-cache.ts";
import { rankByRecentCalls } from "../apps/main/lib/ai/model-ranking.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const read = (p) => readFileSync(root + p, "utf8");
const user = (text) => ({ role: "user", text });

test("the same type of question shares one key, whatever the wording or word order", () => {
  const same = ["How do I get to Epe market?", "how can i reach epe market please", "Directions to Epe Market"];
  assert.equal(new Set(same.map(questionKey)).size, 1);
  assert.equal(questionKey("Where is the nearest bank"), questionKey("closest bank near me"));
  assert.equal(questionKey("From Ikorodu to Epe"), questionKey("How do I go from Ikorodu to Epe?"));
  assert.equal(questionKey("Ikorodu to Epe"), questionKey("from Ikorodu to Epe"));
});

test("direction still matters: A to B and B to A are different questions", () => {
  assert.notEqual(questionKey("From Epe to Ikorodu"), questionKey("From Ikorodu to Epe"));
  assert.notEqual(questionKey("Epe to Ikorodu"), questionKey("Ikorodu to Epe"));
});

test("first questions are shared with everyone; location answers only within the same area", () => {
  const general = answerCacheTarget([user("How much is a bus from Epe to Ajah?")], null);
  assert.ok(general && !general.key.includes("@"));
  // Same general question from someone with GPS on: same shared answer.
  assert.equal(answerCacheTarget([user("How much is a bus from Epe to Ajah?")], { source: "gps", label: "Current location", approximate: true, latitude: 6.58, longitude: 3.98, updatedAt: 1 }).key, general.key);

  // "How do I get to the market" depends on where you are: no key without a location.
  assert.equal(answerCacheTarget([user("How do I get to Epe market?")], null), null);
  const ikorodu = answerCacheTarget([user("How do I get to Epe market?")], { source: "manual", label: "Ikorodu", approximate: true, updatedAt: 1 });
  const ajah = answerCacheTarget([user("How do I get to Epe market?")], { source: "manual", label: "Ajah", approximate: true, updatedAt: 1 });
  assert.match(ikorodu.key, / @ ikorodu$/);
  assert.notEqual(ikorodu.key, ajah.key);
  assert.ok(ikorodu.key.length <= 160);
});

test("the area typed after 'Which area are you currently in?' is part of the key", () => {
  const turns = [user("How do I get to Epe market?"), { role: "assistant", text: "Which area are you currently in?" }, user("Ilorin")];
  const target = answerCacheTarget(turns, null);
  assert.equal(target.question, "How do I get to Epe market?");
  assert.match(target.key, / @ ilorin$/);
  // Phone numbers or long stories are never stored.
  assert.equal(answerCacheTarget([...turns.slice(0, 2), user("08012345678")], null), null);
  // Other follow-ups depend on the conversation: never shared.
  assert.equal(answerCacheTarget([user("Where is Epe market?"), { role: "assistant", text: "It is on Lagos Road." }, user("And the hospital?")], null), null);
});

test("GPS is rounded to about 1 km before it becomes part of a key", () => {
  assert.equal(areaKey({ source: "gps", label: "Current location", approximate: true, latitude: 6.58734, longitude: 3.98412, updatedAt: 1 }), "gps 6.59 3.98");
  assert.equal(areaKey(null), null);
});

test("models that keep failing go to the back; fast reliable ones go first", () => {
  const now = Date.parse("2026-11-26T14:20:00Z");
  const at = (minutesAgo) => new Date(now - minutesAgo * 60_000).toISOString();
  const calls = [
    ...[1, 2, 3, 4].map((m) => ({ model: "tinsel", ok: false, latency_ms: 12000, http_status: 200, created_at: at(m) })),
    { model: "particle", ok: true, latency_ms: 14000, http_status: 200, created_at: at(5) },
    { model: "particle", ok: false, latency_ms: 15000, http_status: null, created_at: at(6) },
    { model: "ernie", ok: true, latency_ms: 4400, http_status: 200, created_at: at(7) },
    { model: "ernie", ok: true, latency_ms: 4100, http_status: 200, created_at: at(8) },
    { model: "busy", ok: true, latency_ms: 3000, http_status: 200, created_at: at(30) },
    { model: "busy", ok: false, latency_ms: 300, http_status: 429, created_at: at(2) },
    { model: "old", ok: false, latency_ms: 1, http_status: 200, created_at: at(600) },
  ];
  const ranked = rankByRecentCalls(["tinsel", "particle", "busy", "new", "ernie", "old"], calls, now);
  assert.equal(ranked[0], "ernie");
  assert.deepEqual(ranked.slice(-2).sort(), ["busy", "tinsel"]);
  assert.equal(ranked.length, 6, "nothing is dropped");
  assert.ok(ranked.indexOf("new") < ranked.indexOf("particle"), "an untried model is tried before a slow, flaky one");
});

test("answers are cached from the first ask, for 30 days, then deleted daily", () => {
  assert.equal(ANSWER_CACHE_DAYS, 30);
  const sql = read("backend/supabase/migrations/20270107090000_map_answer_cache_30_days.sql");
  assert.match(sql, /add column if not exists answered_at timestamptz not null default now\(\)/);
  assert.match(sql, /delete from public\.map_assistant_answers where answered_at < now\(\) - interval '30 days'/);
  assert.match(sql, /cron\.schedule\('epe-map-answer-purge', '41 3 \* \* \*', 'select public\.map_assistant_answer_purge\(\)'\)/);
  for (const fn of ["map_assistant_answer_record(text, text, jsonb)", "map_assistant_answer_hit(text)", "map_assistant_answer_purge()"]) {
    assert.ok(sql.includes(`revoke all on function public.${fn} from public, anon, authenticated;`), fn);
    assert.ok(sql.includes(`grant execute on function public.${fn} to service_role;`), fn);
  }
  const server = read("frontend/apps/main/lib/ai/map-assistant.ts");
  assert.match(server, /\.select\("reply,answered_at"\)/);
  assert.match(server, /map_assistant_answer_hit/);
});

test("the model chain is quicker: ranked models, two lanes, 9 s to start answering", () => {
  const server = read("frontend/apps/main/lib/ai/map-assistant.ts");
  for (const needle of ["lanes: 2", "staggerMs: 2500", "rankByRecent: true", "catalogueMs: 2500", "const FIRST_WORDS_MS = 9_000", "const MODEL_DEADLINE_MS = 45_000", "timeoutMs: 22_000"]) {
    assert.ok(server.includes(needle), needle);
  }
  const openrouter = read("frontend/apps/main/lib/ai/openrouter.ts");
  assert.match(openrouter, /The first model to send words answers; any other model still working is stopped\./);
  assert.match(openrouter, /if \(outcome\.kind === "lost"\) return;/);
});

test("the stream starts at once and stays alive; the app waits for silence, not for the whole answer", () => {
  const route = read("frontend/apps/main/app/api/map/assistant/route.ts");
  assert.match(route, /write\(`\$\{" "\.repeat\(FLUSH_PADDING\)\}\\n`\);/);
  assert.match(route, /send\(\{ type: "status", text: "Reading your question…" \}\);/);
  assert.match(route, /"cache-control": "no-store, no-transform", "content-encoding": "identity"/);
  assert.match(route, /clearInterval\(keepAlive\)/);
  const client = read("frontend/apps/mobile/src/features/map-ai/client.ts");
  assert.match(client, /export const STALL_TIMEOUT_MS = 30_000;/);
  assert.match(client, /export const ANSWER_TIMEOUT_MS = 75_000;/);
  assert.match(client, /heardFromServer\(\);\n\s+buffer \+= decoder/);
  // Both clients skip the blank padding / keep-alive lines.
  assert.match(client, /if \(line\) emit\(line\);/);
  assert.match(read("frontend/apps/main/app/map/map-assistant.tsx"), /if \(!line\.trim\(\)\) return;/);
});
