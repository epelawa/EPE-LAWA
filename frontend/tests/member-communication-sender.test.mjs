import { test } from 'node:test';
import assert from 'node:assert/strict';

const { flushMemberCommunication } = await import('../apps/main/lib/member-communication.ts');
const { MailDeliveryError } = await import('../apps/main/lib/auth-mail-hook.ts');

const row = {
  delivery_id: 42,
  member_id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  recipient_email: 'member@example.invalid',
  recipient_name: 'Member',
  communication_kind: 'checkin',
  for_date: '2027-03-01',
};

async function configured(run) {
  const keys = ['RESEND_API_KEY', 'FORM_RATE_SECRET', 'COMMUNICATION_UNSUBSCRIBE_SECRET', 'CRON_SECRET'];
  const previous = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  process.env.RESEND_API_KEY = 'test-key';
  process.env.FORM_RATE_SECRET = 'x'.repeat(32);
  delete process.env.COMMUNICATION_UNSUBSCRIBE_SECRET;
  delete process.env.CRON_SECRET;
  try { await run(); } finally {
    for (const key of keys) {
      if (previous[key] === undefined) delete process.env[key]; else process.env[key] = previous[key];
    }
  }
}

function fixture({ disabled = false, eligible = true } = {}) {
  const calls = [];
  const db = {
    rpc: async (name, args = {}) => {
      calls.push({ name, args });
      if (name === 'member_communication_settings_get') return { data: {
        birthday_enabled: false,
        checkin_enabled: !disabled,
        daily_limit: 50,
        timezone: 'Africa/Lagos',
        birthday_messages: ['Birthday'],
        checkin_messages: ['First', 'Second'],
      }, error: null };
      if (name === 'member_communication_claim') return { data: disabled ? [] : [row], error: null };
      if (name === 'member_communication_eligible') return { data: eligible, error: null };
      if (name === 'member_communication_token_ensure' || name === 'member_communication_finish') return { data: null, error: null };
      throw new Error(`unexpected rpc ${name}`);
    },
  };
  return { db, calls };
}

test('disabled communication does not claim or send', async () => configured(async () => {
  const { db, calls } = fixture({ disabled: true });
  const summary = await flushMemberCommunication(db, { date: '2027-03-01' });
  assert.equal(summary.disabled, true);
  assert.equal(summary.claimed, 0);
  assert.equal(calls.some((call) => call.name === 'member_communication_claim'), false);
}));

test('a claimed recipient gets one stable idempotency key and a sent receipt', async () => configured(async () => {
  const { db, calls } = fixture();
  const sent = [];
  const summary = await flushMemberCommunication(db, { date: '2027-03-01', deliver: async (message) => { sent.push(message); return { id: 'provider-test' }; } });
  assert.equal(summary.sent, 1);
  assert.equal(sent.length, 1);
  assert.match(sent[0].idempotencyKey, /^checkin\/[a-f0-9]{64}$/);
  const token = calls.find((call) => call.name === 'member_communication_token_ensure');
  assert.match(token.args.p_token_hash, /^[a-f0-9]{64}$/);
  const finish = calls.find((call) => call.name === 'member_communication_finish');
  assert.equal(finish.args.p_result, 'sent');
  assert.equal(finish.args.p_provider_id, 'provider-test');
  assert.equal(JSON.stringify(summary).includes(row.recipient_email), false);
}));

test('provider failure is retried without exposing the recipient in the summary', async () => configured(async () => {
  const { db, calls } = fixture();
  const summary = await flushMemberCommunication(db, { date: '2027-03-01', deliver: async () => { throw new MailDeliveryError('network', 0, 'timeout', 'timeout'); } });
  assert.equal(summary.retry, 1);
  const finish = calls.find((call) => call.name === 'member_communication_finish');
  assert.equal(finish.args.p_result, 'retry');
  assert.match(finish.args.p_error, /mail_failed/);
  assert.equal(JSON.stringify(summary).includes(row.recipient_email), false);
}));

test('changed consent cancels the claim before delivery', async () => configured(async () => {
  const { db, calls } = fixture({ eligible: false });
  let delivered = false;
  const summary = await flushMemberCommunication(db, { date: '2027-03-01', deliver: async () => { delivered = true; return { id: null }; } });
  assert.equal(summary.cancelled, 1);
  assert.equal(delivered, false);
  const finish = calls.find((call) => call.name === 'member_communication_finish');
  assert.equal(finish.args.p_result, 'cancelled');
}));
