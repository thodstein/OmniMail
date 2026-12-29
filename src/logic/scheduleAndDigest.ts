import { EmailMessage } from '../types/mail';
import { CalendarEventItem } from './icsParser';

export interface CalendarOverlap {
  firstEventId: string;
  firstTitle: string;
  secondEventId: string;
  secondTitle: string;
  overlapMinutes: number;
}

/**
 * Detects time-overlapping calendar events using ISO start timestamps and durations.
 */
export function findCalendarOverlaps(events: CalendarEventItem[]): CalendarOverlap[] {
  const dated = events
    .map((ev) => {
      if (!ev.startIso) return null;
      const startMs = Date.parse(ev.startIso);
      if (Number.isNaN(startMs)) return null;
      const durationMs = Math.max(15, ev.durationMinutes || 60) * 60 * 1000;
      return { ev, startMs, endMs: startMs + durationMs };
    })
    .filter((item): item is { ev: CalendarEventItem; startMs: number; endMs: number } => item !== null)
    .sort((a, b) => a.startMs - b.startMs);

  const overlaps: CalendarOverlap[] = [];
  for (let i = 0; i < dated.length; i++) {
    for (let j = i + 1; j < dated.length; j++) {
      const a = dated[i];
      const b = dated[j];
      if (b.startMs >= a.endMs) break;
      const overlapMs = Math.min(a.endMs, b.endMs) - b.startMs;
      if (overlapMs > 0) {
        overlaps.push({
          firstEventId: a.ev.id,
          firstTitle: a.ev.title,
          secondEventId: b.ev.id,
          secondTitle: b.ev.title,
          overlapMinutes: Math.round(overlapMs / 60000),
        });
      }
    }
  }
  return overlaps;
}

const BASIC_EMAIL_RE = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;

/**
 * Builds a safe RFC 6068 mailto: URL for GDPR/unsubscribe requests.
 * Returns null if the recipient email is malformed.
 */
export function buildGdprUnsubscribeMailto(
  recipientEmail: string,
  subject: string,
  body: string
): string | null {
  const cleanEmail = recipientEmail.trim();
  if (!BASIC_EMAIL_RE.test(cleanEmail)) return null;
  const params = new URLSearchParams();
  if (subject.trim()) params.set('subject', subject.trim());
  if (body.trim()) params.set('body', body.trim());
  const qs = params.toString().replace(/\+/g, '%20');
  return `mailto:${cleanEmail}${qs ? `?${qs}` : ''}`;
}

export interface FilteredMailboxStats {
  totalCount: number;
  unreadCount: number;
  uniqueSenders: number;
  totalMb: number;
  flaggedCount: number;
}

export function summarizeFilteredMailboxStats(emails: EmailMessage[]): FilteredMailboxStats {
  const senders = new Set<string>();
  let unreadCount = 0;
  let totalBytes = 0;
  let flaggedCount = 0;
  for (const m of emails) {
    senders.add(m.from.email.toLowerCase());
    if (!m.isRead) unreadCount++;
    if (m.securityRadar.hasHomoglyphSpoof || m.securityRadar.fromReplyToMismatch) flaggedCount++;
    totalBytes += m.sizeBytes || 0;
  }
  return {
    totalCount: emails.length,
    unreadCount,
    uniqueSenders: senders.size,
    totalMb: Number((totalBytes / (1024 * 1024)).toFixed(2)),
    flaggedCount,
  };
}

export function computeInboxZeroHealth(emails: EmailMessage[]): {
  inboxTotal: number;
  inboxUnread: number;
  score: number;
  status: 'zen' | 'focused' | 'backlog';
} {
  const inbox = emails.filter((e) => e.folder === 'inbox');
  const unread = inbox.filter((e) => !e.isRead).length;
  const penalty = inbox.length * 4 + unread * 8;
  const score = Math.max(0, Math.min(100, 100 - penalty));
  const status = score >= 80 ? 'zen' : score >= 50 ? 'focused' : 'backlog';
  return { inboxTotal: inbox.length, inboxUnread: unread, score, status };
}
