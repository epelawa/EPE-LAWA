import { test } from 'node:test';
import assert from 'node:assert/strict';

const { systemReadiness } = await import('../apps/admin/lib/system-status.ts');

function tile(env, label) {
  return systemReadiness(env).find((item) => item.label === label);
}

test('Sentry and Redis are optional and honest when unconfigured', () => {
  const sentry = tile({}, 'Sentry monitoring');
  const redis = tile({}, 'Redis public cache');
  assert.equal(sentry.state, 'optional');
  assert.equal(redis.state, 'optional');
  assert.match(sentry.description, /app-problem queue/);
  assert.match(redis.description, /authoritative database/);
});

test('partial monitoring configuration is incomplete and names only variable names', () => {
  const sentry = tile({ NEXT_PUBLIC_SENTRY_DSN: 'set' }, 'Sentry monitoring');
  const redis = tile({ UPSTASH_REDIS_REST_URL: 'set' }, 'Redis public cache');
  assert.equal(sentry.state, 'incomplete');
  assert.deepEqual(sentry.missing, ['SENTRY_DSN']);
  assert.equal(redis.state, 'incomplete');
  assert.deepEqual(redis.missing, ['UPSTASH_REDIS_REST_TOKEN']);
  assert.deepEqual(sentry.set, ['NEXT_PUBLIC_SENTRY_DSN']);
});

test('complete monitoring variables are ready only as a presence indicator', () => {
  const sentry = tile({ NEXT_PUBLIC_SENTRY_DSN: 'set', SENTRY_DSN: 'set' }, 'Sentry monitoring');
  const redis = tile({ UPSTASH_REDIS_REST_URL: 'set', UPSTASH_REDIS_REST_TOKEN: 'set' }, 'Redis public cache');
  assert.equal(sentry.state, 'ready');
  assert.equal(redis.state, 'ready');
  assert.match(sentry.description, /verify redacted ingestion/);
  assert.match(redis.description, /verify real cache hits/);
});
