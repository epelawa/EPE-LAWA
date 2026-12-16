/**
 * Blocked words on the member's phone (T151): admins add phrases in Admin → Chat
 * moderation; the server blocks them where it can read the text (General Group,
 * channels). Personal chats, groups and Saved Messages are end-to-end encrypted,
 * so the phone checks the same list BEFORE sealing and queueing a message. The
 * migration gives members exactly the block phrases — nothing else about the
 * moderation data — and the table itself stays service-role only.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const mobile = (path) => readFileSync(new URL(`../apps/mobile/${path}`, import.meta.url), "utf8");
const backend = (path) => readFileSync(new URL(`../../backend/${path}`, import.meta.url), "utf8");

test("the phone fetches only the block phrases and keeps them sealed, refreshed daily", () => {
  const api = mobile("src/features/chat/api.ts");
  assert.match(api, /export const fetchBlockedWords = \(\) => call<string\[\]>\("chat_blocked_words"\)/);
  const words = mobile("src/features/chat/blocked-words.ts");
  assert.match(words, /const REFRESH_MS = 24 \* 60 \* 60 \* 1000/);
  assert.match(words, /readSealed<Saved \| null>\(DOC, null\)/);
  assert.match(words, /writeSealed\(DOC, memory\)/);
  // A refusal or an old copy never becomes an empty list that would block nothing silently.
  assert.match(words, /\.catch\(\(\) => memory\?\.phrases \?\? \[\]\)/);
  assert.match(words, /p\.trim\(\)\.length >= 2/);
  // Longest phrase wins, so a phrase inside another phrase still reports the full one.
  assert.match(words, /sort\(\(a, b\) => b\.length - a\.length\)/);
});

test("sending stops before sealing when the text has a blocked word, in every chat kind", () => {
  const screen = mobile("app/chats/[id].tsx");
  const send = screen.slice(screen.indexOf("const send = async (outgoing: Outgoing) => {"));
  const head = send.slice(0, send.indexOf("if (editing) {"));
  assert.match(head, /await findBlockedPhrase\(outgoing\.content\.body\)/);
  assert.match(head, /showToast\(/);
  assert.match(head, /haptic\.warning\(\)/);
  assert.doesNotMatch(head, /putOutbox|editContent|sendContent/, "nothing is queued or sealed before the check");
  assert.match(screen, /import \{ findBlockedPhrase \} from "\.\.\/\.\.\/src\/features\/chat\/blocked-words";/);
});

test("the RPC hands members the block phrases only, and the table stays locked", () => {
  const sql = backend("supabase/migrations/20270205090000_chat_blocked_words_rpc.sql");
  assert.match(sql, /security definer/);
  assert.match(sql, /where f\.action = 'block'/);
  assert.match(sql, /revoke all on function public\.chat_blocked_words\(\) from public/);
  assert.match(sql, /revoke all on function public\.chat_blocked_words\(\) from anon/);
  assert.match(sql, /grant execute on function public\.chat_blocked_words\(\) to authenticated/);
  // Additive: no table, policy or grant changes to what exists.
  assert.doesNotMatch(sql, /create table|alter table|create policy|grant select|grant insert/);
  const schema = backend("supabase/migrations/20270115090000_square_chat_schema.sql");
  assert.match(schema, /revoke all on public\.%I from public, anon, authenticated/, "chat_word_filters stays service-role only");
});

test("the admin note tells the truth about where filters apply", () => {
  const moderation = mobile("app/admin/moderation.tsx");
  assert.match(moderation, /on the member's own phone before the message is sealed/);
  assert.match(moderation, /Flagged words apply where the text is readable/);
});
