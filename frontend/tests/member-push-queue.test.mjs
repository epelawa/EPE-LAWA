import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { pushOutcome } from "../apps/main/lib/member-push-outcome.ts";

const route = readFileSync(new URL("../apps/main/app/api/push/member/route.ts", import.meta.url), "utf8");
const fanout = readFileSync(new URL("../apps/main/lib/push-fanout.ts", import.meta.url), "utf8");
const signout = readFileSync(new URL("../apps/main/lib/push-signout.ts", import.meta.url), "utf8");
const actions = readFileSync(new URL("../apps/main/app/auth/actions.ts", import.meta.url), "utf8");
const subscribe = readFileSync(new URL("../apps/main/app/api/notifications/subscribe/route.ts", import.meta.url), "utf8");

const now = Date.parse("2026-12-06T12:00:00Z");
const fresh = new Date(now - 60_000).toISOString();
const old = new Date(now - 11 * 60_000).toISOString();

test("member push: the queue records what really happened", () => {
  assert.equal(pushOutcome({ sent: 1, gone: 0, failed: 2 }, fresh, now), "sent", "one device accepted it");
  assert.equal(pushOutcome({ sent: 0, gone: 0, failed: 0 }, fresh, now), "skipped", "no device to send to");
  assert.equal(pushOutcome({ sent: 0, gone: 2, failed: 0 }, fresh, now), "skipped", "every device had gone");
  assert.equal(pushOutcome({ sent: 0, gone: 0, failed: 1 }, fresh, now), "retry", "a rejected only device is retried");
  assert.equal(pushOutcome({ sent: 0, gone: 0, failed: 1 }, old, now), "failed", "and given up after 10 minutes");
  assert.equal(pushOutcome({ sent: 0, gone: 0, failed: 0, lookupFailed: true }, fresh, now), "retry", "an unread device list is retried");
  assert.equal(pushOutcome(null, fresh, now), "retry");
  assert.equal(pushOutcome(null, old, now), "failed");
  assert.equal(pushOutcome({ sent: 0, gone: 0, failed: 0, deferred: 2 }, fresh, now), "release", "not started: straight back to the queue");
});

test("member push: small claims inside a time budget; unstarted rows go back", () => {
  assert.match(route, /member_push_claim", \{ p_limit: CLAIM_SIZE \}/);
  assert.match(route, /if \(Date\.now\(\) >= deadline\) \{\s*await finish\(db, row\.id, "release"\)/);
  // The deadline always goes along; the channel and admin flag pick the Android channel and admin devices.
  assert.match(route, /fanoutPushToMember\(db, row\.user_id, payload, \{ deadline[,}]/);
  assert.match(route, /for \(let attempt = 0; attempt < 3; attempt \+= 1\)/, "the final state is retried");
  const exported = [...route.matchAll(/^export (?:const|async function|function) (\w+)/gm)].map((match) => match[1]).sort();
  assert.deepEqual(exported, ["POST", "dynamic", "maxDuration"], "route files export only handlers and route config");
});

test("member push: one failing device list does not cancel the others", () => {
  const member = fanout.slice(fanout.indexOf("export async function fanoutPushToMember"));
  assert.doesNotMatch(member, /if \((devices|mobile|legacy)\.error\) return null/);
  assert.match(member, /if \(!lookups\) return null/);
  assert.match(member, /if \(late\(\)\) \{ deferred \+= 1; continue; \}/);
});

test("sign-out unlinks only this browser from the member's personal alerts", () => {
  assert.match(subscribe, /await rememberPushDevice\(hash\)/);
  assert.match(subscribe, /await forgetPushDevice\(\)/);
  assert.match(signout, /httpOnly: true/);
  assert.match(signout, /\.eq\("endpoint_hash", hash\)\.eq\("user_id", userId\)/, "only this device, only if it is this member's");
  assert.equal((actions.match(/await unlinkThisBrowser\(supabase\); await supabase\.auth\.signOut/g) ?? []).length, 2);
});
