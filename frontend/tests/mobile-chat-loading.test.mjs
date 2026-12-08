// Chat screen loading: a chat must never sit on its skeleton forever, and nothing
// on the way (network, keys, decryption, a stuck cache read) may freeze the screen.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import assert from "node:assert/strict";

globalThis.__DEV__ = false;
const mobileRoot = fileURLToPath(new URL("../apps/mobile/", import.meta.url));
const mobile = (p) => readFileSync(mobileRoot + p, "utf8");

const timing = await import("../apps/mobile/src/lib/with-timeout.ts");
const load = await import("../apps/mobile/src/features/chat/load.ts");
const scroll = await import("../apps/mobile/src/lib/smooth-scroll.ts");

const fast = { retryDelayMs: 5, timeoutMs: 60 };

test("withDeadline fails a promise that never settles, and an abort ends the wait", async () => {
  await assert.rejects(timing.withDeadline(new Promise(() => {}), 20, "never"), (error) => error instanceof timing.DeadlineError && /timed out/.test(error.message));
  assert.equal(await timing.withDeadline(Promise.resolve(7), 50, "quick"), 7);
  const controller = new AbortController();
  const waiting = timing.withDeadline(new Promise(() => {}), 10_000, "aborted", controller.signal);
  controller.abort();
  await assert.rejects(waiting, (error) => timing.isAbort(error));
});

test("loading retries once quietly, then gives up with the last error", async () => {
  let calls = 0;
  const retried = [];
  await assert.rejects(
    load.loadWithRetry(async () => { calls += 1; throw new Error("fetch failed"); }, { ...fast, signal: new AbortController().signal, label: "page", onRetry: (e) => retried.push(e) }),
    /fetch failed/,
  );
  assert.equal(calls, 2, "one attempt + exactly one automatic retry");
  assert.equal(retried.length, 1);

  let second = 0;
  const value = await load.loadWithRetry(async (_signal, attempt) => { second += 1; if (attempt === 0) throw new Error("timeout"); return "ok"; }, { ...fast, signal: new AbortController().signal, label: "page" });
  assert.equal(value, "ok");
  assert.equal(second, 2);
});

test("a hung request times out (and is retried) instead of hanging the screen", async () => {
  let calls = 0;
  const started = Date.now();
  await assert.rejects(load.loadWithRetry(() => { calls += 1; return new Promise(() => {}); }, { ...fast, signal: new AbortController().signal, label: "page" }), (error) => error instanceof timing.DeadlineError);
  assert.equal(calls, 2);
  assert.ok(Date.now() - started < 1_000);
});

test("leaving the chat aborts loading; permission errors are not retried", async () => {
  const controller = new AbortController();
  const running = load.loadWithRetry(() => new Promise(() => {}), { ...fast, timeoutMs: 10_000, signal: controller.signal, label: "page" });
  controller.abort();
  await assert.rejects(running, (error) => timing.isAbort(error));

  const { AppError } = await import("../apps/mobile/src/lib/errors.ts");
  let calls = 0;
  await assert.rejects(load.loadWithRetry(async () => { calls += 1; throw new AppError("forbidden", "chat"); }, { ...fast, signal: new AbortController().signal, label: "page" }));
  assert.equal(calls, 1);
});

test("timings match the brief: 10–15 s per attempt, one retry, a watchdog for everything else", () => {
  assert.ok(load.LOAD_TIMEOUT_MS >= 10_000 && load.LOAD_TIMEOUT_MS <= 15_000);
  assert.ok(load.WATCHDOG_MS > load.LOAD_TIMEOUT_MS * 2 + load.RETRY_DELAY_MS);
  assert.ok(load.SLOW_AFTER_MS < load.LOAD_TIMEOUT_MS);
});

test("eased scrolling settles in 350–450 ms without overshoot", () => {
  assert.ok(scroll.SETTLE_MS >= 350 && scroll.SETTLE_MS <= 450);
  let previous = -Infinity;
  for (let i = 0; i <= 100; i += 1) {
    const value = scroll.easedOffset(0, 500, i / 100);
    assert.ok(value >= previous && value <= 500, "monotonic, never past the target");
    previous = value;
  }
  assert.equal(scroll.easedOffset(0, 500, 1.4), 500);
  // Drive the animation with a fake frame clock.
  const queue = [];
  const seen = [];
  let finished = false;
  scroll.animateScroll({ from: 800, to: 0, step: (v) => seen.push(v), done: () => { finished = true; } }, (cb) => queue.push(cb), () => undefined);
  for (let time = 0; !finished && time <= 1000; time += 16) queue.shift()?.(time);
  assert.ok(finished);
  assert.equal(seen.at(-1), 0);
  assert.ok(seen.every((v) => v >= 0 && v <= 800));
});

test("the chat screen can't get stuck: timeouts, Retry, cache-first, no paused queries", () => {
  const screen = mobile("app/chats/[id].tsx");
  assert.match(screen, /title="Couldn't load messages"/);
  assert.match(screen, /retryLabel="Retry"/);
  assert.match(screen, /networkMode: "always"/);
  assert.match(screen, /loadWithRetry\(/);
  assert.match(screen, /WATCHDOG_MS/);
  assert.match(screen, /peekSnapshot\(id\)/);
  assert.match(screen, /readSnapshot\(id\)/);
  assert.match(screen, /saveSnapshot\(/);
  assert.match(screen, /controller\.current\?\.abort\(\)/);
  assert.match(screen, /<ChatScreen key=\{id \|\| "none"\} id=\{id\} \/>/, "one screen instance per chat");
  assert.match(screen, /accessibilityLabel=\{refreshing \? "Refreshing messages" : "Refresh messages"\}/, "refresh sits in the header (top), not at the composer");
  assert.doesNotMatch(screen, /<RefreshControl/);
  assert.match(screen, /Connecting…/);
  assert.match(screen, /queued\.current\.push\(job\)/, "messages typed while loading are queued");
  assert.match(screen, /haptic\.tap\(\)/);
  assert.match(screen, /logChatError\("page"/);
  // The skeleton never decides on its own: an error view always wins over it.
  assert.match(screen, /\{blockingError \? \(\s*<ErrorState/);
  assert.match(screen, /pointerEvents="none" accessibilityLabel="Loading messages"/);
  // Virtualized, 60 fps list that opens at the newest message.
  for (const prop of ["inverted", "windowSize={11}", "maxToRenderPerBatch={10}", "removeClippedSubviews", "maintainVisibleContentPosition"]) assert.ok(screen.includes(prop), prop);
  assert.match(screen, /export \{ RouteErrorBoundary as ErrorBoundary \}/);
  assert.doesNotMatch(screen, /InteractionManager/, "removed from React Native 0.88");
});

test("the engine and keys never block or poison later opens", () => {
  const engine = mobile("src/features/chat/engine.ts");
  assert.match(engine, /withDeadline\(readSealed<Cache>/);
  assert.match(engine, /if \(loading\.get\(conversationId\) === job\) loading\.delete\(conversationId\);\s*throw error;/, "a failed cache read is forgotten");
  assert.match(engine, /withDeadline\(job, DECRYPT_DEADLINE_MS, "chat_decrypt"\)/);
  assert.match(engine, /await yieldToUi\(\);/);
  const e2ee = mobile("src/features/chat/crypto/e2ee.ts");
  assert.ok((e2ee.match(/await yieldToUi\(\);/g) ?? []).length >= 5, "key generation and decryption yield to the UI");
  const vault = mobile("src/features/chat/crypto/vault.ts");
  assert.match(vault, /withDeadline\(\(async \(\) => \{/);
  assert.match(vault, /const key = await vaultKey\(\);\n  try \{/, "a key that can't be read throws instead of returning an empty document");
  assert.match(mobile("src/features/chat/crypto/signal-store.ts"), /this\.loaded = null; throw error;/);
  assert.match(mobile("src/features/chat/api.ts"), /request\.abortSignal\(signal\)/);
  assert.match(mobile("src/features/chat/snapshot.ts"), /writeSealed\(docName\(conversationId\), latest\)/, "cached messages are sealed on the phone");
  assert.match(engine, /clearSnapshots\(\);/, "sign-out clears cached messages");
});
