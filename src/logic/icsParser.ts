/**
 * Pure RFC 5545 iCalendar (.ics) parser, generator, and reading-time utility.
 */

export type CalendarEventType = 'meeting' | 'travel' | 'delivery' | 'deadline';
export type CalendarRsvpStatus = 'pending' | 'accepted' | 'maybe' | 'declined';

export interface CalendarEventItem {
  id: string;
  title: string;
  startIso?: string;
  durationMinutes?: number;
  dateLabel: string;
  location: string;
  source: string;
  type: CalendarEventType;
  rsvp: CalendarRsvpStatus;
  attendees?: string[];
  notes?: string;
}

function unescapeIcsText(value: string): string {
  return value
    .replace(/\\n/gi, '\n')
    .replace(/\\,/g, ',')
    .replace(/\\;/g, ';')
    .replace(/\\\\/g, '\\')
    .trim();
}

function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

function parseIcsDateToIso(raw: string): string | undefined {
  const cleaned = raw.trim().replace(/^TZID=[^:]+:/i, '');
  // Matches YYYYMMDD or YYYYMMDDTHHMMSS(Z)
  const match = cleaned.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/);
  if (!match) return undefined;
  const [, y, m, d, hh = '09', mm = '00', ss = '00', z] = match;
  return `${y}-${m}-${d}T${hh}:${mm}:${ss}${z ? 'Z' : ''}`;
}

export function formatIsoToIcsUtc(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) {
    return formatIsoToIcsUtc(new Date().toISOString());
  }
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${dt.getUTCFullYear()}${pad(dt.getUTCMonth() + 1)}${pad(dt.getUTCDate())}T${pad(dt.getUTCHours())}${pad(dt.getUTCMinutes())}${pad(dt.getUTCSeconds())}Z`;
}

export function formatEventDateLabel(startIso?: string, durationMinutes = 60): string {
  if (!startIso) return 'Date TBD';
  const start = new Date(startIso);
  if (Number.isNaN(start.getTime())) return startIso;
  const end = new Date(start.getTime() + durationMinutes * 60000);
  const datePart = start.toLocaleDateString([], {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
  const startTime = start.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const endTime = end.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return `${datePart}, ${startTime} – ${endTime}`;
}

export function parseIcsContent(rawIcs: string, sourceLabel = 'Imported .ics file'): CalendarEventItem[] {
  // Unfold RFC 5545 folded lines (CRLF/LF followed by single space or tab)
  const unfolded = rawIcs.replace(/\r?\n[ \t]/g, '');
  const blocks = unfolded.split(/BEGIN:VEVENT/i).slice(1);
  const events: CalendarEventItem[] = [];

  blocks.forEach((block, index) => {
    const body = block.split(/END:VEVENT/i)[0] || '';
    const lines = body.split(/\r?\n/);

    const fields: Record<string, string> = {};
    const attendees: string[] = [];

    for (const line of lines) {
      const colonIdx = line.indexOf(':');
      if (colonIdx <= 0) continue;
      const rawKey = line.slice(0, colonIdx).trim().toUpperCase();
      const value = line.slice(colonIdx + 1).trim();
      const baseKey = rawKey.split(';')[0];

      if (baseKey === 'ATTENDEE') {
        const email = value.replace(/^mailto:/i, '').trim();
        if (email) attendees.push(email);
      } else {
        fields[baseKey] = value;
      }
    }

    const title = fields.SUMMARY ? unescapeIcsText(fields.SUMMARY) : '';
    if (!title) return;

    const startIso = fields.DTSTART ? parseIcsDateToIso(fields.DTSTART) : undefined;
    const endIso = fields.DTEND ? parseIcsDateToIso(fields.DTEND) : undefined;
    let durationMinutes = 60;
    if (startIso && endIso) {
      const diff = Math.round((Date.parse(endIso) - Date.parse(startIso)) / 60000);
      if (diff > 0 && diff < 7 * 24 * 60) durationMinutes = diff;
    }

    const lower = title.toLowerCase();
    const type: CalendarEventType =
      lower.includes('flight') || lower.includes('рейс') || lower.includes('train')
        ? 'travel'
        : lower.includes('delivery') || lower.includes('доставка') || lower.includes('сдэк')
          ? 'delivery'
          : lower.includes('deadline') || lower.includes('срок')
            ? 'deadline'
            : 'meeting';

    events.push({
      id: fields.UID ? unescapeIcsText(fields.UID) : `ics_${Date.now()}_${index}`,
      title,
      startIso,
      durationMinutes,
      dateLabel: startIso ? formatEventDateLabel(startIso, durationMinutes) : 'Date TBD',
      location: fields.LOCATION ? unescapeIcsText(fields.LOCATION) : 'Not specified',
      source: sourceLabel,
      type,
      rsvp: 'pending',
      attendees: attendees.length > 0 ? attendees : undefined,
      notes: fields.DESCRIPTION ? unescapeIcsText(fields.DESCRIPTION) : undefined,
    });
  });

  return events;
}

export function buildIcsCalendar(events: CalendarEventItem[]): string {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//OmniMail//Sovereign Calendar//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
  ];

  for (const ev of events) {
    const start = ev.startIso ? new Date(ev.startIso) : new Date(Date.now() + 24 * 3600000);
    const validStart = Number.isNaN(start.getTime()) ? new Date(Date.now() + 24 * 3600000) : start;
    const duration = ev.durationMinutes && ev.durationMinutes > 0 ? ev.durationMinutes : 60;
    const end = new Date(validStart.getTime() + duration * 60000);

    lines.push('BEGIN:VEVENT');
    lines.push(`UID:${escapeIcsText(ev.id)}@omnimail.local`);
    lines.push(`DTSTAMP:${formatIsoToIcsUtc(new Date().toISOString())}`);
    lines.push(`DTSTART:${formatIsoToIcsUtc(validStart.toISOString())}`);
    lines.push(`DTEND:${formatIsoToIcsUtc(end.toISOString())}`);
    lines.push(`SUMMARY:${escapeIcsText(ev.title)}`);
    lines.push(`LOCATION:${escapeIcsText(ev.location || 'Online')}`);
    const descParts = [ev.notes, ev.source].filter(Boolean).join('\n');
    if (descParts) {
      lines.push(`DESCRIPTION:${escapeIcsText(descParts)}`);
    }
    if (ev.rsvp && ev.rsvp !== 'pending') {
      lines.push(`STATUS:${ev.rsvp === 'declined' ? 'CANCELLED' : 'CONFIRMED'}`);
    }
    if (ev.attendees) {
      for (const att of ev.attendees) {
        lines.push(`ATTENDEE:mailto:${att}`);
      }
    }
    lines.push('END:VEVENT');
  }

  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}

export function estimateReadingTimeMinutes(text: string): number {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  if (words === 0) return 1;
  return Math.max(1, Math.ceil(words / 200));
}
