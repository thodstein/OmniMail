import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyScheduledFailure,
  isScheduledActive,
  isScheduledDue,
  mergeScheduledItems,
  normalizeScheduledItems,
  SCHEDULED_MAX_ATTEMPTS,
  SCHEDULED_RETRY_BACKOFF_MS,
} from './scheduledSend.ts';
import type { ScheduledEmailItem } from '../types/mail';

const baseItem = (overrides: Partial<ScheduledEmailItem> = {}): ScheduledEmailItem => ({
  id: 'sched_1',
  accountId: 'imap_me_example_test',
  to: ['you@example.test'],
  subject: 'Scheduled',
  bodyHtml: '<p>Body</p>',
  sendAt: '2027-01-02T03:00:00.000Z',
  status: 'scheduled',
  ...overrides,
});

test('normalizeScheduledItems keeps valid items, drops malformed and converts interrupted sends', () => {
  const items = normalizeScheduledItems([
    baseItem(),
    baseItem({ id: 'sched_legacy', serverManaged: true }),
    baseItem({ id: 'sched_1' }), // duplicate id
    { id: 'sched_bad', accountId: 'x', to: ['a@b'], subject: 's', bodyHtml: '', sendAt: 'not-a-date' },
    { id: 'sched_missing_to', accountId: 'x', subject: 's', bodyHtml: '', sendAt: '2027-01-02T03:00:00Z' },
    {
      ...baseItem({ id: 'sched_interrupted', status: 'sending', attempts: 2 }),
    },
    {
      ...baseItem({
        id: 'sched_failed',
        status: 'failed',
        attempts: 5,
        lastError: 'SMTP 550',
        nextAttemptAt: '2027-01-02T04:00:00.000Z',
      }),
    },
    'not-an-object',
    null,
  ]);
  assert.equal(items.length, 4);
  const byId = new Map(items.map((item) => [item.id, item]));
  assert.equal(byId.get('sched_1')?.status, 'scheduled');
  assert.equal(byId.get('sched_legacy')?.serverManaged, true);
  const interrupted = byId.get('sched_interrupted');
  assert.equal(interrupted?.status, 'failed');
  assert.equal(interrupted?.attempts, 2);
  assert.match(interrupted?.lastError ?? '', /Interrupted while sending/);
  assert.equal(interrupted?.nextAttemptAt, undefined);
  const failed = byId.get('sched_failed');
  assert.equal(failed?.status, 'failed');
  assert.equal(failed?.lastError, 'SMTP 550');
  assert.equal(failed?.nextAttemptAt, '2027-01-02T04:00:00.000Z');
  // nextAttemptAt validation
  const invalidRetry = normalizeScheduledItems([
    baseItem({ id: 'sched_bad_retry', nextAttemptAt: 'garbage' }),
  ]);
  assert.equal(invalidRetry[0].nextAttemptAt, undefined);
});

test('mergeScheduledItems appends legacy items not already present in the vault list', () => {
  const primary = [baseItem({ id: 'a' }), baseItem({ id: 'b' })];
  const legacy = [baseItem({ id: 'b' }), baseItem({ id: 'c' })];
  const merged = mergeScheduledItems(primary, legacy);
  assert.deepEqual(
    merged.map((item) => item.id),
    ['a', 'b', 'c']
  );
});

test('isScheduledDue honours sendAt, retry backoff, status and server management', () => {
  const due = baseItem({ sendAt: '2027-01-02T03:00:00.000Z' });
  const at = Date.parse('2027-01-02T03:00:00.000Z');
  assert.equal(isScheduledDue(due, at - 1), false);
  assert.equal(isScheduledDue(due, at), true);
  assert.equal(isScheduledDue({ ...due, status: 'sending' }, at + 1000), false);
  assert.equal(isScheduledDue({ ...due, status: 'failed' }, at + 1000), false);
  assert.equal(isScheduledDue({ ...due, status: 'sent' }, at + 1000), false);
  assert.equal(isScheduledDue({ ...due, status: 'cancelled' }, at + 1000), false);
  assert.equal(isScheduledDue({ ...due, serverManaged: true }, at + 1000), false);
  const backingOff = { ...due, nextAttemptAt: '2027-01-02T03:01:00.000Z' };
  assert.equal(isScheduledDue(backingOff, at + 59_999), false);
  assert.equal(isScheduledDue(backingOff, at + 60_000), true);
});

test('applyScheduledFailure retries with exponential backoff then marks failed', () => {
  const now = Date.parse('2027-01-02T03:00:00.000Z');
  let item = baseItem();
  for (let attempt = 1; attempt < SCHEDULED_MAX_ATTEMPTS; attempt += 1) {
    item = { ...item, status: 'sending', attempts: attempt };
    const next = applyScheduledFailure(item, `network error ${attempt}`, now);
    assert.equal(next.status, 'scheduled');
    assert.equal(next.lastError, `network error ${attempt}`);
    const expectedDelay =
      SCHEDULED_RETRY_BACKOFF_MS[Math.min(attempt - 1, SCHEDULED_RETRY_BACKOFF_MS.length - 1)];
    assert.equal(next.nextAttemptAt, new Date(now + expectedDelay).toISOString());
    item = next;
  }
  const final = applyScheduledFailure({ ...item, status: 'sending', attempts: SCHEDULED_MAX_ATTEMPTS }, 'still down', now);
  assert.equal(final.status, 'failed');
  assert.equal(final.lastError, 'still down');
  assert.equal(final.nextAttemptAt, undefined);
});

test('applyScheduledFailure fails immediately for non-retryable errors', () => {
  const now = Date.parse('2027-01-02T03:00:00.000Z');
  const next = applyScheduledFailure(
    { ...baseItem(), status: 'sending', attempts: 1 },
    'Gmail session expired',
    now,
    false
  );
  assert.equal(next.status, 'failed');
  assert.equal(next.lastError, 'Gmail session expired');
  assert.equal(next.nextAttemptAt, undefined);
});

test('isScheduledActive covers queued, in-flight and failed items', () => {
  assert.equal(isScheduledActive(baseItem()), true);
  assert.equal(isScheduledActive(baseItem({ status: 'sending' })), true);
  assert.equal(isScheduledActive(baseItem({ status: 'failed' })), true);
  assert.equal(isScheduledActive(baseItem({ status: 'sent' })), false);
  assert.equal(isScheduledActive(baseItem({ status: 'cancelled' })), false);
});
