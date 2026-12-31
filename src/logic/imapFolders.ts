/**
 * IMAP folder helpers. Pure functions so they are unit-testable without a
 * live IMAP server; the server routes resolve RFC 6154 special-use mailboxes
 * returned by ImapFlow's LIST so Archive/Trash map to the provider's real
 * folder names (e.g. "Отправленные", "Корзина", "Archive").
 */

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
