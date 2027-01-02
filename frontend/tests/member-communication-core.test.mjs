import { test } from 'node:test';
import assert from 'node:assert/strict';

const {
  communicationEmail,
  communicationMessage,
  communicationToken,
  lagosDate,
} = await import('../apps/main/lib/member-communication-core.ts');
const { validBirthDate: validMobileBirthDate } = await import('../apps/mobile/src/features/settings/communication-core.ts');

test('Lagos delivery dates and deterministic message rotation', () => {
  assert.equal(lagosDate(new Date('2027-03-01T23:30:00Z')), '2027-03-02');
  const messages = ['First reviewed message', 'Second reviewed message'];
  assert.equal(communicationMessage(messages, '2027-03-01'), communicationMessage(messages, '2027-03-01'));
  assert.notEqual(communicationMessage(messages, '2027-03-01'), communicationMessage(messages, '2027-03-02'));
  assert.equal(communicationMessage([], 'not-a-date'), 'A gentle message from EPE LAWA.');
});

test('unsubscribe tokens are deterministic, delivery-scoped and hashed for storage', () => {
  const secret = 'x'.repeat(32);
  const first = communicationToken(secret, 42, 'checkin');
  assert.deepEqual(communicationToken(secret, 42, 'checkin'), first);
  assert.match(first.token, /^[a-f0-9]{64}$/);
  assert.match(first.hash, /^[a-f0-9]{64}$/);
  assert.notEqual(first.hash, first.token);
  assert.notEqual(communicationToken(secret, 43, 'checkin').token, first.token);
  assert.notEqual(communicationToken(secret, 42, 'birthday').token, first.token);
  assert.throws(() => communicationToken('short', 42, 'checkin'), /invalid_communication_token_config/);
});

test('communication email escapes member and message content', () => {
  const email = communicationEmail({
    kind: 'birthday',
    message: 'Hello <world> & welcome',
    displayName: '<Member>',
    unsubscribeUrl: 'https://epelawa.com/communication/unsubscribe?token=abc&kind=birthday',
  });
  assert.equal(email.subject, 'Happy birthday from EPE LAWA');
  assert.match(email.text, /Hello <Member>,/);
  assert.match(email.html, /&lt;Member&gt;/);
  assert.match(email.html, /Hello &lt;world&gt; &amp; welcome/);
  assert.doesNotMatch(email.html, /<Member>/);
  assert.match(email.html, /Unsubscribe from these emails/);
});

test('mobile birth-date validation allows clearing and leap day but rejects impossible dates', () => {
  assert.equal(validMobileBirthDate('', ''), true);
  assert.equal(validMobileBirthDate('2', '29'), true);
  assert.equal(validMobileBirthDate('2', '30'), false);
  assert.equal(validMobileBirthDate('4', '31'), false);
  assert.equal(validMobileBirthDate('2', ''), false);
  assert.equal(validMobileBirthDate('', '2'), false);
  assert.equal(validMobileBirthDate('13', '1'), false);
});
