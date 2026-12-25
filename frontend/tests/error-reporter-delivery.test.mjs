// Execute the actual mobile reporter with native I/O replaced at the boundary.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

const source = readFileSync(new URL('../apps/mobile/src/lib/error-reporter.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const turn = () => new Promise(setImmediate);
function fixture(saved = []) {
  let now = 1795696200000;
  let listen;
  let count = 0;
  let disk = saved;
  const timers = [];
  const sent = [];
  let reply = async () => ({ ok: true, status: 200, data: { retry: [] } });
  const mocks = {
    'expo-crypto': { randomUUID: () => `ab000000-0000-4000-8000-${String(++count).padStart(12, '0')}` },
    'react-native': { Platform: { OS: 'android' } },
    './crash-guard': { onErrorReported: (fn) => { listen = fn; } },
    './config': { APP_VERSION: 'test' },
    './http': { siteRequest: async (_path, options) => { sent.push(JSON.parse(JSON.stringify(options.body.reports))); return reply(); } },
    './storage': { readJson: async () => structuredClone(disk), writeJson: async (_name, value) => { disk = structuredClone(value); } },
  };
  const exports = {};
  runInNewContext(compiled, { exports, require: (key) => { assert.ok(mocks[key], key); return mocks[key]; },
    __DEV__: false, setTimeout: (fn) => { timers.push(fn); return fn; }, Date: { now: () => now }, console });
  return {
    start: () => exports.startErrorReporting(),
    error: (message) => listen({ where: 'fixture', message, stack: null }),
    send: async () => { timers.shift()?.(); await turn(); },
    sent, disk: () => disk, advance: (ms) => { now += ms; },
    reply: (fn) => { reply = fn; },
  };
}
test('mobile queue upgrades legacy delivery IDs and keeps original occurrence time across retries', async () => {
  const old = { platform: 'android', version: '1.7.0', place: 'fixture', message: 'old fixture', stack: null, screen: '/news', at: 1795696200000 };
  const app = fixture([old]);
  app.reply(async () => { throw new Error('response lost'); });
  app.start();
  await turn();
  await app.send();
  assert.equal(app.sent[0][0].at, old.at);
  const id = app.sent[0][0].eventId;
  assert.match(id, /^[a-f0-9-]{36}$/);
  assert.equal(app.disk()[0].eventId, id, 'persist before sending');
  app.error('new fixture');
  app.reply(async () => ({ ok: true, status: 200, data: { retry: [1] } }));
  await app.send();
  assert.equal(app.sent[1][0].eventId, id);
  assert.equal(app.sent[1][0].at, old.at);
  assert.deepEqual(app.disk().map((r) => r.message), ['new fixture'], 'only acknowledged deliveries leave the queue');
});
test('errors recorded during an upload are never removed with the uploaded batch', async () => {
  const app = fixture();
  app.start();
  await turn();
  let finish;
  app.reply(() => new Promise((resolve) => { finish = resolve; }));
  app.error('first');
  await app.send();
  app.error('while sending');
  finish({ ok: true, status: 200, data: { retry: [] } });
  await turn();
  assert.deepEqual(app.disk().map((r) => r.message), ['while sending']);
  assert.equal(app.sent.length, 1);
});

test('a recurring incident becomes reportable again without restarting the app', async () => {
  const app = fixture();
  app.start();
  await turn();
  app.error('recurring');
  await app.send();
  app.error('recurring');
  await app.send();
  assert.equal(app.sent.length, 1, 'throttle loops');
  app.advance(5 * 60_000);
  app.error('recurring');
  await app.send();
  assert.equal(app.sent.length, 2, 'do not suppress the same incident for the entire app session');
  assert.notEqual(app.sent[0][0].eventId, app.sent[1][0].eventId);
  assert.ok(app.sent[1][0].at > app.sent[0][0].at);
});
