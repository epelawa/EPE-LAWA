import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

const source = readFileSync(new URL('../apps/mobile/src/lib/native-monitoring.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;

function fixture({ dsn = '', dev = false } = {}) {
  let options;
  let initCount = 0;
  const captured = [];
  const mocks = {
    './config': { APP_BUILD_ID: '1.7.0+test' },
    '@sentry/react-native': {
      init: (value) => { options = value; initCount += 1; },
      captureException: (error) => { captured.push(error); },
    },
  };
  const exports = {};
  runInNewContext(compiled, {
    exports,
    require: (key) => { assert.ok(mocks[key], key); return mocks[key]; },
    process: { env: { EXPO_PUBLIC_SENTRY_DSN: dsn, EXPO_PUBLIC_SENTRY_ENVIRONMENT: 'test' } },
    __DEV__: dev,
    console,
  });
  return {
    start: () => exports.startNativeMonitoring(),
    capture: (report) => exports.captureNativeError(report),
    privateEvent: exports.privateNativeMonitoringEvent,
    options: () => options,
    initCount: () => initCount,
    captured,
  };
}

test('native monitoring stays unloaded without a DSN or in development', async () => {
  const unconfigured = fixture();
  await unconfigured.start();
  unconfigured.capture({ message: 'not sent', stack: null });
  assert.equal(unconfigured.initCount(), 0);
  assert.equal(unconfigured.captured.length, 0);

  const development = fixture({ dsn: 'https://dsn.example.invalid/1', dev: true });
  await development.start();
  assert.equal(development.initCount(), 0);
});

test('configured monitoring forwards only bounded scrubbed JavaScript reports', async () => {
  const app = fixture({ dsn: 'https://dsn.example.invalid/1' });
  const starting = app.start();
  app.capture({ message: 'clean message', stack: 'clean stack' });
  await starting;
  assert.equal(app.initCount(), 1);
  const options = app.options();
  assert.equal(options.dsn, 'https://dsn.example.invalid/1');
  assert.equal(options.environment, 'test');
  assert.equal(options.release, '1.7.0+test');
  assert.equal(options.defaultIntegrations, false);
  assert.equal(options.enableNative, false);
  assert.equal(options.enableNativeCrashHandling, false);
  assert.equal(options.sendDefaultPii, false);
  assert.equal(options.maxBreadcrumbs, 0);
  assert.equal(options.tracesSampleRate, 0);
  assert.equal(options.beforeBreadcrumb(), null);
  assert.equal(app.captured.length, 1);
  assert.equal(app.captured[0].message, 'Application error');
  assert.equal(app.captured[0].stack, 'clean stack');
});

test('native event filtering removes identity, request, breadcrumb and free-form context', () => {
  const app = fixture();
  const clean = app.privateEvent({
    event_id: 'event',
    message: 'member@example.com private message',
    user: { email: 'member@example.com' },
    request: { url: 'https://epelawa.com/?token=secret' },
    breadcrumbs: [{ message: 'private' }],
    contexts: { device: { name: 'private' } },
    extra: { password: 'secret' },
    exception: { values: [{
      type: 'TypeError',
      value: 'member@example.com private message',
      stacktrace: { frames: [{ filename: 'https://epelawa.com/app.js?token=secret', lineno: 4, colno: 2, in_app: true }] },
    }] },
  });
  assert.deepEqual(Object.keys(clean).sort(), ['event_id', 'exception', 'message'].sort());
  assert.equal(clean.message, 'Application error');
  assert.equal(clean.exception.values[0].value, 'Error details withheld for privacy');
  assert.equal(clean.exception.values[0].stacktrace.frames[0].filename, '/app.js');
  assert.equal(JSON.stringify(clean).includes('member@example.com'), false);
  assert.equal(JSON.stringify(clean).includes('secret'), false);
});
