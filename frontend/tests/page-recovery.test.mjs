import assert from "node:assert/strict";
import { test } from "node:test";
import { isChunkLoadError, retryPage } from "../apps/main/lib/page-recovery.ts";

test("recognises webpack and browser dynamic-import errors without matching unrelated failures", () => {
  for (const error of [
    { name: "ChunkLoadError", message: "Loading chunk 2677 failed. (error: https://epelawa.vercel.app/_next/static/chunks/2677-0c3713f681c1b04f.js)" },
    { message: "Loading CSS chunk 24 failed." },
    { message: "Failed to fetch dynamically imported module: /_next/static/chunks/example.js" },
    { message: "Importing a module script failed." },
    { message: "error loading dynamically imported module: /asset.js" },
  ]) assert.equal(isChunkLoadError(error), true);
  for (const error of [null, undefined, {}, { name: 1, message: null }, new Error("fetch failed"), new Error("Permission denied"), { message: "Database unavailable" }]) {
    assert.equal(isChunkLoadError(error), false);
  }
});

test("only an explicit chunk retry asks for a reload; normal errors reset the boundary", () => {
  let resets = 0;
  let reloads = 0;
  const reset = () => resets++;
  const reload = () => reloads++;
  const error = { name: "ChunkLoadError" };
  isChunkLoadError(error);
  assert.deepEqual([resets, reloads], [0, 0], "classification never starts a reload loop");
  retryPage(error, reset, reload);
  assert.deepEqual([resets, reloads], [0, 1]);
  retryPage(new Error("Failed data read"), reset, reload);
  assert.deepEqual([resets, reloads], [1, 1]);
});
