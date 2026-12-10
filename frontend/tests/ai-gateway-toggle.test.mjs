import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";

const settings = readFileSync(new URL("../apps/main/lib/ai/settings.ts", import.meta.url), "utf8");
const openrouter = readFileSync(new URL("../apps/main/lib/ai/openrouter.ts", import.meta.url), "utf8");
const aiActions = readFileSync(new URL("../apps/admin/lib/ai-actions.ts", import.meta.url), "utf8");
const scheduler = readFileSync(new URL("../apps/admin/app/(protected)/ai-scheduler/page.tsx", import.meta.url), "utf8");
const migration = readFileSync(new URL("../../backend/supabase/migrations/20261209100000_ai_provider_gateways.sql", import.meta.url), "utf8");

test("the owner can switch each model gateway off and back on from the AI Scheduler", () => {
  assert.match(aiActions, /export async function toggleProvider\(form: FormData\)/);
  assert.match(aiActions, /ai_providers_save", \{ p_disabled: JSON\.stringify\(\[\.\.\.off\]\) \}/);
  assert.match(aiActions, /settings\.provider_toggle/);
  assert.match(aiActions, /providers-last/, "the last keyed gateway cannot be switched off by accident");
  assert.match(scheduler, /toggleProvider/);
  assert.match(scheduler, /Stop using this gateway/);
  assert.match(scheduler, /Use this gateway/);
  assert.match(scheduler, /settings\.disabled_providers/);
  assert.match(scheduler, /const messages = AI_DESK_RESULTS;/);
  assert.match(readFileSync(new URL("../apps/main/lib/ai/desk-results.ts", import.meta.url), "utf8"), /"providers-saved"/, "the website and the app share the result wording");
});

test("a switched-off gateway is never loaded, offered or called", () => {
  assert.match(settings, /export function disabledProviderIds/);
  assert.match(settings, /disabled_providers: ProviderId\[\]/);
  assert.match(settings, /disabled_providers,actor_user_id/);
  assert.match(openrouter, /configured\.filter\(\(provider\) => !off\.has\(provider\.id\)\)/);
  assert.match(openrouter, /catalogue\.filter\(\(model\) => !off\.has\(model\.via \?\? "openrouter"\)\)/);
  assert.doesNotMatch(openrouter, /select\("job_models"\)/);
  assert.match(openrouter, /select\("job_models,disabled_providers"\)/);
  assert.match(openrouter, /off\.has\(provider\.id\)\) continue/);
});

test("the database stores the switch and only primary administrators may change it", () => {
  assert.match(migration, /add column if not exists disabled_providers jsonb not null default '\[\]'::jsonb/);
  assert.match(migration, /function public\.ai_providers_save\(p_disabled jsonb\)/);
  assert.match(migration, /staff_roles_authorized\(\)/);
  assert.match(migration, /jsonb_array_length\(p_disabled\) > 7/);
  assert.match(migration, /'openrouter', 'kilo', 'gemini', 'groq', 'cerebras', 'mistral', 'nvidia'/);
  assert.match(migration, /grant execute on function public\.ai_providers_save\(jsonb\) to authenticated/);
  assert.match(migration, /revoke all on function public\.ai_providers_save\(jsonb\) from public, anon/);
});
