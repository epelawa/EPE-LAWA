// Performance task: privacy-safe timing lines. Only fixed words and numbers are ever logged.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { correlationId, perfLine, perfLog } from "../apps/main/lib/perf-log.ts";

const read = (p) => readFileSync(new URL(`../apps/main/${p}`, import.meta.url), "utf8");

test("a perf line carries route, op, duration, outcome, cache, category and correlation id only", () => {
  const line = JSON.parse(perfLine({ route: "/api/media/thumb", op: "resize", ms: 42.6, outcome: "ok", cache: "miss", category: "resized", cid: "cdg1::abc-123" }));
  assert.deepEqual(line, { perf: 1, route: "/api/media/thumb", op: "resize", ms: 43, outcome: "ok", cache: "miss", category: "resized", cid: "cdg1::abc-123" });
});

test("anything that could carry personal data, keys or text is dropped", () => {
  for (const unsafe of ["a@b.com", "key=avatars/x.webp&w=1", "Bearer abc", "hello world", "x".repeat(97), "<script>"]) {
    const line = JSON.parse(perfLine({ route: "/r", op: "o", ms: 1, outcome: "ok", category: unsafe, cid: unsafe }));
    assert.equal(line.category, undefined, unsafe);
    assert.equal(line.cid, undefined, unsafe);
  }
  assert.equal(perfLine({ route: "/r?token=1", op: "o", ms: 1, outcome: "ok" }), null);
  assert.equal(perfLine({ route: "/r", op: "o", ms: Number.NaN, outcome: "ok" }), null);
  assert.equal(correlationId(new Headers({ "x-vercel-id": "id with spaces" })), null);
  assert.equal(correlationId(new Headers()), null);
});

test("PERF_LOG=off silences the lines", () => {
  const seen = [];
  const original = console.info;
  console.info = (line) => seen.push(line);
  try {
    process.env.PERF_LOG = "off";
    perfLog({ route: "/r", op: "o", ms: 1, outcome: "ok" });
    delete process.env.PERF_LOG;
    perfLog({ route: "/r", op: "o", ms: 1, outcome: "ok" });
  } finally {
    console.info = original;
  }
  assert.equal(seen.length, 1);
});

test("the scheduled jobs log one timing line per run, never row content", () => {
  const push = read("app/api/push/scheduled/route.ts");
  assert.match(push, /perfLog\(\{ route: "\/api\/push\/scheduled", op: "deliver"/);
  assert.doesNotMatch(push, /perfLog\([^)]*(title|body|url|endpoint)/);
  const tick = read("app/api/ai/tick/route.ts");
  assert.match(tick, /perfLog\(\{ route: "\/api\/ai\/tick", op: "pass"/);
  assert.doesNotMatch(tick, /perfLog\([^)]*summary/);
});
