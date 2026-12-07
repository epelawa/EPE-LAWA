import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const source = async (path) => readFile(new URL(path, import.meta.url), "utf8");

test("forum categories are seeded by an idempotent migration and live on the listing route", async () => {
  const seed = await source("../../backend/supabase/migrations/20261124140000_forum_categories_seed.sql");
  assert.match(seed, /insert into public\.forum_categories/);
  assert.match(seed, /on conflict \(slug\) do nothing/);
  for (const slug of ["welcome", "general", "community-matters", "marketplace", "events", "health", "learning-jobs", "housing"]) {
    assert.match(seed, new RegExp(`\\('${slug}',`));
  }
});

test("notification channel preferences are dashboard-only with a session-scoped upsert", async () => {
  const actions = await source("../apps/main/app/dashboard/actions.ts");
  assert.match(actions, /updateNotificationPreferences/);
  assert.match(actions, /from\("notification_preferences"\)[\s\S]*?upsert\(\{ user_id: user\.id/);
  assert.doesNotMatch(actions, /service.?role/i);

  const page = await source("../apps/main/app/dashboard/page.tsx");
  assert.match(page, /NotificationPreferencesPanel/);
  assert.match(page, /from\("notification_preferences"\)[\s\S]*?maybeSingle\(\)/);
  assert.match(page, /updateNotificationPreferences/);
  for (const channel of ["in_app_news", "in_app_radio", "in_app_comments", "in_app_forum", "push_news", "push_radio", "push_comments", "push_forum"]) {
    assert.match(page, new RegExp(channel), channel);
  }
  const css = await source("../apps/main/app/dashboard/dashboard.module.css");
  assert.match(css, /\.prefsPanel/);
  assert.match(css, /\.prefSwitch/);
});
