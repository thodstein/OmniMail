import test from 'node:test';
import assert from 'node:assert/strict';
import {
  mapImapFolderToEmailFolder,
  resolveFolderPathForSync,
  type ImapMailboxInfo,
} from './imapFolders.ts';

test('imapFolders: maps special-use and localized folder names', () => {
  assert.equal(mapImapFolderToEmailFolder('INBOX', 'Inbox', '\\Inbox'), 'inbox');
  assert.equal(mapImapFolderToEmailFolder('Отправленные', 'Отправленные', '\\Sent'), 'sent');
  assert.equal(mapImapFolderToEmailFolder('Корзина', 'Корзина', '\\Trash'), 'trash');
  assert.equal(mapImapFolderToEmailFolder('Junk', 'Junk', '\\Junk'), 'spam');
  assert.equal(mapImapFolderToEmailFolder('Черновики', 'Черновики', null), 'drafts');
  assert.equal(mapImapFolderToEmailFolder('Архив', 'Архив', null), 'archive');
  assert.equal(mapImapFolderToEmailFolder('Work/Projects', 'Projects', null), 'Work/Projects');
});

test('imapFolders: resolves canonical folders to server paths', () => {
  const mailboxes: ImapMailboxInfo[] = [
    { path: 'INBOX', name: 'Inbox', specialUse: '\\Inbox' },
    { path: 'Sent Messages', name: 'Sent Messages', specialUse: '\\Sent' },
    { path: 'Deleted Messages', name: 'Deleted Messages', specialUse: '\\Trash' },
    { path: 'Junk E-mail', name: 'Junk E-mail', specialUse: '\\Junk' },
    { path: 'Work/Projects', name: 'Projects', specialUse: null },
  ];
  assert.equal(resolveFolderPathForSync('inbox', mailboxes), 'INBOX');
  assert.equal(resolveFolderPathForSync('sent', mailboxes), 'Sent Messages');
  assert.equal(resolveFolderPathForSync('trash', mailboxes), 'Deleted Messages');
  assert.equal(resolveFolderPathForSync('spam', mailboxes), 'Junk E-mail');
  assert.equal(resolveFolderPathForSync('Work/Projects', mailboxes), 'Work/Projects');
  assert.equal(resolveFolderPathForSync('starred', mailboxes), null);
  assert.equal(resolveFolderPathForSync('snoozed', mailboxes), null);
});
