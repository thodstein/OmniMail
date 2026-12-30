/**
 * Real RFC 5545 iCalendar (.ics) parser & generator powered by Mozilla `ical.js`.
 */

import ICAL from 'ical.js';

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

function classifyEventType(title: string): CalendarEventType {
  const lower = title.toLowerCase();
  if (lower.includes('flight') || lower.includes('рейс') || lower.includes('train') || lower.includes('поезд')) {
    return 'travel';
  }
  if (lower.includes('delivery') || lower.includes('доставка') || lower.includes('сдэк')) {
    return 'delivery';
  }
  if (lower.includes('deadline') || lower.includes('срок') || lower.includes('дедлайн')) {
    return 'deadline';
  }
  return 'meeting';
}

export function parseIcsContent(rawIcs: string, sourceLabel = 'Imported .ics file'): CalendarEventItem[] {
  if (!rawIcs || !rawIcs.toUpperCase().includes('BEGIN:VEVENT')) {
    return [];
  }

  // Ensure wrapped in VCALENDAR for strict ical.js parsing
  const normalized = rawIcs.toUpperCase().includes('BEGIN:VCALENDAR')
    ? rawIcs
    : `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//OmniMail//Parser//EN\r\n${rawIcs}\r\nEND:VCALENDAR`;

  const events: CalendarEventItem[] = [];
  try {
    const jcalData = ICAL.parse(normalized);
    const comp = new ICAL.Component(jcalData);
    const vevents = comp.getAllSubcomponents('vevent');

    vevents.forEach((veventComp, index) => {
      const ev = new ICAL.Event(veventComp);
      const title = (ev.summary || '').trim();
      if (!title) return;

      let startIso: string | undefined;
      let durationMinutes = 60;
      try {
        if (ev.startDate) {
          startIso = ev.startDate.toJSDate().toISOString();
        }
        if (ev.startDate && ev.endDate) {
          const diff = Math.round((ev.endDate.toJSDate().getTime() - ev.startDate.toJSDate().getTime()) / 60000);
          if (diff > 0 && diff < 14 * 24 * 60) {
            durationMinutes = diff;
          }
        }
      } catch {
        // Fallback when floating/partial date exists
      }

      const attendees: string[] = [];
      try {
        for (const att of ev.attendees) {
          const val = String(att.getFirstValue() || '').replace(/^mailto:/i, '').trim();
          if (val) attendees.push(val);
        }
      } catch {
        // ignore malformed attendee
      }

      const status = String(veventComp.getFirstPropertyValue('status') || '').toUpperCase();
      const rsvp: CalendarRsvpStatus =
        status === 'CANCELLED' ? 'declined' : status === 'TENTATIVE' ? 'maybe' : 'pending';

      events.push({
        id: ev.uid ? String(ev.uid).trim() : `ics_${Date.now()}_${index}`,
        title,
        startIso,
        durationMinutes,
        dateLabel: startIso ? formatEventDateLabel(startIso, durationMinutes) : 'Date TBD',
        location: (ev.location || '').trim() || 'Not specified',
        source: sourceLabel,
        type: classifyEventType(title),
        rsvp,
        attendees: attendees.length > 0 ? attendees : undefined,
        notes: (ev.description || '').trim() || undefined,
      });
    });
  } catch {
    return [];
  }

  return events;
}

export function buildIcsCalendar(events: CalendarEventItem[]): string {
  const cal = new ICAL.Component(['vcalendar', [], []]);
  cal.updatePropertyWithValue('version', '2.0');
  cal.updatePropertyWithValue('prodid', '-//OmniMail//Sovereign Calendar//EN');
  cal.updatePropertyWithValue('calscale', 'GREGORIAN');
  cal.updatePropertyWithValue('method', 'PUBLISH');

  for (const ev of events) {
    const start = ev.startIso ? new Date(ev.startIso) : new Date(Date.now() + 24 * 3600000);
    const validStart = Number.isNaN(start.getTime()) ? new Date(Date.now() + 24 * 3600000) : start;
    const duration = ev.durationMinutes && ev.durationMinutes > 0 ? ev.durationMinutes : 60;
    const end = new Date(validStart.getTime() + duration * 60000);

    const vevent = new ICAL.Component('vevent');
    const event = new ICAL.Event(vevent);
    event.uid = `${ev.id}@omnimail.local`;
    event.summary = ev.title;
    event.location = ev.location || 'Online';
    event.startDate = ICAL.Time.fromJSDate(validStart, true);
    event.endDate = ICAL.Time.fromJSDate(end, true);
    const descParts = [ev.notes, ev.source].filter(Boolean).join('\n');
    if (descParts) {
      event.description = descParts;
    }
    vevent.updatePropertyWithValue('dtstamp', ICAL.Time.fromJSDate(new Date(), true));
    if (ev.rsvp && ev.rsvp !== 'pending') {
      vevent.updatePropertyWithValue('status', ev.rsvp === 'declined' ? 'CANCELLED' : ev.rsvp === 'maybe' ? 'TENTATIVE' : 'CONFIRMED');
    }
    if (ev.attendees) {
      for (const att of ev.attendees) {
        const prop = new ICAL.Property('attendee');
        prop.setValue(`mailto:${att}`);
        vevent.addProperty(prop);
      }
    }
    cal.addSubcomponent(vevent);
  }

  return cal.toString();
}

export function estimateReadingTimeMinutes(text: string): number {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  if (words === 0) return 1;
  return Math.max(1, Math.ceil(words / 200));
}
