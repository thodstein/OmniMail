/**
 * Search Operator Parser
 * Inspired by stalwartlabs/webmail, Gmail, and nimbra-mail search syntax.
 * Supports: from:, to:, subject:, has:attachment, is:unread, is:starred,
 * is:encrypted, is:spoof, larger:1mb / 500kb, category:, label:, after:YYYY-MM-DD
 */

import { EmailMessage } from '../types/mail';

export interface ParsedSearchQuery {
  from?: string;
  to?: string;
  subject?: string;
  category?: string;
  label?: string;
  hasAttachment?: boolean;
  isUnread?: boolean;
  isStarred?: boolean;
  isEncrypted?: boolean;
  isSpoof?: boolean;
  largerBytes?: number;
  afterTimestamp?: number;
  freeTextTerms: string[];
  activeOperators: string[];
}

function parseSizeToBytes(sizeStr: string): number | undefined {
  const m = /^(\d+(?:\.\d+)?)(b|kb|mb|gb)?$/i.exec(sizeStr.trim());
  if (!m) return undefined;
  const num = parseFloat(m[1]);
  const unit = (m[2] || 'b').toLowerCase();
  if (unit === 'gb') return num * 1024 * 1024 * 1024;
  if (unit === 'mb') return num * 1024 * 1024;
  if (unit === 'kb') return num * 1024;
  return num;
}

export function parseSearchQuery(rawQuery: string): ParsedSearchQuery {
  const result: ParsedSearchQuery = {
    freeTextTerms: [],
    activeOperators: [],
  };

  if (!rawQuery.trim()) return result;

  // Match quoted or unquoted tokens
  const tokens = rawQuery.match(/(?:[^\s"]+|"[^"]*")+/g) || [];

  for (const token of tokens) {
    const colonIdx = token.indexOf(':');
    if (colonIdx > 0) {
      const key = token.slice(0, colonIdx).toLowerCase();
      const rawVal = token.slice(colonIdx + 1).replace(/^"|"$/g, '');
      const val = rawVal.toLowerCase();

      if (key === 'from') {
        result.from = val;
        result.activeOperators.push(`from:${rawVal}`);
        continue;
      }
      if (key === 'to') {
        result.to = val;
        result.activeOperators.push(`to:${rawVal}`);
        continue;
      }
      if (key === 'subject') {
        result.subject = val;
        result.activeOperators.push(`subject:${rawVal}`);
        continue;
      }
      if (key === 'category') {
        result.category = val;
        result.activeOperators.push(`category:${rawVal}`);
        continue;
      }
      if (key === 'label' || key === 'tag') {
        result.label = val;
        result.activeOperators.push(`label:${rawVal}`);
        continue;
      }
      if (key === 'has' && (val === 'attachment' || val === 'attachments' || val === 'file')) {
        result.hasAttachment = true;
        result.activeOperators.push('has:attachment');
        continue;
      }
      if (key === 'is') {
        if (val === 'unread') { result.isUnread = true; result.activeOperators.push('is:unread'); continue; }
        if (val === 'read') { result.isUnread = false; result.activeOperators.push('is:read'); continue; }
        if (val === 'starred') { result.isStarred = true; result.activeOperators.push('is:starred'); continue; }
        if (val === 'encrypted' || val === 'e2ee' || val === 'pgp') { result.isEncrypted = true; result.activeOperators.push('is:encrypted'); continue; }
        if (val === 'spoof' || val === 'phish') { result.isSpoof = true; result.activeOperators.push('is:spoof'); continue; }
      }
      if (key === 'larger' || key === 'size') {
        const bytes = parseSizeToBytes(val);
        if (bytes !== undefined) {
          result.largerBytes = bytes;
          result.activeOperators.push(`larger:${rawVal}`);
          continue;
        }
      }
      if (key === 'after') {
        const ts = Date.parse(rawVal);
        if (!Number.isNaN(ts)) {
          result.afterTimestamp = ts;
          result.activeOperators.push(`after:${rawVal}`);
          continue;
        }
      }
    }

    result.freeTextTerms.push(token.replace(/^"|"$/g, '').toLowerCase());
  }

  return result;
}

export function matchesSearchQuery(
  msg: EmailMessage,
  parsed: ParsedSearchQuery,
  emailLabels: string[] = []
): boolean {
  if (parsed.from) {
    const f = `${msg.from.name} ${msg.from.email}`.toLowerCase();
    if (!f.includes(parsed.from)) return false;
  }
  if (parsed.to) {
    const t = msg.to.map((r) => `${r.name} ${r.email}`).join(' ').toLowerCase();
    if (!t.includes(parsed.to)) return false;
  }
  if (parsed.subject && !msg.subject.toLowerCase().includes(parsed.subject)) {
    return false;
  }
  if (parsed.category && msg.category.toLowerCase() !== parsed.category) {
    return false;
  }
  if (parsed.label) {
    const hasLabel = emailLabels.some((l) => l.toLowerCase() === parsed.label);
    if (!hasLabel) return false;
  }
  if (parsed.hasAttachment && msg.attachments.length === 0) {
    return false;
  }
  if (parsed.isUnread === true && msg.isRead) {
    return false;
  }
  if (parsed.isUnread === false && !msg.isRead) {
    return false;
  }
  if (parsed.isStarred && !msg.isStarred) {
    return false;
  }
  if (parsed.isEncrypted && !msg.securityRadar.isEncrypted) {
    return false;
  }
  if (parsed.isSpoof && !msg.securityRadar.hasHomoglyphSpoof && !msg.securityRadar.fromReplyToMismatch) {
    return false;
  }
  if (parsed.largerBytes !== undefined && msg.sizeBytes < parsed.largerBytes) {
    return false;
  }
  if (parsed.afterTimestamp !== undefined && Date.parse(msg.date) < parsed.afterTimestamp) {
    return false;
  }

  for (const term of parsed.freeTextTerms) {
    const haystack = `${msg.subject} ${msg.from.name} ${msg.from.email} ${msg.bodyPlain} ${msg.attachments.map((a) => a.name).join(' ')}`.toLowerCase();
    if (!haystack.includes(term)) return false;
  }

  return true;
}
