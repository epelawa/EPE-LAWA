import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const mainApp = (relativePath) => fs.readFileSync(path.join(root, 'frontend/apps/main', relativePath), 'utf8');
const adminApp = (relativePath) => fs.readFileSync(path.join(root, 'frontend/apps/admin', relativePath), 'utf8');
const repo = (relativePath) => fs.readFileSync(path.join(root, relativePath), 'utf8');

test('site identity is centralised as Epe Lawa with the public .com contact mailbox', () => {
  const identity = mainApp('lib/site-identity.ts');
  assert.match(identity, /SITE_AUTHOR = "Epe Lawa"/);
  assert.match(identity, /CONTACT_EMAIL = "hello@epelawa\.com"/);
  assert.match(mainApp('lib/ai/actor.ts'), /AI_ACTOR_EMAIL = "ai-assistant@epelawa\.com"/);
  const contact = mainApp('app/contact/page.tsx');
  assert.match(contact, /CONTACT_EMAIL/);
  assert.match(contact, /mailto:/);
});

test('pages, the RSS feed, calendars and structured data never show the Gmail address', () => {
  for (const file of ['app/feed.xml/route.ts', 'app/radio/programmes/ics.ts', 'lib/structured-data.ts', 'components/correction-form.tsx', 'app/business-directory/[slug]/page.tsx', 'app/news/[slug]/page.tsx']) {
    const source = mainApp(file);
    assert.doesNotMatch(source, /CONTACT_EMAIL|gmail\.com/i, file);
    // A business profile may link the listed business's own address; nothing else offers a mailbox.
    if (!file.startsWith('app/business-directory/')) assert.doesNotMatch(source, /mailto:/i, file);
  }
  assert.doesNotMatch(mainApp('app/news/[slug]/page.tsx'), /How this story was produced/);
});

test('outgoing mail documents the Resend sender and excludes Gmail SMTP credentials', () => {
  const env = repo('.env.example');
  assert.match(env, /^RESEND_API_KEY=/m);
  assert.match(env, /^AUTH_EMAIL_FROM=EPE LAWA <hello@epelawa\.com>$/m);
  assert.doesNotMatch(env, /gmail\.com|AUTH_GMAIL|NEWSLETTER_SMTP|NEWSLETTER_FROM/i);
});

test('correction reports have a forward-only migration with member RPC, staff RPC and review-gated reads', () => {
  const migration = repo('backend/supabase/migrations/20261123010000_article_correction_reports.sql');
  assert.match(migration, /create table if not exists public\.article_correction_reports/);
  assert.match(migration, /member_file_correction/);
  assert.match(migration, /staff_resolve_correction/);
  assert.match(migration, /correction_reports_staff_read/);
  assert.match(migration, /article\.review/);
  assert.match(migration, /security definer/);
  assert.match(migration, /audit_event/);
});

test('members file corrections through a rate-gated server action', () => {
  const actions = mainApp('app/news/[slug]/correction-actions.ts');
  assert.match(actions, /"use server"/);
  assert.match(actions, /member_file_correction/);
  assert.match(actions, /formRateAllowance\("article_correction"\)/);
  const form = mainApp('components/correction-form.tsx');
  assert.match(form, /BrandedDialog/);
  assert.match(form, /aria-haspopup/);
  const articlePage = mainApp('app/news/[slug]/page.tsx');
  assert.match(articlePage, /CorrectionForm/);
  assert.doesNotMatch(articlePage, /site-identity|CONTACT_EMAIL/);
});

test('staff review corrections behind the article.review capability', () => {
  const page = adminApp('app/(protected)/corrections/page.tsx');
  assert.match(page, /article\.review/);
  assert.match(page, /article_correction_reports/);
  assert.match(page, /resolveCorrection/);
  assert.match(page, /href=\{publicNewsArticleUrl\(r\.articles\.slug\)\}/);
  assert.match(page, /Recently handled/);
  const actions = adminApp('app/(protected)/corrections/actions.ts');
  assert.match(actions, /"use server"/);
  assert.match(actions, /staff_resolve_correction/);
  assert.match(actions, /has_capability/);
  const nav = adminApp('lib/navigation.ts');
  assert.match(nav, /\/corrections/);
});

test('staff can add opening hours when creating a listing directly', () => {
  const form = adminApp('components/business-create-form.tsx');
  assert.match(form, /BusinessHoursEditor/);
  const actions = adminApp('app/(protected)/business-review/actions.ts');
  assert.match(actions, /hours_json/);
  assert.match(actions, /parseBusinessHours/);
  assert.match(actions, /p_hours: hours/);
});

test('forum posts show the author avatar when one exists', () => {
  const thread = mainApp('app/forum/thread/[slug]/page.tsx');
  assert.match(thread, /avatar_key/);
  assert.match(thread, /publicMediaUrl/);
  assert.match(thread, /postAvatar/);
  const css = mainApp('app/forum/forum.module.css');
  assert.match(css, /\.postAvatar/);
});
