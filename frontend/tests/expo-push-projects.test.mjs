import assert from "node:assert/strict";
import test from "node:test";
import { expoPushDeliver, splitByExperience } from "../apps/main/lib/expo-push-send.ts";

const OLD = ["ExponentPushToken[oldAAAAAAAA]", "ExponentPushToken[oldBBBBBBBB]"];
const NEW = ["ExponentPushToken[newAAAAAAAA]"];

test("push: a batch mixing two Expo projects is split per project", () => {
  const body = { errors: [{ code: "PUSH_TOO_MANY_EXPERIENCE_IDS", details: { "@epelawacom/epe-lawa-mobile": OLD, "@epelawacom/epelawamobile": NEW } }] };
  assert.deepEqual(splitByExperience(body, [...OLD, ...NEW]), [OLD, NEW]);
  assert.equal(splitByExperience({ errors: [{ code: "VALIDATION_ERROR" }] }, OLD), null);
  assert.equal(splitByExperience(null, OLD), null);
});

test("push: old-build and new-build phones both still get alerts after the project switch", async () => {
  const realFetch = globalThis.fetch;
  const realTimeout = globalThis.setTimeout;
  const sends = [];
  globalThis.setTimeout = (fn) => { fn(); return 0; };
  globalThis.fetch = async (url, init) => {
    if (String(url).includes("getReceipts")) return new Response(JSON.stringify({ data: {} }), { status: 200 });
    const messages = JSON.parse(init.body);
    const tokens = messages.map((m) => m.to);
    sends.push(tokens);
    const projects = new Set(tokens.map((t) => t.slice(18, 21)));
    if (projects.size > 1) {
      return new Response(JSON.stringify({ errors: [{ code: "PUSH_TOO_MANY_EXPERIENCE_IDS", message: "mixed", details: {
        "@epelawacom/epe-lawa-mobile": tokens.filter((t) => t.includes("[old")),
        "@epelawacom/epelawamobile": tokens.filter((t) => t.includes("[new")),
      } }] }), { status: 400 });
    }
    return new Response(JSON.stringify({ data: tokens.map((_, i) => ({ status: "ok", id: `${tokens[0]}-${i}` })) }), { status: 200 });
  };
  try {
    const states = await expoPushDeliver([...OLD, ...NEW], { title: "Hi", body: "There" });
    assert.deepEqual([...states.values()], ["sent", "sent", "sent"]);
    assert.equal(sends.length, 3, "one refused mixed send, then one per project");
  } finally {
    globalThis.fetch = realFetch;
    globalThis.setTimeout = realTimeout;
  }
});
