import { test } from 'node:test';
import assert from 'node:assert/strict';
import { staticAssetPath, staticAssetProblem } from './production/asset-diagnostics.ts';
const document = 'https://epelawa.com/contact';
const asset = 'https://epelawa.com/_next/static/chunks/app/layout-example.js?dpl=build&secret=never-log#fragment';
test('asset evidence diagnoses chunk status/MIME without recording queries, fragments, cross-origin URLs or private paths', () => {
  assert.equal(staticAssetPath(document, asset), '/_next/static/chunks/app/layout-example.js');
  for (const url of ['not a URL', 'https://external.invalid/_next/static/a.js', 'https://epelawa.com/api/member?token=x', 'https://user:pass@epelawa.com/_next/static/a.js']) assert.equal(staticAssetPath(document, url), null);
  const problem = staticAssetProblem(document, asset, 404, 'text/plain; charset=utf-8', 'HIT');
  assert.match(problem, /layout-example.js returned 404; type=text\/plain; cache=HIT/);
  assert.doesNotMatch(problem, /secret|never-log|fragment|dpl=/);
  assert.match(staticAssetProblem(document, asset, 200, 'text/html', 'MISS'), /returned 200; type=text\/html/);
  assert.equal(staticAssetProblem(document, asset, 200, 'application/javascript; charset=utf-8', 'HIT'), null);
  assert.equal(staticAssetProblem(document, asset.replace('.js?', '.css?'), 200, 'text/css', 'HIT'), null);
  assert.match(staticAssetProblem(document, asset.replace('.js?', '.css?'), 200, 'text/plain', 'HIT'), /type=text\/plain/);
});
test('production diagnostics keep bad build assets as findings, not ignored noise', async () => {
  const { watchPage } = await import('./production/helpers.ts');
  const handlers = new Map();
  const page = { on: (name, fn) => handlers.set(name, fn), url: () => document };
  const problems = watchPage(page);
  handlers.get('response')({ headers: () => ({ 'content-type': 'text/plain', 'x-vercel-cache': 'MISS' }), url: () => asset, status: () => 404 });
  handlers.get('requestfailed')({ url: () => asset });
  assert.equal(problems.length, 2);
  assert.ok(problems.every((problem) => problem.includes('/_next/static/chunks/app/layout-example.js')));
  assert.ok(problems.every((problem) => !problem.includes('never-log')));
});
