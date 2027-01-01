/**
 * Pure CalDAV/CardDAV discovery helpers (RFC 4918 / RFC 4791 / RFC 6352)
 * and RFC 5545 / RFC 6350 write payload builders.
 */

export interface DavResponseItem {
  href: string;
  displayName: string;
  isCalendar: boolean;
  isAddressBook: boolean;
  calendarHomeSetHref?: string;
  addressBookHomeSetHref?: string;
  currentUserPrincipalHref?: string;
  supportedComponents: string[];
}

const XML_PREFIX = '(?:[A-Za-z_][\\w.-]*:)?';

function decodeXmlEntities(value: string): string {
  return value.replace(/&(#[xX][0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (match, entity: string) => {
    switch (entity) {
      case 'amp':
        return '&';
      case 'lt':
        return '<';
      case 'gt':
        return '>';
      case 'quot':
        return '"';
      case 'apos':
        return "'";
      default: {
        const isHex = entity[1] === 'x' || entity[1] === 'X';
        const codePoint = isHex
          ? Number.parseInt(entity.slice(2), 16)
          : Number.parseInt(entity.slice(1), 10);
        if (!Number.isFinite(codePoint) || codePoint < 0 || codePoint > 0x10ffff) {
          return match;
        }
        try {
          return String.fromCodePoint(codePoint);
        } catch {
          return match;
        }
      }
    }
  });
}

function extractElementInnerContents(xml: string, localName: string): string[] {
  const pattern = new RegExp(
    `<${XML_PREFIX}${localName}(?=[\\s/>])[^>]*>([\\s\\S]*?)<\\/${XML_PREFIX}${localName}\\s*>`,
    'gi'
  );
  const contents: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(xml)) !== null) {
    contents.push(match[1]);
  }
  return contents;
}

function decodeElementText(raw: string): string {
  return decodeXmlEntities(raw.replace(/<[^>]*>/g, '')).trim();
}

function extractFirstElementText(xml: string, localName: string): string {
  for (const content of extractElementInnerContents(xml, localName)) {
    const text = decodeElementText(content);
    if (text) return text;
  }
  return '';
}

function extractNestedHref(xml: string, localName: string): string | undefined {
  for (const block of extractElementInnerContents(xml, localName)) {
    for (const hrefBlock of extractElementInnerContents(block, 'href')) {
      const href = decodeElementText(hrefBlock);
      if (href) return href;
    }
    const fallback = decodeElementText(block);
    if (fallback) return fallback;
  }
  return undefined;
}

const CALENDAR_RESOURCE_RE = new RegExp(`<${XML_PREFIX}calendar(?=[\\s/>])`, 'i');
const ADDRESSBOOK_RESOURCE_RE = new RegExp(`<${XML_PREFIX}addressbook(?=[\\s/>])`, 'i');

function isSuccessfulStatus(statusLine: string): boolean {
  return /(?:^|\s)2\d{2}(?:\s|$)/.test(statusLine);
}

function extractSupportedComponents(propXml: string): string[] {
  const names: string[] = [];
  for (const setBlock of extractElementInnerContents(propXml, 'supported-calendar-component-set')) {
    const compPattern = new RegExp(`<${XML_PREFIX}comp(?=[\\s/>])[^>]*>`, 'gi');
    let match: RegExpExecArray | null;
    while ((match = compPattern.exec(setBlock)) !== null) {
      const nameMatch = match[0].match(/\bname\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
      if (!nameMatch) continue;
      const rawName = nameMatch[1] ?? nameMatch[2] ?? '';
      const name = decodeXmlEntities(rawName).trim().toUpperCase();
      if (name && !names.includes(name)) {
        names.push(name);
      }
    }
  }
  return names;
}

function extractResponseHref(responseBlock: string): string {
  const propstatIndex = responseBlock.search(new RegExp(`<${XML_PREFIX}propstat(?=[\\s/>])`, 'i'));
  const head = propstatIndex >= 0 ? responseBlock.slice(0, propstatIndex) : responseBlock;
  const directHref = extractFirstElementText(head, 'href');
  if (directHref) return directHref;
  return extractFirstElementText(responseBlock, 'href');
}

export function parseDavMultistatus(xml: string): DavResponseItem[] {
  if (typeof xml !== 'string' || !xml.trim()) {
    return [];
  }
  const sanitized = xml.replace(/<!--[\s\S]*?-->/g, '');
  try {
    const responsePattern = new RegExp(
      `<${XML_PREFIX}response(?=[\\s/>])[^>]*>([\\s\\S]*?)<\\/${XML_PREFIX}response\\s*>`,
      'gi'
    );
    const propstatPattern = new RegExp(
      `<${XML_PREFIX}propstat(?=[\\s/>])[^>]*>([\\s\\S]*?)<\\/${XML_PREFIX}propstat\\s*>`,
      'gi'
    );
    const items: DavResponseItem[] = [];
    let responseMatch: RegExpExecArray | null;

    while ((responseMatch = responsePattern.exec(sanitized)) !== null) {
      const responseBlock = responseMatch[1];
      const href = extractResponseHref(responseBlock);
      if (!href) continue;

      const item: DavResponseItem = {
        href,
        displayName: '',
        isCalendar: false,
        isAddressBook: false,
        supportedComponents: [],
      };

      propstatPattern.lastIndex = 0;
      let propstatMatch: RegExpExecArray | null;
      while ((propstatMatch = propstatPattern.exec(responseBlock)) !== null) {
        const propstatBlock = propstatMatch[1];
        const statusBlock = extractElementInnerContents(propstatBlock, 'status')[0] ?? '';
        if (!isSuccessfulStatus(decodeElementText(statusBlock))) continue;

        for (const propXml of extractElementInnerContents(propstatBlock, 'prop')) {
          if (!item.displayName) {
            const displayName = extractFirstElementText(propXml, 'displayname');
            if (displayName) item.displayName = displayName;
          }
          for (const resourceTypeXml of extractElementInnerContents(propXml, 'resourcetype')) {
            if (CALENDAR_RESOURCE_RE.test(resourceTypeXml)) item.isCalendar = true;
            if (ADDRESSBOOK_RESOURCE_RE.test(resourceTypeXml)) item.isAddressBook = true;
          }
          if (!item.calendarHomeSetHref) {
            const calendarHomeSetHref = extractNestedHref(propXml, 'calendar-home-set');
            if (calendarHomeSetHref) item.calendarHomeSetHref = calendarHomeSetHref;
          }
          if (!item.addressBookHomeSetHref) {
            const addressBookHomeSetHref = extractNestedHref(propXml, 'addressbook-home-set');
            if (addressBookHomeSetHref) item.addressBookHomeSetHref = addressBookHomeSetHref;
          }
          if (!item.currentUserPrincipalHref) {
            const currentUserPrincipalHref = extractNestedHref(propXml, 'current-user-principal');
            if (currentUserPrincipalHref) item.currentUserPrincipalHref = currentUserPrincipalHref;
          }
          for (const component of extractSupportedComponents(propXml)) {
            if (!item.supportedComponents.includes(component)) {
              item.supportedComponents.push(component);
            }
          }
        }
      }

      items.push(item);
    }

    return items;
  } catch {
    return [];
  }
}

export function resolveDavUrl(baseUrl: string, href: string): string {
  try {
    const baseText = String(baseUrl ?? '').trim();
    const hrefText = String(href ?? '').trim();
    if (!baseText || !hrefText) {
      throw new Error('Missing DAV URL input.');
    }

    const base = new URL(baseText);
    if (base.protocol !== 'http:' && base.protocol !== 'https:') {
      throw new Error('Unsupported base protocol.');
    }

    let target: URL;
    if (/^https?:\/\//i.test(hrefText)) {
      target = new URL(hrefText);
    } else if (hrefText.startsWith('//')) {
      target = new URL(`${base.protocol}${hrefText}`);
    } else {
      target = new URL(hrefText, base);
    }

    if (target.protocol !== 'http:' && target.protocol !== 'https:') {
      throw new Error('Unsupported href protocol.');
    }

    target.hash = '';
    return target.toString();
  } catch {
    throw new Error('Invalid DAV URL.');
  }
}

export const DAV_PROPFIND_PRINCIPAL = `<?xml version="1.0" encoding="utf-8"?>
<d:propfind xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav" xmlns:card="urn:ietf:params:xml:ns:carddav">
  <d:prop>
    <d:current-user-principal />
    <c:calendar-home-set />
    <card:addressbook-home-set />
  </d:prop>
</d:propfind>`;

export const DAV_PROPFIND_HOME = `<?xml version="1.0" encoding="utf-8"?>
<d:propfind xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav" xmlns:card="urn:ietf:params:xml:ns:carddav">
  <d:prop>
    <d:resourcetype />
    <d:displayname />
    <c:supported-calendar-component-set />
    <c:calendar-home-set />
    <card:addressbook-home-set />
    <d:current-user-principal />
  </d:prop>
</d:propfind>`;

export const DAV_PROPFIND_COLLECTIONS = `<?xml version="1.0" encoding="utf-8"?>
<d:propfind xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav" xmlns:card="urn:ietf:params:xml:ns:carddav">
  <d:prop>
    <d:displayname />
    <d:resourcetype />
    <c:supported-calendar-component-set />
    <d:current-user-principal />
    <c:calendar-home-set />
    <card:addressbook-home-set />
  </d:prop>
</d:propfind>`;

export interface CalendarEventInput {
  uid?: string;
  summary: string;
  start: string;
  end: string;
  description?: string;
  location?: string;
  allDay?: boolean;
}

export interface ContactVCardInput {
  uid?: string;
  fullName: string;
  email?: string;
  phone?: string;
  organization?: string;
  note?: string;
}

const utf8Encoder = new TextEncoder();

function foldContentLineAt75Octets(line: string): string {
  const parts: string[] = [];
  let current = '';
  let currentBytes = 0;

  for (const char of line) {
    const charBytes = utf8Encoder.encode(char).length;
    if (currentBytes + charBytes > 75) {
      parts.push(current);
      current = ` ${char}`;
      currentBytes = 1 + charBytes;
    } else {
      current += char;
      currentBytes += charBytes;
    }
  }
  parts.push(current);
  return parts.join('\r\n');
}

function finalizeContentLines(lines: string[]): string {
  return `${lines.map(foldContentLineAt75Octets).join('\r\n')}\r\n`;
}

function escapeIcsText(value: string): string {
  return String(value ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/\r\n|\r|\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

function escapeVCardText(value: string): string {
  return String(value ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/\r\n|\r|\n/g, '\\n')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;');
}

function sanitizeVCardSingleLine(value: string): string {
  return String(value ?? '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeEmailAddress(raw: string): string {
  if (typeof raw !== 'string' || /[\r\n\u0000-\u001F\u007F]/.test(raw)) {
    throw new Error('Invalid email address.');
  }
  const email = raw.trim();
  if (!email || !email.includes('@') || !/^[^\s@]+@[^\s@]+$/.test(email)) {
    throw new Error('Invalid email address.');
  }
  return email;
}

function parseDateValue(value: string): Date | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const parsed = new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function formatIcsUtcDateTime(date: Date): string {
  return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

function formatIcsDateOnly(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}`;
}

export function validateDavUid(uid: string): boolean {
  if (typeof uid !== 'string') return false;
  if (uid.length < 1 || uid.length > 128) return false;
  if (uid.startsWith('.') || uid.includes('..')) return false;
  return /^[A-Za-z0-9._@-]+$/.test(uid);
}

function resolveDavUid(uid: string | undefined, invalidMessage: string): string {
  if (typeof uid === 'string' && uid.length > 0) {
    if (!validateDavUid(uid)) {
      throw new Error(invalidMessage);
    }
    return uid;
  }
  const cryptoApi = globalThis.crypto;
  if (!cryptoApi || typeof cryptoApi.randomUUID !== 'function') {
    throw new Error('Secure UUID generation is unavailable.');
  }
  return cryptoApi.randomUUID();
}

export function buildVEventIcs(input: CalendarEventInput, nowMs?: number): { uid: string; ics: string } {
  const start = parseDateValue(input.start);
  const end = parseDateValue(input.end);
  if (!start || !end) {
    throw new Error('Invalid event start/end date.');
  }
  if (end.getTime() <= start.getTime()) {
    throw new Error('Invalid event start/end date.');
  }

  const allDay = input.allDay === true;
  let dtstartLine: string;
  let dtendLine: string;

  if (allDay) {
    const startDay = Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate());
    const endDay = Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate());
    if (endDay <= startDay) {
      throw new Error('Invalid event start/end date.');
    }
    dtstartLine = `DTSTART;VALUE=DATE:${formatIcsDateOnly(start)}`;
    dtendLine = `DTEND;VALUE=DATE:${formatIcsDateOnly(end)}`;
  } else {
    dtstartLine = `DTSTART:${formatIcsUtcDateTime(start)}`;
    dtendLine = `DTEND:${formatIcsUtcDateTime(end)}`;
  }

  const uid = resolveDavUid(input.uid, 'Invalid event UID.');
  const stampMs = typeof nowMs === 'number' && Number.isFinite(nowMs) ? nowMs : Date.now();
  const stamp = formatIcsUtcDateTime(new Date(stampMs));

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//OmniMail//CalDAV Client//EN',
    'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    `UID:${uid}`,
    `DTSTAMP:${stamp}`,
    dtstartLine,
    dtendLine,
    `SUMMARY:${escapeIcsText(input.summary)}`,
  ];
  if (input.description) {
    lines.push(`DESCRIPTION:${escapeIcsText(input.description)}`);
  }
  if (input.location) {
    lines.push(`LOCATION:${escapeIcsText(input.location)}`);
  }
  lines.push('END:VEVENT', 'END:VCALENDAR');

  return { uid, ics: finalizeContentLines(lines) };
}

export function buildVCard(input: ContactVCardInput, nowMs?: number): { uid: string; vcard: string } {
  void nowMs;

  const uid = resolveDavUid(input.uid, 'Invalid contact UID.');
  const lines = [
    'BEGIN:VCARD',
    'VERSION:3.0',
    `UID:${uid}`,
    `FN:${escapeVCardText(input.fullName)}`,
  ];

  if (input.email !== undefined && input.email !== '') {
    lines.push(`EMAIL;TYPE=INTERNET:${normalizeEmailAddress(input.email)}`);
  }

  if (input.phone !== undefined) {
    const phone = sanitizeVCardSingleLine(input.phone);
    if (phone) {
      lines.push(`TEL;TYPE=CELL:${phone}`);
    }
  }

  if (input.organization) {
    lines.push(`ORG:${escapeVCardText(input.organization)}`);
  }
  if (input.note) {
    lines.push(`NOTE:${escapeVCardText(input.note)}`);
  }

  lines.push('END:VCARD');
  return { uid, vcard: finalizeContentLines(lines) };
}

export function buildCollectionItemUrl(collectionUrl: string, uid: string, extension: 'ics' | 'vcf'): string {
  const trimmed = String(collectionUrl ?? '').trim();
  if (!trimmed) {
    throw new Error('Invalid collection URL.');
  }
  if (extension !== 'ics' && extension !== 'vcf') {
    throw new Error('Invalid collection item extension.');
  }
  const base = trimmed.replace(/\/+$/, '');
  const item = `${encodeURIComponent(String(uid ?? ''))}.${extension}`;
  return base ? `${base}/${item}` : `/${item}`;
}
