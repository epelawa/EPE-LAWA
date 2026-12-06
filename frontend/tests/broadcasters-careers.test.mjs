import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const root = new URL('../../', import.meta.url);
const read = (path) => readFile(new URL(path, root), 'utf8');

test('broadcasters and careers tables are staff-gated with public reads through security-invoker views', async () => {
  const migration = await read('backend/supabase/migrations/20261203220000_broadcasters_and_careers.sql');

  assert.match(migration, /insert into public\.capabilities \(key, description\) values\s*\n\s*\('careers\.manage', 'Publish job openings and review applications'\)/);
  assert.match(migration, /create table if not exists public\.broadcasters/);
  assert.match(migration, /create table if not exists public\.job_postings/);
  assert.match(migration, /create table if not exists public\.job_applications/);

  assert.match(migration, /alter table public\.broadcasters enable row level security;/);
  assert.match(migration, /alter table public\.job_postings enable row level security;/);
  assert.match(migration, /alter table public\.job_applications enable row level security;/);

  assert.match(migration, /create or replace view public\.published_broadcasters\s*\n\s*with \(security_invoker = true\)/);
  assert.match(migration, /create or replace view public\.open_job_postings\s*\n\s*with \(security_invoker = true\)/);
  assert.match(migration, /grant select on public\.published_broadcasters to anon, authenticated;/);
  assert.match(migration, /grant select on public\.open_job_postings to anon, authenticated;/);

  assert.match(migration, /create policy broadcasters_read_published on public\.broadcasters/);
  assert.match(migration, /create policy job_postings_read_open on public\.job_postings/);
  assert.doesNotMatch(migration, /create policy job_applications_anon[^_]/, 'applications have no anon policy');
  assert.match(migration, /using \(public\.has_capability\('careers\.manage'\)\);/, 'staff reads are capability-gated');
});

test('every write goes through capability-gated security-definer RPCs', async () => {
  const migration = await read('backend/supabase/migrations/20261203220000_broadcasters_and_careers.sql');

  assert.match(migration, /create or replace function public\.broadcaster_save\(/);
  assert.match(migration, /create or replace function public\.job_save\(/);
  assert.match(migration, /create or replace function public\.job_application_decide\(/);
  assert.match(migration, /perform public\.require_capability\('radio\.manage'\);/);
  assert.match(migration, /perform public\.require_capability\('careers\.manage'\);/);
  assert.match(migration, /message = 'broadcaster_revision_conflict'/);
  assert.match(migration, /message = 'job_revision_conflict'/);
  assert.match(migration, /message = 'decision_note_required'/);
  assert.match(migration, /where id = p_id and revision = p_expected_revision/);
  assert.match(migration, /revoke all on function public\.broadcaster_save\(uuid, integer, text, text, text, text, text, integer, text\) from public, anon;/);
  assert.match(migration, /revoke all on function public\.job_save\(uuid, integer, text, text, text, text, text, text, date, text\) from public, anon;/);
  assert.match(migration, /revoke all on function public\.job_application_decide\(uuid, text, text\) from public, anon;/);
  assert.match(migration, /public\.audit_event\('staff', 'broadcaster\.save'/);
  assert.match(migration, /public\.audit_event\('staff', 'job\.save'/);
  assert.match(migration, /public\.audit_event\('staff', 'job\.application_decide'/);
});

test('the public broadcasters page reads the published view and renders profiles without next/image', async () => {
  const [page, css] = await Promise.all([
    read('frontend/apps/main/app/broadcasters/page.tsx'),
    read('frontend/apps/main/app/broadcasters/broadcasters.module.css'),
  ]);

  assert.match(page, /pageMetadata\(\{\s*\n\s*title: "Broadcasters"/);
  assert.match(page, /from\("published_broadcasters"\)/);
  assert.match(page, /\.order\("sort_order", \{ ascending: true \}\)/);
  assert.match(page, /publicMediaUrl\(person\.photo_key\)/);
  assert.doesNotMatch(page, /from "next\/image"/, 'remote media uses plain img, matching the itan page pattern');
  assert.match(page, /@next\/next\/no-img-element/);
  assert.match(page, /person\.photo_alt \?\? `Portrait of \$\{person\.name\}`/, 'a photo never renders without alt text');
  assert.match(page, /EmptyPanel/);
  assert.match(page, /Notice tone="danger" role="alert"/);

  assert.match(css, /\.roster/);
  assert.match(css, /\.card/);
  assert.match(css, /\.photo/);
});

test('the public careers page lists open jobs and applications submit through the guarded server action', async () => {
  const [page, form, actions, css] = await Promise.all([
    read('frontend/apps/main/app/careers/page.tsx'),
    read('frontend/apps/main/app/careers/application-form.tsx'),
    read('frontend/apps/main/app/careers/actions.ts'),
    read('frontend/apps/main/app/careers/careers.module.css'),
  ]);

  assert.match(page, /pageMetadata\(\{\s*\n\s*title: "Careers"/);
  assert.match(page, /from\("open_job_postings"\)/);
  assert.match(page, /\.order\("published_at", \{ ascending: false \}\)/);
  // Cached page: no per-visitor session read; the form reads sign-in in the browser.
  assert.doesNotMatch(page, /currentSubmitterHint|getUser|cookies\(\)/);
  assert.match(page, /<ApplicationForm jobId=\{job\.id\}/);

  assert.match(form, /useActionState\(submitJobApplication/);
  assert.match(form, /<input type="hidden" name="job_id" value=\{jobId\} \/>/);
  assert.doesNotMatch(form, /HumanCheck/);
  assert.match(form, /<GuestContactFields \/>/);
  assert.match(form, /<SubmitButton pendingLabel="Sending\u2026"/);

  assert.match(actions, /"use server";/);
  assert.match(actions, /resolvePublicSubmitter\(f\)/);
  assert.doesNotMatch(actions, /verifyHumanCheck|turnstile/i);
  assert.match(actions, /formRateAllowance\("job_application"\)/);
  assert.match(actions, /formAdminClient\(\)/);
  assert.match(actions, /\.eq\("status", "open"\)/, 'applications are only accepted while the job is open');
  assert.match(actions, /\.from\("job_applications"\)\.insert\(/);
  // Applications are private, so sending one never rebuilds the cached public careers page.
  assert.doesNotMatch(actions, /revalidatePath/);

  assert.match(css, /\.list/);
  assert.match(css, /\.head/);
  assert.match(css, /\.apply/);
});

test('admin can manage the roster and jobs with the right capabilities', async () => {
  const [bcPage, bcActions, careersPage, careersActions, nav, caps] = await Promise.all([
    read('frontend/apps/admin/app/(protected)/broadcasters/page.tsx'),
    read('frontend/apps/admin/app/(protected)/broadcasters/actions.ts'),
    read('frontend/apps/admin/app/(protected)/careers/page.tsx'),
    read('frontend/apps/admin/app/(protected)/careers/actions.ts'),
    read('frontend/apps/admin/lib/navigation.ts'),
    read('frontend/apps/admin/lib/capability-groups.ts'),
  ]);

  assert.match(bcPage, /p_capability: "radio\.manage"/, "has_capability counts roles as well as single grants");
  assert.match(bcPage, /rpc\("broadcaster_save"|from\("broadcasters"\)/);
  assert.match(bcActions, /uploadPhoto/);
  assert.match(bcActions, /media\/broadcasters\//);
  assert.match(bcActions, /PHOTO_MAX_BYTES = 10_485_760/);
  assert.match(bcActions, /db\.rpc\("broadcaster_save", \{/);
  assert.doesNotMatch(bcPage, /from "next\/image"/, 'remote photos render as plain img in admin too');
  assert.match(bcPage, /@next\/next\/no-img-element/);

  assert.match(careersPage, /p_capability: "careers\.manage"/, "has_capability counts roles as well as single grants");
  assert.match(careersPage, /from\("job_applications"\)/);
  assert.match(careersPage, /decideApplication/);
  assert.match(careersActions, /deadline-past/);
  assert.match(careersActions, /db\.rpc\("job_save", \{/);
  assert.match(careersActions, /db\.rpc\("job_application_decide", \{/);

  assert.match(nav, /label: "Broadcasters", href: "\/broadcasters", hint: "On-air roster profiles", group: "MEDIA"/);
  assert.match(nav, /label: "Careers", href: "\/careers", hint: "Job postings and applications", group: "PEOPLE & WORK"/);
  assert.match(nav, /"\/broadcasters": \["radio\.manage"\]/);
  assert.match(nav, /"\/careers": \["careers\.manage"\]/);
  assert.match(caps, /label: "Careers"/);
  assert.match(caps, /key: "careers\.manage"/);
});

test('the main app mirrors the admin routes, nav, drawer and sitemap', async () => {
  const [bcMirror, careersMirror, nav, mobileNav, i18n, sitemap] = await Promise.all([
    read('frontend/apps/main/app/admin/(protected)/broadcasters/page.tsx'),
    read('frontend/apps/main/app/admin/(protected)/careers/page.tsx'),
    read('frontend/apps/main/lib/navigation.ts'),
    read('frontend/apps/main/lib/mobile-navigation.ts'),
    read('frontend/apps/main/lib/i18n-messages.ts'),
    read('frontend/apps/main/app/sitemap.ts'),
  ]);

  assert.match(bcMirror, /export \{ default, dynamic \} from "\.\.\/\.\.\/\.\.\/\.\.\/\.\.\/admin\/app\/\(protected\)\/broadcasters\/page";/);
  assert.match(careersMirror, /export \{ default, dynamic \} from "\.\.\/\.\.\/\.\.\/\.\.\/\.\.\/admin\/app\/\(protected\)\/careers\/page";/);

  assert.match(nav, /\{ label: "Broadcasters", href: "\/broadcasters", hint: "On-air radio team" \}/);
  assert.match(nav, /\{ label: "Careers", href: "\/careers", hint: "Jobs for hire" \}/);
  assert.match(mobileNav, /\["\/broadcasters", "Broadcasters"\]/);
  assert.match(mobileNav, /\["\/careers", "Careers"\]/);
  assert.match(i18n, /"nav:\/broadcasters": "Broadcasters"/);
  assert.match(i18n, /"nav:\/careers": "Careers"/);
  assert.match(i18n, /"nav:\/broadcasters": "\u00c0w\u1ecdn \u00c0gb\u00e9gb\u00e9r\u00f2y\u1ecd\u0301"/);
  assert.match(sitemap, /"\/broadcasters",/);
  assert.match(sitemap, /"\/careers",/);
});

test('the hamburger drawer collapses its groups behind accessible toggles', async () => {
  const [header, css] = await Promise.all([
    read('frontend/apps/main/components/site-header.tsx'),
    read('frontend/apps/main/components/navigation-refinement.css'),
  ]);

  assert.match(header, /openGroup/);
  assert.match(header, /drawer-group__toggle/);
  assert.match(header, /aria-expanded=\{open\}/);
  assert.match(header, /aria-controls=\{`drawer-panel-/);
  assert.match(header, /drawer-group__panel" data-open=\{open \? "true" : "false"\}/);
  assert.match(header, /inert=\{!open\}/, 'collapsed groups leave the tab order');

  assert.match(css, /\.drawer-group__toggle \{ display:flex; width:100%; min-height:44px;/);
  assert.match(css, /\.drawer-group__panel \{ display:grid; grid-template-rows:0fr;/);
  assert.match(css, /\.drawer-group__panel\[data-open="true"\] \{ grid-template-rows:1fr; \}/);
  assert.match(css, /transition:grid-template-rows 240ms var\(--ease-out\)/);
  assert.match(css, /drawer-group__panel \{ scroll-behavior:auto; transition-duration:\.01ms!important; \}/);
  assert.doesNotMatch(css, /\.drawer-group\[data-cols/);
});
