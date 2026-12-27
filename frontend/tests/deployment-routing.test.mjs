import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nextDeploymentId } from '../deployment-id.ts';
import { cdnListCacheHeader, CDN_LIST_CACHE } from '../apps/main/lib/cdn-cache.ts';
import { readFileSync } from 'node:fs';

test('deployment identity uses the supported Next override then unique Vercel identity, never a commit fallback', () => {
  assert.equal(nextDeploymentId({}), undefined);
  assert.equal(nextDeploymentId({ VERCEL_DEPLOYMENT_ID: 'dpl_example-1' }), 'dpl_example-1');
  assert.equal(nextDeploymentId({ NEXT_DEPLOYMENT_ID: 'next-explicit', VERCEL_DEPLOYMENT_ID: 'dpl_other' }), 'next-explicit');
  for (const id of ['../bad', 'bad?id=1', 'bad\r\nx-test:1', 'x'.repeat(201)]) assert.throws(() => nextDeploymentId({ VERCEL_DEPLOYMENT_ID: id }), /Invalid public deployment/);
  const turbo = JSON.parse(readFileSync(new URL('../../turbo.json', import.meta.url), 'utf8'));
  for (const key of ['NEXT_DEPLOYMENT_ID', 'VERCEL_DEPLOYMENT_ID']) assert.ok(turbo.tasks.build.env.includes(key));
  assert.ok(turbo.globalDependencies.includes('frontend/deployment-id.ts'));
  for (const app of ['main', 'admin']) {
    const config = readFileSync(new URL(`../apps/${app}/next.config.ts`, import.meta.url), 'utf8');
    assert.match(config, /deploymentId: nextDeploymentId\(\)/);
  }
});
test('only anonymous plain HTML requests receive the public-list CDN override', () => {
  assert.equal(cdnListCacheHeader('GET', '/business-directory', new Headers()), CDN_LIST_CACHE);
  assert.equal(cdnListCacheHeader('HEAD', '/news', new Headers()), CDN_LIST_CACHE);
  for (const name of ['authorization', 'cookie', 'rsc', 'next-router-prefetch', 'next-action', 'next-router-state-tree', 'next-url', 'x-nextjs-data', 'range']) {
    for (const value of ['', 'synthetic']) assert.equal(cdnListCacheHeader('GET', '/business-directory', new Headers({ [name]: value })), null, name);
  }
  for (const value of ['no-cache', 'no-store', 'max-age=0, no-cache']) assert.equal(cdnListCacheHeader('GET', '/news', new Headers({ 'cache-control': value })), null);
  assert.equal(cdnListCacheHeader('GET', '/admin', new Headers()), null);
  assert.equal(cdnListCacheHeader('POST', '/news', new Headers()), null);
});
