import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildImapDeltaRequest,
  parseFolderSyncStates,
  updateFolderSyncState,
  type FolderSyncStates,
} from './imapSyncState.ts';

test('imapSyncState: parses valid state and discards corrupt entries', () => {
  const parsed = parseFolderSyncStates(
    JSON.stringify({
      INBOX: { uidValidity: 123, lastUid: 50, syncedAt: '2026-01-01T00:00:00.000Z' },
      Broken: { uidValidity: 'x', lastUid: 1 },
      Sent: { uidValidity: 9, lastUid: -2 },
    })
  );
  assert.deepEqual(Object.keys(parsed), ['INBOX']);
  assert.equal(parsed.INBOX.lastUid, 50);
  assert.deepEqual(parseFolderSyncStates('not-json'), {});
  assert.deepEqual(parseFolderSyncStates(null), {});
});

test('imapSyncState: builds delta request only for known folders', () => {
  const states: FolderSyncStates = {
    INBOX: { folder: 'INBOX', uidValidity: 42, lastUid: 7, syncedAt: '' },
  };
  assert.deepEqual(buildImapDeltaRequest(states, 'INBOX'), { sinceUid: 7, knownUidValidity: 42 });
  assert.deepEqual(buildImapDeltaRequest(states, 'Sent'), {});
  assert.deepEqual(
    buildImapDeltaRequest({ INBOX: { folder: 'INBOX', uidValidity: 0, lastUid: 7, syncedAt: '' } }, 'INBOX'),
    {}
  );
});

test('imapSyncState: update keeps max UID and resets on UIDVALIDITY change', () => {
  const initial: FolderSyncStates = {
    INBOX: { folder: 'INBOX', uidValidity: 10, lastUid: 100, syncedAt: '' },
  };
  const updated = updateFolderSyncState(initial, {
    folder: 'INBOX',
    uidValidity: 10,
    fetchedUids: [101, 105, 103],
    nowIso: '2026-02-02T00:00:00.000Z',
  });
  assert.equal(updated.INBOX.lastUid, 105);
  assert.equal(updated.INBOX.syncedAt, '2026-02-02T00:00:00.000Z');

  const emptied = updateFolderSyncState(initial, { folder: 'INBOX', uidValidity: 10, fetchedUids: [] });
  assert.equal(emptied.INBOX.lastUid, 100);

  const reset = updateFolderSyncState(initial, {
    folder: 'INBOX',
    uidValidity: 99,
    fetchedUids: [4, 9],
  });
  assert.equal(reset.INBOX.uidValidity, 99);
  assert.equal(reset.INBOX.lastUid, 9);

  // UIDVALIDITY reset must discard the old high cursor even if a large UID
  // was seen before (regression: previously lastUid stayed at 100).
  const highCursor: FolderSyncStates = {
    INBOX: { folder: 'INBOX', uidValidity: 10, lastUid: 115, syncedAt: '' },
  };
  const afterReset = updateFolderSyncState(highCursor, {
    folder: 'INBOX',
    uidValidity: 99,
    fetchedUids: [1, 10],
  });
  assert.equal(afterReset.INBOX.lastUid, 10);

  const withSkipped = updateFolderSyncState(initial, {
    folder: 'INBOX',
    uidValidity: 10,
    fetchedUids: [101],
    skippedUids: [120],
  });
  assert.equal(withSkipped.INBOX.lastUid, 120);
});
