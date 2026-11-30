import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";

const actions = readFileSync(new URL("../apps/admin/lib/ai-chat-actions.ts", import.meta.url), "utf8");
const plan = readFileSync(new URL("../apps/admin/lib/ai-chat-plan.ts", import.meta.url), "utf8");
const page = readFileSync(new URL("../apps/admin/app/(protected)/ai-chat/page.tsx", import.meta.url), "utf8");
const migration = readFileSync(new URL("../../backend/supabase/migrations/20261204100000_ai_admin_chat_autopilot.sql", import.meta.url), "utf8");

test("the AI chat publishes, deletes members and never refuses work its tools can do", () => {
  assert.match(actions, /"type":"publish_articles"/);
  assert.match(actions, /"type":"delete_member","email"/);
  assert.match(actions, /Never refuse a request that the actions below can do/);
  assert.doesNotMatch(actions, /You never publish articles/);
  assert.match(actions, /article_publish", \{ p_article_id/);
  assert.match(actions, /admin_member_delete", \{ p_user_id: step\.member\.id, p_confirm_email: step\.member\.email \}/);
  assert.match(actions, /PUBLISHED_LAST_7_DAYS/);
  assert.match(plan, /"unpublish_articles" \| "delete_articles" \| "publish_articles"; ids: string\[\]/);
  assert.match(plan, /\| \{ type: "delete_member"; email: string \}/);
});

test("auto-run skips Confirm only for non-destructive plans; deletes always wait (Turn 28)", () => {
  assert.match(actions, /ai_admin_chat_prefs"\)\.select\("auto_confirm"\)/);
  assert.match(actions, /const needsConfirm = confirmRequired\(steps, autoRun\);/);
  assert.match(plan, /if \(planIsDestructive\(steps\)\) return true;/);
  assert.match(actions, /needs_confirm: wantedConfirm/);
  assert.match(actions, /export async function toggleAdminChatAutoConfirm/);
  assert.match(plan, /steps\.some\(\(step\) => step\.type === "delete_member"\)/);
  assert.match(plan, /step\.type === "delete_articles" \|\| step\.type === "publish_articles"/);
});

test("the chat page shows the auto-run toggle and records the switch", () => {
  assert.match(page, /toggleAdminChatAutoConfirm/);
  assert.match(page, /ai_admin_chat_prefs/);
  assert.match(page, /autoConfirm \? "Auto-run ON" : "Auto-run OFF"/);
  assert.match(page, /"auto-on": \{ tone: "warning"/);
  assert.match(page, /Delete the member account someone@example\.com/);
  assert.match(migration, /create table if not exists public\.ai_admin_chat_prefs/);
  assert.match(migration, /auto_confirm boolean not null default false/);
});
