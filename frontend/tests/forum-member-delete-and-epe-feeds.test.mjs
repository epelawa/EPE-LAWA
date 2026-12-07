import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const root = new URL("../../", import.meta.url);
const read = (path) => readFile(new URL(path, root), "utf8");

test("AI discovery uses only place-specific Epe/Ibeju-Lekki searches, never general geography feeds", async () => {
  const sources = await read("frontend/apps/main/lib/ai/news-sources.ts");
  assert.match(sources, /EPE_SEARCH_TERMS\.map/);
  assert.match(sources, /lagosgov-epe/);
  assert.doesNotMatch(sources, /NEWSROOMS\.map\(\(room\) => \(\{ id: room\.id, name: room\.name, feed: room\.feed/);
  assert.doesNotMatch(sources, /id: "lagosgov", name: "Lagos State Government", feed: "https:\/\/lagosstate\.gov\.ng\/feed\//);
  const job = await read("frontend/apps/main/lib/ai/jobs/news.ts");
  assert.match(job, /Reading \$\{NEWS_OUTLETS\.length\} Epe-targeted newsroom feeds/);
  assert.match(job, /const coverChoice = await chooseCover/);
});
