import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import assert from "node:assert/strict";
import { answerCacheTarget } from "../apps/main/lib/map-answer-cache.ts";
import { parseDestination, describeDestinationForModel } from "../apps/main/lib/map-location.ts";
import { insideEpeDivision } from "../apps/main/lib/epe-area.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const read = (p) => readFileSync(root + p, "utf8");
const user = (text) => ({ role: "user", text });

test("destination: only clean place names pass; a point is kept only inside Epe Division", () => {
  assert.deepEqual(parseDestination({ kind: "area", label: "  Noforija " }, insideEpeDivision), { kind: "area", label: "Noforija" });
  const pinned = parseDestination({ kind: "place", label: "Epe Fish Market", latitude: 6.5876, longitude: 3.9815 }, insideEpeDivision);
  assert.equal(pinned.latitude, 6.5876);
  assert.equal(pinned.longitude, 3.9815);
  const outside = parseDestination({ kind: "place", label: "Ikeja City Mall", latitude: 6.6142, longitude: 3.3576 }, insideEpeDivision);
  assert.equal(outside.latitude, undefined, "a point outside Epe Division is dropped, the name stays");
  assert.equal(outside.label, "Ikeja City Mall");
  for (const bad of [null, "Epe", {}, { label: "x" }, { label: "call 08031234567" }, { label: "https://evil.example" }, { label: "<script>" }]) {
    assert.equal(parseDestination(bad, insideEpeDivision), null, JSON.stringify(bad));
  }
  assert.equal(parseDestination({ kind: "weird", label: "Lekki" }, insideEpeDivision).kind, "place");
  assert.match(JSON.stringify(describeDestinationForModel({ kind: "area", label: "Eredo" })), /Eredo/);
});

test("shared answers about a picked destination stay with that destination and fit the 160-character key", () => {
  const plain = answerCacheTarget([user("What are the opening hours on Sunday?")], null, null);
  const fish = answerCacheTarget([user("What are the opening hours on Sunday?")], null, { kind: "place", label: "Epe Fish Market" });
  const beach = answerCacheTarget([user("What are the opening hours on Sunday?")], null, { kind: "place", label: "Eleko Beach" });
  assert.ok(fish && beach);
  assert.notEqual(fish.key, beach.key, "different destinations never share an answer");
  if (plain) assert.notEqual(plain.key, fish.key);
  const long = "How do I get to the big market with the fresh fish and the boats and the long road beside the lagoon";
  const both = answerCacheTarget([user(long)], { source: "manual", label: "Lekki Free Trade Zone", approximate: true, updatedAt: 0 },
    { kind: "place", label: "A very long destination name that goes on and on past forty" });
  assert.ok(both);
  assert.ok(both.key.length <= 160, `key length ${both.key.length}`);
  assert.ok(both.key.includes(" > ") && both.key.includes(" @ "));
});

test("Map AI remembers the conversation, answers for the picked place and pins what it names", () => {
  const ai = read("frontend/apps/main/lib/ai/map-assistant.ts");
  assert.match(ai, /const MEMORY_TURNS = 10;/);
  assert.match(ai, /history\.slice\(-MEMORY_TURNS\)/);
  assert.match(ai, /Answer only for the place the visitor selected\./);
  assert.match(ai, /DESTINATION in DATA is the place the visitor picked/);
  assert.match(ai, /DESTINATION: describeDestinationForModel\(destination\)/);
  // Auto-pins: bounded, one OpenStreetMap search at a time, never a model coordinate.
  assert.match(ai, /async function pinMissing\(/);
  assert.match(ai, /for \(const place of missing\)/);
  assert.match(ai, /await pinMissing\(matched, PIN_LOOKUP_MS\)/);
  assert.match(read("frontend/apps/main/app/api/map/assistant/route.ts"), /parseDestination\(parsed\.destination, insideEpeDivision\)/);
});

test("app and website: From (My location) and To (destination picker) chips, cleared with a new conversation", () => {
  const screen = read("frontend/apps/mobile/app/map-ai/index.tsx");
  assert.match(screen, /"My location"/);
  assert.match(screen, /To: choose destination/);
  assert.match(screen, /<DestinationPicker/);
  assert.match(screen, /destination: useMapLocation\.getState\(\)\.destination/);
  assert.match(screen, /withGoal\(pinsFor\(latestReply\), goal\)/);
  assert.equal([...screen.matchAll(/setGoal\(null\);/g)].length, 2, "new and reopened conversations start without a destination");
  const picker = read("frontend/apps/mobile/src/features/map-ai/destination-picker.tsx");
  for (const needle of ["In the latest answer", "Businesses", "Towns in Epe Division", "Clear destination", "searchBusinesses("]) assert.ok(picker.includes(needle), needle);
  assert.match(read("frontend/apps/mobile/src/features/map-ai/client.ts"), /body: \{ turns, location, destination: destination \?\? undefined \}/);
  const web = read("frontend/apps/main/app/map/map-assistant.tsx");
  assert.match(web, /<DestinationCard/);
  assert.match(web, /destination: goalRef\.current \?\? undefined/);
  assert.match(web, /next\.slice\(-10\)/);
});
