import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import {
  OutboxQueue,
  type OutboxItem,
  type OutboxPayload,
  type OutboxQueueOptions,
} from './outboxQueue.ts';

const ORIGINAL_OUTBOX_KEY = process.env.OMNIMAIL_OUTBOX_KEY;
delete process.env.OMNIMAIL_OUTBOX_KEY;

after(() => {
  if (ORIGINAL_OUTBOX_KEY === undefined) {
    delete process.env.OMNIMAIL_OUTBOX_KEY;
  } else {
    process.env.OMNIMAIL_OUTBOX_KEY = ORIGINAL_OUTBOX_KEY;
  }
});

const PASSWORD_SECRET = 'Smtp-Passw0rd-!-do-not-leak';
const BODY_SECRET = 'Confidential body: project-aurora-launch-codes-948271';
const ATTACHMENT_SECRET = 'YXR0YWNobWVudC1zZWNyZXQtOTQ4Mjcx';
const INTERRUPTED_ERROR = 'Interrupted during send; verify the Sent folder before retrying.';

interface DiskPayload {
  iv: string;
  tag: string;
  data: string;
}

interface DiskItem extends OutboxItem {
  payload?: DiskPayload;
}

interface DiskFile {
  version: number;
  items: DiskItem[];
}

function createPayload(): OutboxPayload {
  return {
    connection: {
      host: 'smtp.example.test',
      port: 465,
      secure: true,
      username: 'alice@example.test',
      password: PASSWORD_SECRET,
      proxy: 'socks5://127.0.0.1:1080',
    },
    message: {
      from: 'alice@example.test',
      to: ['bob@example.test'],
      cc: ['carol@example.test'],
      subject: 'Quarterly launch plan',
      text: BODY_SECRET,
      html: `<p>${BODY_SECRET}</p>`,
      attachments: [
        {
          filename: 'secret.txt',
          contentType: 'text/plain',
          contentBase64: ATTACHMENT_SECRET,
          cid: 'attachment-1',
        },
      ],
    },
    saveToSent: {
      host: 'imap.example.test',
      port: 993,
      tls: true,
      username: 'alice@example.test',
      password: PASSWORD_SECRET,
      folder: 'Sent',
    },
  };
}

async function withTempFile(run: (filePath: string) => Promise<void>): Promise<void> {
  const directory = await mkdtemp(path.join(tmpdir(), 'omnimail-outbox-'));
  try {
    await run(path.join(directory, 'outbox.json'));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

async function readDiskFile(filePath: string): Promise<DiskFile> {
  const raw = await readFile(filePath, 'utf8');
  return JSON.parse(raw) as DiskFile;
}

function assertNoPlaintextSecrets(raw: string): void {
  assert.equal(raw.includes(PASSWORD_SECRET), false);
  assert.equal(raw.includes(BODY_SECRET), false);
  assert.equal(raw.includes(ATTACHMENT_SECRET), false);
}

async function waitFor(predicate: () => boolean, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error('Timed out waiting for condition');
    await delay(5);
  }
}

test('enqueue with holdMs delays delivery and keeps secrets encrypted at rest', async () => {
  await withTempFile(async (filePath) => {
    let now = 1_700_000_000_000;
    const sent: Array<{ payload: OutboxPayload; item: OutboxItem }> = [];
    const queue = new OutboxQueue({
      filePath,
      now: () => now,
      send: async (payload, item) => {
        sent.push({ payload, item });
        return { messageId: '<scheduled-1@example.test>' };
      },
    });
    await queue.init();

    const item = await queue.enqueue({ payload: createPayload(), holdMs: 10_000 });
    assert.equal(item.status, 'pending');
    assert.equal(item.sendAt, now + 10_000);
    assert.equal(item.undoable, true);
    assert.equal(item.attempts, 0);
    assert.deepEqual(item.to, ['bob@example.test']);
    assert.equal(JSON.stringify(item).includes(PASSWORD_SECRET), false);
    assert.equal(JSON.stringify(item).includes(BODY_SECRET), false);

    const rawBefore = await readFile(filePath, 'utf8');
    assertNoPlaintextSecrets(rawBefore);
    const diskBefore = await readDiskFile(filePath);
    assert.equal(diskBefore.items.length, 1);
    assert.equal(diskBefore.items[0].id, item.id);
    assert.equal(diskBefore.items[0].status, 'pending');
    assert.equal(diskBefore.items[0].subject, 'Quarterly launch plan');
    assert.ok(diskBefore.items[0].payload);
    assert.ok(Buffer.from(diskBefore.items[0].payload.iv, 'base64').length === 12);
    assert.ok(Buffer.from(diskBefore.items[0].payload.tag, 'base64').length === 16);
    assert.ok(Buffer.from(diskBefore.items[0].payload.data, 'base64').length > 0);

    const early = await queue.tick();
    assert.deepEqual(early, { processed: 0, sent: 0, failed: 0 });
    assert.equal(sent.length, 0);

    now += 9_999;
    const almostDue = await queue.tick();
    assert.deepEqual(almostDue, { processed: 0, sent: 0, failed: 0 });
    assert.equal(sent.length, 0);

    now += 1;
    const due = await queue.tick();
    assert.deepEqual(due, { processed: 1, sent: 1, failed: 0 });
    assert.equal(sent.length, 1);
    assert.equal(sent[0].item.id, item.id);
    assert.equal(sent[0].item.status, 'sending');
    assert.equal(sent[0].item.attempts, 1);
    assert.equal(sent[0].payload.connection.password, PASSWORD_SECRET);
    assert.equal(sent[0].payload.message.text, BODY_SECRET);
    assert.equal(sent[0].payload.message.attachments?.[0].contentBase64, ATTACHMENT_SECRET);
    assert.equal(sent[0].payload.saveToSent?.password, PASSWORD_SECRET);

    const items = await queue.list();
    assert.equal(items.length, 1);
    assert.equal(items[0].id, item.id);
    assert.equal(items[0].status, 'sent');
    assert.equal(items[0].messageId, '<scheduled-1@example.test>');
    assert.equal(items[0].attempts, 1);
    assert.equal('lastError' in items[0], false);
    assert.equal('payload' in items[0], false);

    const rawAfter = await readFile(filePath, 'utf8');
    assertNoPlaintextSecrets(rawAfter);
    const diskAfter = await readDiskFile(filePath);
    assert.equal(diskAfter.items[0].status, 'sent');
    assert.equal('payload' in diskAfter.items[0], false);

    const repeat = await queue.tick();
    assert.deepEqual(repeat, { processed: 0, sent: 0, failed: 0 });
    assert.equal(sent.length, 1);
  });
});

test('cancel wipes a pending item payload and prevents delivery', async () => {
  await withTempFile(async (filePath) => {
    let now = 1_700_000_000_000;
    let sendCalls = 0;
    const queue = new OutboxQueue({
      filePath,
      now: () => now,
      send: async () => {
        sendCalls += 1;
        return { messageId: '<never-used@example.test>' };
      },
    });
    await queue.init();

    const pending = await queue.enqueue({ payload: createPayload(), holdMs: 5_000 });
    assert.equal(await queue.cancel(pending.id), true);
    assert.equal(await queue.cancel(pending.id), false);
    assert.equal(await queue.cancel('missing-item'), false);

    const items = await queue.list();
    assert.equal(items.length, 1);
    assert.equal(items[0].status, 'cancelled');

    const rawCancelled = await readFile(filePath, 'utf8');
    assertNoPlaintextSecrets(rawCancelled);
    const diskCancelled = await readDiskFile(filePath);
    assert.equal(diskCancelled.items[0].status, 'cancelled');
    assert.equal('payload' in diskCancelled.items[0], false);

    now += 5_000;
    const cancelledTick = await queue.tick();
    assert.deepEqual(cancelledTick, { processed: 0, sent: 0, failed: 0 });
    assert.equal(sendCalls, 0);

    const toSend = await queue.enqueue({ payload: createPayload(), sendAt: now });
    const sentTick = await queue.tick();
    assert.deepEqual(sentTick, { processed: 1, sent: 1, failed: 0 });
    assert.equal(sendCalls, 1);
    assert.equal(await queue.cancel(toSend.id), false);
    assert.equal(sendCalls, 1);
  });
});

test('send failure stores truncated lastError, keeps encrypted payload, and retry succeeds', async () => {
  await withTempFile(async (filePath) => {
    let now = 1_700_000_000_000;
    let mode: 'throw-sync' | 'reject' | 'ok' = 'throw-sync';
    const sentPayloads: OutboxPayload[] = [];
    const send: OutboxQueueOptions['send'] = (payload, item) => {
      if (mode === 'throw-sync') {
        throw new Error(`SMTP rejected delivery for ${item.to.join(',')}: 550 mailbox unavailable ${'x'.repeat(400)}`);
      }
      if (mode === 'reject') {
        return Promise.reject(new Error('second failure'));
      }
      sentPayloads.push(payload);
      return Promise.resolve({ messageId: `<retry-ok-${item.attempts}@example.test>` });
    };
    const queue = new OutboxQueue({ filePath, now: () => now, send });
    await queue.init();

    const item = await queue.enqueue({ payload: createPayload(), sendAt: now });
    const firstTick = await queue.tick();
    assert.deepEqual(firstTick, { processed: 1, sent: 0, failed: 1 });

    const afterFail = await queue.list();
    assert.equal(afterFail[0].status, 'failed');
    assert.equal(afterFail[0].attempts, 1);
    assert.ok(afterFail[0].lastError);
    assert.equal(afterFail[0].lastError.length, 300);
    assert.equal(afterFail[0].lastError.startsWith('SMTP rejected delivery'), true);
    assert.equal(afterFail[0].lastError.includes('x'.repeat(301)), false);

    const rawFailed = await readFile(filePath, 'utf8');
    assertNoPlaintextSecrets(rawFailed);
    const diskFailed = await readDiskFile(filePath);
    assert.equal(diskFailed.items[0].status, 'failed');
    assert.ok(diskFailed.items[0].payload);

    assert.equal(await queue.cancel(item.id), true);
    assert.equal(await queue.cancel(item.id), false);
    const rawCancelled = await readFile(filePath, 'utf8');
    const diskCancelled = await readDiskFile(filePath);
    assert.equal(diskCancelled.items[0].status, 'cancelled');
    assert.equal('payload' in diskCancelled.items[0], false);
    assertNoPlaintextSecrets(rawCancelled);

    const second = await queue.enqueue({ payload: createPayload(), sendAt: now });
    const secondFailTick = await queue.tick();
    assert.deepEqual(secondFailTick, { processed: 1, sent: 0, failed: 1 });

    mode = 'reject';
    now += 25;
    assert.equal(await queue.retry(second.id), true);
    const retriedSecond = (await queue.list()).find((entry) => entry.id === second.id);
    assert.equal(retriedSecond?.status, 'pending');
    assert.equal(retriedSecond?.sendAt, now);
    assert.equal(retriedSecond?.undoable, false);
    assert.ok(retriedSecond);
    assert.equal('lastError' in retriedSecond, false);
    const rejectedTick = await queue.tick();
    assert.deepEqual(rejectedTick, { processed: 1, sent: 0, failed: 1 });
    const afterReject = (await queue.list()).find((entry) => entry.id === second.id);
    assert.equal(afterReject?.status, 'failed');
    assert.equal(afterReject?.attempts, 2);
    assert.equal(afterReject?.lastError, 'second failure');

    const diskAfterReject = await readDiskFile(filePath);
    const diskSecond = diskAfterReject.items.find((entry) => entry.id === second.id);
    assert.ok(diskSecond?.payload);

    mode = 'ok';
    now += 25;
    assert.equal(await queue.retry(second.id), true);
    const afterRetry = (await queue.list()).find((entry) => entry.id === second.id);
    assert.equal(afterRetry?.status, 'pending');
    assert.equal(afterRetry?.sendAt, now);
    assert.equal(afterRetry?.undoable, false);
    assert.ok(afterRetry);
    assert.equal('lastError' in afterRetry, false);
    assert.equal(afterRetry.attempts, 2);

    const successTick = await queue.tick();
    assert.deepEqual(successTick, { processed: 1, sent: 1, failed: 0 });
    assert.equal(sentPayloads.length, 1);
    assert.equal(sentPayloads[0].connection.password, PASSWORD_SECRET);
    assert.equal(sentPayloads[0].message.text, BODY_SECRET);

    const afterSuccess = (await queue.list()).find((entry) => entry.id === second.id);
    assert.equal(afterSuccess?.status, 'sent');
    assert.equal(afterSuccess?.attempts, 3);
    assert.equal(afterSuccess?.messageId, '<retry-ok-3@example.test>');
    assert.equal(await queue.retry(second.id), false);
    assert.equal(await queue.cancel(second.id), false);

    const rawAfter = await readFile(filePath, 'utf8');
    assertNoPlaintextSecrets(rawAfter);
    const diskAfter = await readDiskFile(filePath);
    const diskSecondAfter = diskAfter.items.find((entry) => entry.id === second.id);
    assert.equal(diskSecondAfter?.status, 'sent');
    assert.ok(diskSecondAfter);
    assert.equal('payload' in diskSecondAfter, false);
  });
});

test('tick keeps delivering remaining due items after one send fails', async () => {
  await withTempFile(async (filePath) => {
    const now = 1_700_000_000_000;
    const order: string[] = [];
    const queue = new OutboxQueue({
      filePath,
      now: () => now,
      send: async (_payload, item) => {
        order.push(item.id);
        if (item.to.includes('fail@example.test')) {
          throw new Error('550 temporary failure');
        }
        return { messageId: `<ok-${item.id}@example.test>` };
      },
    });
    await queue.init();

    const failingPayload = createPayload();
    failingPayload.message.to = ['fail@example.test'];
    const first = await queue.enqueue({ payload: failingPayload, sendAt: now - 2 });
    const second = await queue.enqueue({ payload: createPayload(), sendAt: now - 1 });
    const thirdPayload = createPayload();
    thirdPayload.message.to = ['fail@example.test'];
    const third = await queue.enqueue({ payload: thirdPayload, sendAt: now });

    const result = await queue.tick();
    assert.deepEqual(result, { processed: 3, sent: 1, failed: 2 });
    assert.deepEqual(order, [first.id, second.id, third.id]);

    const items = await queue.list();
    const byId = new Map(items.map((item) => [item.id, item]));
    assert.equal(byId.get(first.id)?.status, 'failed');
    assert.equal(byId.get(first.id)?.lastError, '550 temporary failure');
    assert.equal(byId.get(second.id)?.status, 'sent');
    assert.equal(byId.get(second.id)?.messageId, `<ok-${second.id}@example.test>`);
    assert.equal(byId.get(third.id)?.status, 'failed');

    const disk = await readDiskFile(filePath);
    const diskById = new Map(disk.items.map((item) => [item.id, item]));
    const diskFirst = diskById.get(first.id);
    assert.ok(diskFirst?.payload);
    const diskSecond = diskById.get(second.id);
    assert.ok(diskSecond);
    assert.equal('payload' in diskSecond, false);
    assert.equal(diskById.get(third.id)?.status, 'failed');
  });
});

test('send rejection without a reason still marks the item failed', async () => {
  await withTempFile(async (filePath) => {
    const queue = new OutboxQueue({
      filePath,
      now: () => 1_700_000_000_000,
      send: () => Promise.reject(undefined),
    });
    await queue.init();
    const item = await queue.enqueue({ payload: createPayload() });
    const tickResult = await queue.tick();
    assert.deepEqual(tickResult, { processed: 1, sent: 0, failed: 1 });
    const items = await queue.list();
    assert.equal(items.length, 1);
    assert.equal(items[0].id, item.id);
    assert.equal(items[0].status, 'failed');
    assert.equal(items[0].lastError, 'Unknown error');
    const disk = await readDiskFile(filePath);
    assert.ok(disk.items[0].payload);
  });
});

test('init marks interrupted sending items as failed and retains encrypted payload', async () => {
  await withTempFile(async (filePath) => {
    const now = 1_700_000_000_000;
    const first = new OutboxQueue({
      filePath,
      now: () => now,
      send: async () => ({ messageId: '<first@example.test>' }),
    });
    await first.init();
    const item = await first.enqueue({ payload: createPayload() });

    const disk = await readDiskFile(filePath);
    disk.items[0].status = 'sending';
    await writeFile(filePath, JSON.stringify(disk, null, 2), 'utf8');

    const recoveredPayloads: OutboxPayload[] = [];
    const recovered = new OutboxQueue({
      filePath,
      now: () => now,
      send: async (payload, publicItem) => {
        recoveredPayloads.push(payload);
        return { messageId: `<recovered-${publicItem.id}@example.test>` };
      },
    });
    await recovered.init();

    const items = await recovered.list();
    assert.equal(items.length, 1);
    assert.equal(items[0].id, item.id);
    assert.equal(items[0].status, 'failed');
    assert.equal(items[0].lastError, INTERRUPTED_ERROR);
    assert.equal(items[0].attempts, 0);

    const rawRecovered = await readFile(filePath, 'utf8');
    assertNoPlaintextSecrets(rawRecovered);
    const diskRecovered = await readDiskFile(filePath);
    assert.equal(diskRecovered.items[0].status, 'failed');
    assert.equal(diskRecovered.items[0].lastError, INTERRUPTED_ERROR);
    assert.ok(diskRecovered.items[0].payload);

    assert.equal(await recovered.retry(item.id), true);
    const tickResult = await recovered.tick();
    assert.deepEqual(tickResult, { processed: 1, sent: 1, failed: 0 });
    assert.equal(recoveredPayloads.length, 1);
    assert.equal(recoveredPayloads[0].connection.password, PASSWORD_SECRET);
    assert.equal(recoveredPayloads[0].message.html?.includes(BODY_SECRET), true);
    assert.equal(recoveredPayloads[0].saveToSent?.folder, 'Sent');

    const finalItems = await recovered.list();
    assert.equal(finalItems[0].status, 'sent');
    assert.equal(finalItems[0].messageId, `<recovered-${item.id}@example.test>`);
  });
});

test('key sidecar is created with mode 0600 and outbox file has no plaintext secrets', async () => {
  await withTempFile(async (filePath) => {
    const queue = new OutboxQueue({
      filePath,
      now: () => 1_700_000_000_000,
      send: async () => ({ messageId: '<key-test@example.test>' }),
    });
    await queue.init();
    const keyPath = `${filePath}.key`;
    assert.equal(existsSync(keyPath), true);
    const keyText = (await readFile(keyPath, 'utf8')).trim();
    const keyBytes = Buffer.from(keyText, 'base64');
    assert.equal(keyBytes.length, 32);
    assert.equal(keyBytes.toString('base64'), keyText);
    if (process.platform !== 'win32') {
      const keyStat = await stat(keyPath);
      assert.equal(keyStat.mode & 0o777, 0o600);
    }

    const item = await queue.enqueue({ payload: createPayload(), holdMs: 60_000 });
    const raw = await readFile(filePath, 'utf8');
    assertNoPlaintextSecrets(raw);
    assert.equal(raw.includes(item.id), true);
    assert.equal(raw.includes('Quarterly launch plan'), true);
    assert.equal(raw.includes('bob@example.test'), true);
    const disk = await readDiskFile(filePath);
    assert.ok(disk.items[0].payload);
    assert.equal(Buffer.from(disk.items[0].payload?.iv ?? '', 'base64').length, 12);
    assert.equal(Buffer.from(disk.items[0].payload?.tag ?? '', 'base64').length, 16);
  });
});

test('enqueue validates required payload fields, prunes terminal items and rejects overflow of pending items', async () => {
  await withTempFile(async (filePath) => {
    let now = 1_700_000_000_000;
    const queue = new OutboxQueue({
      filePath,
      now: () => now,
      maxItems: 2,
      send: async () => ({ messageId: '<cap@example.test>' }),
    });
    await queue.init();

    const base = createPayload();
    await assert.rejects(
      () => queue.enqueue({ payload: { ...base, connection: { ...base.connection, host: '   ' } } }),
      /connection\.host/,
    );
    await assert.rejects(
      () => queue.enqueue({ payload: { ...base, connection: { ...base.connection, username: '' } } }),
      /connection\.username/,
    );
    await assert.rejects(
      () => queue.enqueue({ payload: { ...base, connection: { ...base.connection, password: '' } } }),
      /connection\.password/,
    );
    await assert.rejects(
      () => queue.enqueue({ payload: { ...base, message: { ...base.message, to: [] } } }),
      /message\.to/,
    );
    assert.deepEqual(await queue.list(), []);

    const pendingKeep = await queue.enqueue({ payload: createPayload(), sendAt: now + 1_000_000 });
    now += 1;
    const cancelledOld = await queue.enqueue({ payload: createPayload(), sendAt: now });
    assert.equal(await queue.cancel(cancelledOld.id), true);
    now += 1;
    const sentNew = await queue.enqueue({ payload: createPayload(), sendAt: now });
    const sentTick = await queue.tick();
    assert.deepEqual(sentTick, { processed: 1, sent: 1, failed: 0 });

    now += 1;
    const trigger = await queue.enqueue({ payload: createPayload(), holdMs: 5_000 });
    const items = await queue.list();
    assert.equal(items.length, 2);
    assert.equal(items.some((entry) => entry.id === pendingKeep.id), true);
    assert.equal(items.some((entry) => entry.id === trigger.id), true);
    assert.equal(items.some((entry) => entry.id === cancelledOld.id), false);
    assert.equal(items.some((entry) => entry.id === sentNew.id), false);
    assert.deepEqual(items.map((entry) => entry.id), [trigger.id, pendingKeep.id]);

    now += 1;
    await assert.rejects(
      () => queue.enqueue({ payload: createPayload(), holdMs: 5_000 }),
      /Outbox queue is full \(2 pending or active items\)/,
    );
    const allPending = await queue.list();
    assert.equal(allPending.length, 2);
    assert.deepEqual(allPending.map((entry) => entry.id), [trigger.id, pendingKeep.id]);
    assert.equal(allPending.every((entry) => entry.status === 'pending'), true);

    const disk = await readDiskFile(filePath);
    assert.equal(disk.items.length, 2);
    assert.equal(disk.items.every((entry) => entry.payload !== undefined), true);
  });
});

test('init rejects corrupt JSON without wiping it and tolerates an empty file', async () => {
  await withTempFile(async (filePath) => {
    const corruptContent = '{not valid json';
    await writeFile(filePath, corruptContent, 'utf8');
    const corruptQueue = new OutboxQueue({
      filePath,
      send: async () => ({ messageId: 'x' }),
    });
    await assert.rejects(() => corruptQueue.init(), /Outbox file .* is corrupt: invalid JSON/);
    assert.equal(await readFile(filePath, 'utf8'), corruptContent);

    const emptyPath = path.join(path.dirname(filePath), 'empty-outbox.json');
    await writeFile(emptyPath, '  \n', 'utf8');
    const emptyQueue = new OutboxQueue({
      filePath: emptyPath,
      send: async () => ({ messageId: 'x' }),
    });
    await emptyQueue.init();
    assert.deepEqual(await emptyQueue.list(), []);
  });
});

test('derives the encryption key from OMNIMAIL_OUTBOX_KEY without creating a sidecar', async () => {
  await withTempFile(async (filePath) => {
    process.env.OMNIMAIL_OUTBOX_KEY = 'unit-test-outbox-passphrase';
    try {
      const first = new OutboxQueue({
        filePath,
        now: () => 1_700_000_000_000,
        send: async () => ({ messageId: '<env-1@example.test>' }),
      });
      await first.init();
      assert.equal(existsSync(`${filePath}.key`), false);
      await first.enqueue({ payload: createPayload(), sendAt: 1_700_000_000_000 });
      assertNoPlaintextSecrets(await readFile(filePath, 'utf8'));

      const second = new OutboxQueue({
        filePath,
        now: () => 1_700_000_000_000,
        send: async () => ({ messageId: '<env-2@example.test>' }),
      });
      await second.init();
      const tickResult = await second.tick();
      assert.deepEqual(tickResult, { processed: 1, sent: 1, failed: 0 });
      const items = await second.list();
      assert.equal(items[0].status, 'sent');
      assert.equal(items[0].messageId, '<env-2@example.test>');
      assert.equal(existsSync(`${filePath}.key`), false);
    } finally {
      delete process.env.OMNIMAIL_OUTBOX_KEY;
    }
  });
});

test('start polls with a non-overlapping timer and stop halts polling', async () => {
  await withTempFile(async (filePath) => {
    const sentIds: string[] = [];
    let inFlight = 0;
    let maxInFlight = 0;
    const queue = new OutboxQueue({
      filePath,
      tickMs: 10,
      send: async (_payload, item) => {
        inFlight += 1;
        maxInFlight = Math.max(maxInFlight, inFlight);
        await delay(20);
        sentIds.push(item.id);
        inFlight -= 1;
        return { messageId: `<timer-${item.id}@example.test>` };
      },
    });
    await queue.init();
    const item = await queue.enqueue({ payload: createPayload() });

    queue.start();
    queue.start();
    await waitFor(() => sentIds.length === 1, 3_000);
    queue.stop();
    queue.stop();
    await delay(40);

    assert.deepEqual(sentIds, [item.id]);
    assert.equal(maxInFlight, 1);
    const tickResult = await queue.tick();
    assert.deepEqual(tickResult, { processed: 0, sent: 0, failed: 0 });
    const items = await queue.list();
    assert.equal(items[0].status, 'sent');
  });
});
