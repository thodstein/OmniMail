/**
 * IMAP folder helpers. Pure functions so they are unit-testable without a
 * live IMAP server; the server routes resolve RFC 6154 special-use mailboxes
 * returned by ImapFlow's LIST so Archive/Trash map to the provider's real
 * folder names (e.g. "Отправленные", "Корзина", "Archive").
 */

import type { EmailFolder } from '../types/mail';

export interface ImapMailboxInfo {
  path: string;
  name?: string;
  specialUse?: string | null;
  delimiter?: string;
}

const SPECIAL_BY_ALIAS: Record<string, { specialUse: string; fallback: string }> = {
  archive: { specialUse: '\\archive', fallback: 'Archive' },
  trash: { specialUse: '\\trash', fallback: 'Trash' },
  junk: { specialUse: '\\junk', fallback: 'Junk' },
  spam: { specialUse: '\\junk', fallback: 'Spam' },
  sent: { specialUse: '\\sent', fallback: 'Sent' },
  drafts: { specialUse: '\\drafts', fallback: 'Drafts' },
};

/**
 * Resolve a user-facing target ("archive" | "trash" | ... or a raw folder
 * path) to an actual mailbox path from the account's LIST response.
 */
export function resolveTargetFolder(mailboxes: ImapMailboxInfo[], target: string): string {
  const raw = String(target || '').trim();
  if (!raw) return 'Archive';
  const alias = SPECIAL_BY_ALIAS[raw.toLowerCase()];
  if (!alias) return raw;

  const normalized = (value?: string | null): string =>
    String(value || '')
      .toLowerCase()
      .replace(/^\\\\?/, '\\')
      .replace(/^\\/, '');

  const bySpecial = mailboxes.find((m) => normalized(m.specialUse) === normalized(alias.specialUse));
  if (bySpecial?.path) return bySpecial.path;

  const byPath = mailboxes.find(
    (m) => m.path.toLowerCase() === alias.fallback.toLowerCase() || (m.name || '').toLowerCase() === alias.fallback.toLowerCase()
  );
  if (byPath?.path) return byPath.path;
  return alias.fallback;
}

const FOLDER_BY_SPECIAL_USE: Record<string, EmailFolder> = {
  sent: 'sent',
  drafts: 'drafts',
  trash: 'trash',
  junk: 'spam',
  spam: 'spam',
  archive: 'archive',
};

const FOLDER_BY_NAME: Record<string, EmailFolder> = {
  inbox: 'inbox',
  входящие: 'inbox',
  sent: 'sent',
  sentitems: 'sent',
  'sent items': 'sent',
  отправленные: 'sent',
  drafts: 'drafts',
  черновики: 'drafts',
  trash: 'trash',
  deleted: 'trash',
  'deleted items': 'trash',
  корзина: 'trash',
  удалённые: 'trash',
  удаленные: 'trash',
  spam: 'spam',
  junk: 'spam',
  'junk email': 'spam',
  спам: 'spam',
  archive: 'archive',
  архив: 'archive',
};

/**
 * Map an IMAP mailbox from LIST to the app's email folder key. Standard
 * special-use folders map to the canonical EmailFolder ids; custom folders
 * keep their server path so the UI can filter them independently.
 */
export function mapImapFolderToEmailFolder(
  path: string,
  name?: string,
  specialUse?: string | null
): EmailFolder {
  const cleanSpecial = String(specialUse || '').trim().toLowerCase().replace(/^\\+/, '');
  if (cleanSpecial && FOLDER_BY_SPECIAL_USE[cleanSpecial]) {
    return FOLDER_BY_SPECIAL_USE[cleanSpecial];
  }
  const cleanPath = String(path || '').trim();
  const cleanName = String(name || cleanPath.split(/[\\/]/).pop() || cleanPath).trim();
  const lowerPath = cleanPath.toLowerCase();
  const lowerName = cleanName.toLowerCase();
  if (lowerPath === 'inbox' || lowerName === 'inbox' || lowerName === 'входящие') return 'inbox';
  if (FOLDER_BY_NAME[lowerName]) return FOLDER_BY_NAME[lowerName];
  if (FOLDER_BY_NAME[lowerPath]) return FOLDER_BY_NAME[lowerPath];
  return cleanPath as EmailFolder;
}

/** Resolve which mailbox path backs a canonical app folder for server sync. */
export function resolveFolderPathForSync(
  folder: EmailFolder,
  mailboxes: ImapMailboxInfo[]
): string | null {
  if (folder === 'inbox') return 'INBOX';
  if (folder === 'sent' || folder === 'drafts' || folder === 'trash' || folder === 'spam' || folder === 'archive') {
    return resolveTargetFolder(mailboxes, folder === 'spam' ? 'spam' : folder);
  }
  if (!folder || folder === 'starred' || folder === 'snoozed' || folder === 'outbox' || folder === 'screener') {
    return null;
  }
  if (FOLDER_BY_NAME[folder.toLowerCase()]) {
    return resolveTargetFolder(mailboxes, FOLDER_BY_NAME[folder.toLowerCase()]);
  }
  return typeof folder === 'string' ? folder : null;
}
