import test from 'node:test';
import assert from 'node:assert/strict';
import ICAL from 'ical.js';
import {
  DAV_PROPFIND_COLLECTIONS,
  DAV_PROPFIND_HOME,
  DAV_PROPFIND_PRINCIPAL,
  buildCollectionItemUrl,
  buildVCard,
  buildVEventIcs,
  parseDavMultistatus,
  resolveDavUrl,
  validateDavUid,
} from './davHelpers.ts';
import { parseVCardContent } from './vcardParser.ts';

function assertCrlfAndOctetLimit(payload: string): string[] {
  assert.ok(payload.endsWith('\r\n'), 'payload must end with CRLF');
  assert.equal(/(^|[^\r])\n/.test(payload), false, 'payload must not contain bare LF');
  const lines = payload.slice(0, -2).split('\r\n');
  for (const line of lines) {
    assert.ok(Buffer.byteLength(line, 'utf8') <= 75, `line exceeds 75 octets: ${line}`);
  }
  return lines;
}

function unfoldContentLines(payload: string): string {
  return payload.replace(/\r\n[ \t]/g, '');
}

test('parseDavMultistatus: parses CalDAV PRINCIPAL response', () => {
  const xml = `<?xml version="1.0" encoding="utf-8"?>
<d:multistatus xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav" xmlns:card="urn:ietf:params:xml:ns:carddav">
  <d:response>
    <d:href>/principals/alice/</d:href>
    <d:propstat>
      <d:prop>
        <d:current-user-principal><d:href>/principals/alice/</d:href></d:current-user-principal>
        <c:calendar-home-set><d:href>/calendars/alice/</d:href></c:calendar-home-set>
        <card:addressbook-home-set><d:href>/addressbooks/alice/</d:href></card:addressbook-home-set>
      </d:prop>
      <d:status>HTTP/1.1 200 OK</d:status>
    </d:propstat>
  </d:response>
</d:multistatus>`;

  const items = parseDavMultistatus(xml);
  assert.equal(items.length, 1);
  assert.equal(items[0].href, '/principals/alice/');
  assert.equal(items[0].displayName, '');
  assert.equal(items[0].isCalendar, false);
  assert.equal(items[0].isAddressBook, false);
  assert.equal(items[0].currentUserPrincipalHref, '/principals/alice/');
  assert.equal(items[0].calendarHomeSetHref, '/calendars/alice/');
  assert.deepEqual(items[0].supportedComponents, []);
});

test('parseDavMultistatus: parses home calendars/addressbooks, decodes entities, supports components and ignores error propstat', () => {
  const xml = `<?xml version="1.0" encoding="utf-8"?>
<d:multistatus xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav" xmlns:card="urn:ietf:params:xml:ns:carddav">
  <d:response>
    <d:href>/calendars/alice/work%20cal/</d:href>
    <d:propstat>
      <d:prop>
        <d:displayname>Work &amp; Life &lt;2027&gt; &quot;Q1&quot; &apos;A&apos;</d:displayname>
        <d:resourcetype><d:collection/><c:calendar/></d:resourcetype>
        <c:supported-calendar-component-set>
          <c:comp name="VEVENT"/>
          <c:comp name="VTODO" />
        </c:supported-calendar-component-set>
        <c:calendar-home-set><d:href>/calendars/alice/</d:href></c:calendar-home-set>
        <d:current-user-principal><d:href>/principals/alice/</d:href></d:current-user-principal>
      </d:prop>
      <d:status>HTTP/1.1 200 OK</d:status>
    </d:propstat>
    <d:propstat>
      <d:prop>
        <d:displayname>Wrong &amp; error</d:displayname>
        <d:resourcetype><d:collection/><card:addressbook/></d:resourcetype>
        <c:supported-calendar-component-set><c:comp name="VJOURNAL"/></c:supported-calendar-component-set>
      </d:prop>
      <d:status>HTTP/1.1 404 Not Found</d:status>
    </d:propstat>
  </d:response>
  <d:response>
    <d:href>/addressbooks/alice/team/</d:href>
    <d:propstat>
      <d:prop>
        <d:displayname>Team &amp; Friends</d:displayname>
        <d:resourcetype><d:collection></d:collection><card:addressbook /></d:resourcetype>
      </d:prop>
      <d:status>HTTP/1.1 200 OK</d:status>
    </d:propstat>
  </d:response>
  <d:response>
    <d:href>/dav/plain/</d:href>
    <d:propstat>
      <d:prop>
        <d:displayname>Plain</d:displayname>
        <d:resourcetype><d:collection/></d:resourcetype>
      </d:prop>
      <d:status>HTTP/1.1 200 OK</d:status>
    </d:propstat>
  </d:response>
  <d:response>
    <d:href>/dav/only-error/</d:href>
    <d:propstat>
      <d:prop>
        <d:displayname>Should be ignored</d:displayname>
        <d:resourcetype><d:collection/><c:calendar/></d:resourcetype>
      </d:prop>
      <d:status>HTTP/1.1 404 Not Found</d:status>
    </d:propstat>
  </d:response>
</d:multistatus>`;

  const items = parseDavMultistatus(xml);
  assert.equal(items.length, 4);

  assert.deepEqual(items[0], {
    href: '/calendars/alice/work%20cal/',
    displayName: 'Work & Life <2027> "Q1" \'A\'',
    isCalendar: true,
    isAddressBook: false,
    calendarHomeSetHref: '/calendars/alice/',
    currentUserPrincipalHref: '/principals/alice/',
    supportedComponents: ['VEVENT', 'VTODO'],
  });

  assert.deepEqual(items[1], {
    href: '/addressbooks/alice/team/',
    displayName: 'Team & Friends',
    isCalendar: false,
    isAddressBook: true,
    supportedComponents: [],
  });

  assert.deepEqual(items[2], {
    href: '/dav/plain/',
    displayName: 'Plain',
    isCalendar: false,
    isAddressBook: false,
    supportedComponents: [],
  });

  assert.deepEqual(items[3], {
    href: '/dav/only-error/',
    displayName: '',
    isCalendar: false,
    isAddressBook: false,
    supportedComponents: [],
  });
});

test('parseDavMultistatus: parses CardDAV addressbook with uppercase namespace prefix', () => {
  const xml = `<?xml version="1.0" encoding="utf-8"?>
<D:multistatus xmlns:D="DAV:" xmlns:CARD="urn:ietf:params:xml:ns:carddav">
  <D:response>
    <D:href>/carddav/alice/contacts/</D:href>
    <D:propstat>
      <D:prop>
        <D:displayname>Alice&#39;s Contacts</D:displayname>
        <D:resourcetype><D:collection/><CARD:addressbook/></D:resourcetype>
        <CARD:supported-address-data />
      </D:prop>
      <D:status>HTTP/1.1 200 OK</D:status>
    </D:propstat>
  </D:response>
</D:multistatus>`;

  const items = parseDavMultistatus(xml);
  assert.equal(items.length, 1);
  assert.equal(items[0].href, '/carddav/alice/contacts/');
  assert.equal(items[0].displayName, 'Alice\'s Contacts');
  assert.equal(items[0].isAddressBook, true);
  assert.equal(items[0].isCalendar, false);
  assert.deepEqual(items[0].supportedComponents, []);
});

test('parseDavMultistatus: supports default namespace, arbitrary prefixes, numeric entities and component without content', () => {
  const xml = `<multistatus xmlns="DAV:" xmlns:cal="urn:ietf:params:xml:ns:caldav">
  <response>
    <href>/dav/cal/default/</href>
    <propstat>
      <prop>
        <displayname>Default &#38; &#x41; &apos;Cal&apos;</displayname>
        <resourcetype><collection/><cal:calendar></cal:calendar></resourcetype>
        <cal:supported-calendar-component-set><comp name="VEVENT"></comp></cal:supported-calendar-component-set>
      </prop>
      <status>HTTP/1.1 200 OK</status>
    </propstat>
  </response>
  <ns0:response xmlns:ns0="DAV:">
    <ns0:href>/dav/ns0-ab/</ns0:href>
    <ns0:propstat>
      <ns0:prop>
        <ns0:displayname>NS0 &amp; Book</ns0:displayname>
        <ns0:resourcetype><ns0:collection/><ns0:addressbook/></ns0:resourcetype>
      </ns0:prop>
      <ns0:status>HTTP/1.1 200 OK</ns0:status>
    </ns0:propstat>
  </ns0:response>
</multistatus>`;

  const items = parseDavMultistatus(xml);
  assert.equal(items.length, 2);
  assert.equal(items[0].href, '/dav/cal/default/');
  assert.equal(items[0].displayName, "Default & A 'Cal'");
  assert.equal(items[0].isCalendar, true);
  assert.equal(items[0].isAddressBook, false);
  assert.deepEqual(items[0].supportedComponents, ['VEVENT']);

  assert.equal(items[1].href, '/dav/ns0-ab/');
  assert.equal(items[1].displayName, 'NS0 & Book');
  assert.equal(items[1].isCalendar, false);
  assert.equal(items[1].isAddressBook, true);
});

test('parseDavMultistatus: returns empty array for empty or malformed XML', () => {
  assert.deepEqual(parseDavMultistatus(''), []);
  assert.deepEqual(parseDavMultistatus('   '), []);
  assert.deepEqual(parseDavMultistatus('not xml at all'), []);
  assert.deepEqual(parseDavMultistatus('<d:multistatus xmlns:d="DAV:"></d:multistatus>'), []);
  assert.deepEqual(
    parseDavMultistatus('<?xml version="1.0"?><d:multistatus xmlns:d="DAV:"><d:response><d:href>/cal/</d:href>'),
    []
  );
  assert.deepEqual(
    parseDavMultistatus(
      '<d:multistatus xmlns:d="DAV:"><d:response><d:propstat><d:prop><d:displayname>No href</d:displayname></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response></d:multistatus>'
    ),
    []
  );
});

test('DAV PROPFIND bodies request the right properties', () => {
  for (const body of [DAV_PROPFIND_PRINCIPAL, DAV_PROPFIND_HOME, DAV_PROPFIND_COLLECTIONS]) {
    assert.ok(body.startsWith('<?xml version="1.0" encoding="utf-8"?>'));
    assert.ok(body.includes('<d:propfind xmlns:d="DAV:"'));
    assert.ok(body.includes('<d:prop>'));
    assert.ok(body.includes('</d:propfind>'));
  }

  assert.ok(DAV_PROPFIND_PRINCIPAL.includes('<d:current-user-principal />'));
  assert.ok(DAV_PROPFIND_PRINCIPAL.includes('<c:calendar-home-set />'));
  assert.ok(DAV_PROPFIND_PRINCIPAL.includes('<card:addressbook-home-set />'));

  for (const body of [DAV_PROPFIND_HOME, DAV_PROPFIND_COLLECTIONS]) {
    assert.ok(body.includes('<d:displayname />'));
    assert.ok(body.includes('<d:resourcetype />'));
    assert.ok(body.includes('<c:supported-calendar-component-set />'));
    assert.ok(body.includes('<d:current-user-principal />'));
    assert.ok(body.includes('<c:calendar-home-set />'));
  }
});

test('resolveDavUrl: resolves relative, absolute, rooted, protocol-relative and hash-stripped URLs', () => {
  const base = 'https://cal.example.com/dav/';

  assert.equal(resolveDavUrl(base, 'calendars/alice/'), 'https://cal.example.com/dav/calendars/alice/');
  assert.equal(resolveDavUrl(base, '/principals/alice/'), 'https://cal.example.com/principals/alice/');
  assert.equal(
    resolveDavUrl(base, 'https://CAL.EXAMPLE.COM:443/cal/2027/#frag'),
    'https://cal.example.com/cal/2027/'
  );
  assert.equal(resolveDavUrl(base, '//dav.example.org/home/'), 'https://dav.example.org/home/');
  assert.equal(resolveDavUrl(base, 'cal/#section'), 'https://cal.example.com/dav/cal/');
  assert.equal(resolveDavUrl(base, 'work%20cal/'), 'https://cal.example.com/dav/work%20cal/');
  assert.equal(
    resolveDavUrl('  https://cal.example.com/dav/  ', '  /cal/  '),
    'https://cal.example.com/cal/'
  );
  assert.equal(
    resolveDavUrl('http://cal.example.com/dav/', '//other.example.com/cal/'),
    'http://other.example.com/cal/'
  );
});

test('resolveDavUrl: rejects invalid base, invalid href and non-http(s) URLs', () => {
  const message = { message: 'Invalid DAV URL.' };
  assert.throws(() => resolveDavUrl('not-a-url', '/cal/'), message);
  assert.throws(() => resolveDavUrl('', '/cal/'), message);
  assert.throws(() => resolveDavUrl('ftp://example.com/dav/', '/cal/'), message);
  assert.throws(() => resolveDavUrl('https://cal.example.com/dav/', ''), message);
  assert.throws(() => resolveDavUrl('https://cal.example.com/dav/', '   '), message);
  assert.throws(() => resolveDavUrl('https://cal.example.com/dav/', 'ftp://example.com/cal.ics'), message);
  assert.throws(() => resolveDavUrl('https://cal.example.com/dav/', 'javascript:alert(1)'), message);
  assert.throws(() => resolveDavUrl('https://cal.example.com/dav/', '//'), message);
});

test('buildVEventIcs: builds RFC 5545 event with UTC dates, escaped text, deterministic DTSTAMP and kept UID', () => {
  const summary = 'Meet, plan; review\nNext';
  const description = 'Agenda: A, B; C\nSecond line';
  const location = 'Room 1, Floor 2; North';
  const nowMs = Date.UTC(2027, 0, 1, 0, 0, 0);

  const result = buildVEventIcs(
    {
      uid: 'evt-001@example.com',
      summary,
      description,
      location,
      start: '2027-03-15T10:00:00+02:00',
      end: '2027-03-15T11:30:00+02:00',
    },
    nowMs
  );

  assert.equal(result.uid, 'evt-001@example.com');
  assert.equal(validateDavUid(result.uid), true);
  assertCrlfAndOctetLimit(result.ics);

  const unfolded = unfoldContentLines(result.ics);
  assert.ok(unfolded.startsWith('BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//OmniMail//CalDAV Client//EN\r\nCALSCALE:GREGORIAN\r\nBEGIN:VEVENT\r\n'));
  assert.ok(unfolded.includes('UID:evt-001@example.com\r\n'));
  assert.ok(unfolded.includes('DTSTAMP:20270101T000000Z\r\n'));
  assert.ok(unfolded.includes('DTSTART:20270315T080000Z\r\n'));
  assert.ok(unfolded.includes('DTEND:20270315T093000Z\r\n'));
  assert.ok(unfolded.includes('SUMMARY:Meet\\, plan\\; review\\nNext\r\n'));
  assert.ok(unfolded.includes('DESCRIPTION:Agenda: A\\, B\\; C\\nSecond line\r\n'));
  assert.ok(unfolded.includes('LOCATION:Room 1\\, Floor 2\\; North\r\n'));
  assert.ok(unfolded.endsWith('END:VEVENT\r\nEND:VCALENDAR\r\n'));

  const calendar = new ICAL.Component(ICAL.parse(result.ics));
  assert.equal(calendar.name, 'vcalendar');
  const vevent = calendar.getFirstSubcomponent('vevent');
  assert.ok(vevent);
  const event = new ICAL.Event(vevent);
  assert.equal(event.uid, 'evt-001@example.com');
  assert.equal(event.summary, summary);
  assert.equal(event.description, description);
  assert.equal(event.location, location);
  assert.equal(event.startDate.toJSDate().toISOString(), '2027-03-15T08:00:00.000Z');
  assert.equal(event.endDate.toJSDate().toISOString(), '2027-03-15T09:30:00.000Z');
});

test('buildVEventIcs: folds long UTF-8 summary at 75 octets and roundtrips via ical.js', () => {
  const summary = `Очень длинное название встречи, ${'abcdefghij'.repeat(10)}; финал\nвторая строка`;
  const result = buildVEventIcs(
    {
      uid: 'long-summary-event',
      summary,
      start: '2027-03-15T10:00:00Z',
      end: '2027-03-15T11:00:00Z',
    },
    Date.UTC(2027, 2, 15, 9, 0, 0)
  );

  const lines = assertCrlfAndOctetLimit(result.ics);
  assert.ok(result.ics.includes('\r\n '));
  assert.ok(lines.some((line) => line.startsWith(' ')));
  assert.ok(!lines.some((line) => line.startsWith('  ')));

  const calendar = new ICAL.Component(ICAL.parse(result.ics));
  const vevent = calendar.getFirstSubcomponent('vevent');
  assert.ok(vevent);
  const event = new ICAL.Event(vevent);
  assert.equal(event.summary, summary);
});

test('buildVEventIcs: formats all-day events with DATE values and exclusive end date', () => {
  const result = buildVEventIcs(
    {
      uid: 'all-day-1',
      summary: 'Holiday',
      start: '2027-05-01',
      end: '2027-05-03',
      allDay: true,
    },
    Date.UTC(2027, 4, 1, 0, 0, 0)
  );

  assertCrlfAndOctetLimit(result.ics);
  assert.ok(result.ics.includes('DTSTART;VALUE=DATE:20270501\r\n'));
  assert.ok(result.ics.includes('DTEND;VALUE=DATE:20270503\r\n'));
  assert.equal(/DTSTART[^\r]*T\d{6}Z/.test(result.ics), false);

  const calendar = new ICAL.Component(ICAL.parse(result.ics));
  const vevent = calendar.getFirstSubcomponent('vevent');
  assert.ok(vevent);
  const event = new ICAL.Event(vevent);
  assert.equal(event.startDate.isDate, true);
  assert.equal(event.startDate.year, 2027);
  assert.equal(event.startDate.month, 5);
  assert.equal(event.startDate.day, 1);
  assert.equal(event.endDate.isDate, true);
  assert.equal(event.endDate.year, 2027);
  assert.equal(event.endDate.month, 5);
  assert.equal(event.endDate.day, 3);

  const fromDatetimes = buildVEventIcs(
    {
      summary: 'All day from datetimes',
      start: '2027-05-01T23:00:00Z',
      end: '2027-05-02T01:00:00Z',
      allDay: true,
    },
    0
  );
  assert.ok(fromDatetimes.ics.includes('DTSTART;VALUE=DATE:20270501\r\n'));
  assert.ok(fromDatetimes.ics.includes('DTEND;VALUE=DATE:20270502\r\n'));
});

test('buildVEventIcs: rejects invalid dates, non-increasing ranges and invalid supplied UIDs', () => {
  const invalidDate = { message: 'Invalid event start/end date.' };

  assert.throws(
    () => buildVEventIcs({ summary: 'Bad start', start: 'not-a-date', end: '2027-03-15T11:00:00Z' }),
    invalidDate
  );
  assert.throws(
    () => buildVEventIcs({ summary: 'Bad end', start: '2027-03-15T10:00:00Z', end: '' }),
    invalidDate
  );
  assert.throws(
    () =>
      buildVEventIcs({
        summary: 'End before start',
        start: '2027-03-15T10:00:00Z',
        end: '2027-03-15T09:00:00Z',
      }),
    invalidDate
  );
  assert.throws(
    () =>
      buildVEventIcs({
        summary: 'Zero duration',
        start: '2027-03-15T10:00:00Z',
        end: '2027-03-15T10:00:00Z',
      }),
    invalidDate
  );
  assert.throws(
    () =>
      buildVEventIcs({
        summary: 'All-day same day',
        start: '2027-05-01',
        end: '2027-05-01',
        allDay: true,
      }),
    invalidDate
  );
  assert.throws(
    () =>
      buildVEventIcs({
        summary: 'All-day same date with later time',
        start: '2027-05-01T01:00:00Z',
        end: '2027-05-01T02:00:00Z',
        allDay: true,
      }),
    invalidDate
  );
  assert.throws(
    () =>
      buildVEventIcs({
        uid: '../escape',
        summary: 'Bad UID',
        start: '2027-03-15T10:00:00Z',
        end: '2027-03-15T11:00:00Z',
      }),
    { message: 'Invalid event UID.' }
  );
});

test('buildVEventIcs: generates valid unique UIDs when omitted and uses current time for DTSTAMP by default', () => {
  const first = buildVEventIcs({
    summary: 'Generated UID A',
    start: '2027-03-15T10:00:00Z',
    end: '2027-03-15T11:00:00Z',
  });
  const second = buildVEventIcs({
    summary: 'Generated UID B',
    start: '2027-03-15T10:00:00Z',
    end: '2027-03-15T11:00:00Z',
  });

  assert.equal(validateDavUid(first.uid), true);
  assert.equal(validateDavUid(second.uid), true);
  assert.notEqual(first.uid, second.uid);
  assert.ok(first.ics.includes(`UID:${first.uid}\r\n`));
  assert.match(first.ics, /DTSTAMP:\d{8}T\d{6}Z\r\n/);
});

test('buildVCard: builds vCard 3.0 with escaped/folded fields and roundtrips via parseVCardContent', () => {
  const organization = `Очень длинная организация ${'abcdefghij'.repeat(8)}`;
  const note = 'Первая строка\nВторая строка, с запятой; и точкой с запятой';

  const result = buildVCard(
    {
      uid: 'contact-1@example.com',
      fullName: 'Иван Петров, Jr.',
      email: 'Ivan@Example.com',
      phone: '+7 (999) 123-45-67',
      organization,
      note,
    },
    Date.UTC(2027, 0, 1, 0, 0, 0)
  );

  assert.equal(result.uid, 'contact-1@example.com');
  assert.equal(validateDavUid(result.uid), true);

  const lines = assertCrlfAndOctetLimit(result.vcard);
  assert.ok(lines.length >= 6);
  assert.ok(result.vcard.startsWith('BEGIN:VCARD\r\nVERSION:3.0\r\n'));
  assert.ok(result.vcard.includes(`UID:contact-1@example.com\r\n`));
  assert.ok(result.vcard.includes('FN:Иван Петров\\, Jr.\r\n'));
  assert.ok(result.vcard.includes('EMAIL;TYPE=INTERNET:Ivan@Example.com\r\n'));
  assert.ok(result.vcard.includes('TEL;TYPE=CELL:+7 (999) 123-45-67\r\n'));
  assert.ok(result.vcard.includes('\r\n '));
  assert.ok(result.vcard.endsWith('END:VCARD\r\n'));

  const unfolded = unfoldContentLines(result.vcard);
  assert.ok(unfolded.includes(`ORG:${organization}\r\n`));
  assert.ok(
    unfolded.includes('NOTE:Первая строка\\nВторая строка\\, с запятой\\; и точкой с запятой\r\n')
  );

  const contacts = parseVCardContent(result.vcard);
  assert.equal(contacts.length, 1);
  assert.equal(contacts[0].id, 'contact-1@example.com');
  assert.equal(contacts[0].name, 'Иван Петров, Jr.');
  assert.equal(contacts[0].email, 'ivan@example.com');
  assert.equal(contacts[0].phone, '+7 (999) 123-45-67');
  assert.equal(contacts[0].organization, organization);
  assert.equal(contacts[0].notes, note);
});

test('buildVCard: validates email addresses and rejects CRLF injection', () => {
  const message = { message: 'Invalid email address.' };

  assert.throws(() => buildVCard({ fullName: 'Alice', email: 'not-an-email' }), message);
  assert.throws(() => buildVCard({ fullName: 'Alice', email: 'alice@example.com\r\nBcc: evil@example.com' }), message);
  assert.throws(() => buildVCard({ fullName: 'Alice', email: 'alice@example.com\nBcc: evil@example.com' }), message);
  assert.throws(() => buildVCard({ fullName: 'Alice', email: '   ' }), message);
  assert.throws(() => buildVCard({ fullName: 'Alice', email: 'a@@example.com' }), message);
});

test('buildVCard: escapes text fields and sanitizes single-line fields against injection', () => {
  const result = buildVCard({
    fullName: 'Alice\r\nBcc: evil@example.com',
    phone: '+1 555\r\nX-Injected: yes',
    organization: 'ACME\r\nInjected: yes',
    note: 'line1\r\nline2, semi; slash\\',
  });

  assertCrlfAndOctetLimit(result.vcard);
  assert.equal(result.vcard.includes('\r\nBcc:'), false);
  assert.equal(result.vcard.includes('\r\nX-Injected:'), false);
  assert.equal(result.vcard.includes('\r\nInjected:'), false);
  assert.ok(result.vcard.includes('FN:Alice\\nBcc: evil@example.com\r\n'));
  assert.ok(result.vcard.includes('TEL;TYPE=CELL:+1 555 X-Injected: yes\r\n'));
  assert.ok(result.vcard.includes('ORG:ACME\\nInjected: yes\r\n'));

  const unfolded = unfoldContentLines(result.vcard);
  assert.ok(unfolded.includes('NOTE:line1\\nline2\\, semi\\; slash\\\\\r\n'));
  assert.equal(result.vcard.includes('EMAIL:'), false);
});

test('buildVCard: generates valid unique UIDs when omitted and rejects invalid supplied UIDs', () => {
  const first = buildVCard({ fullName: 'Bob' });
  const second = buildVCard({ fullName: 'Bob' });

  assert.equal(validateDavUid(first.uid), true);
  assert.equal(validateDavUid(second.uid), true);
  assert.notEqual(first.uid, second.uid);
  assert.ok(first.vcard.includes(`UID:${first.uid}\r\n`));
  assert.throws(() => buildVCard({ uid: 'bad/uid', fullName: 'Bob' }), {
    message: 'Invalid contact UID.',
  });
});

test('buildCollectionItemUrl: encodes spaces and Cyrillic, handles trailing slashes and extensions', () => {
  const encodedUid = encodeURIComponent('event 42 привет');
  assert.equal(encodedUid, 'event%2042%20%D0%BF%D1%80%D0%B8%D0%B2%D0%B5%D1%82');

  assert.equal(
    buildCollectionItemUrl('https://cal.example.com/dav/alice/cal/', 'event 42 привет', 'ics'),
    `https://cal.example.com/dav/alice/cal/${encodedUid}.ics`
  );
  assert.equal(
    buildCollectionItemUrl('https://cal.example.com/dav/alice/cal', 'event 42 привет', 'ics'),
    `https://cal.example.com/dav/alice/cal/${encodedUid}.ics`
  );
  assert.equal(
    buildCollectionItemUrl('https://cal.example.com/dav/alice/cal///', 'event 42 привет', 'ics'),
    `https://cal.example.com/dav/alice/cal/${encodedUid}.ics`
  );
  assert.equal(
    buildCollectionItemUrl('https://cal.example.com/dav/alice/cal/', 'event 42 привет', 'vcf'),
    `https://cal.example.com/dav/alice/cal/${encodedUid}.vcf`
  );
  assert.equal(
    buildCollectionItemUrl('https://cal.example.com/dav/alice/cal/', 'user@example.com', 'vcf'),
    'https://cal.example.com/dav/alice/cal/user%40example.com.vcf'
  );
  assert.throws(() => buildCollectionItemUrl('   ', 'event-1', 'ics'), {
    message: 'Invalid collection URL.',
  });
});

test('validateDavUid: enforces allowed characters, length and path safety', () => {
  assert.equal(validateDavUid('event-123_abc.def@example.com'), true);
  assert.equal(validateDavUid('a'), true);
  assert.equal(validateDavUid('a'.repeat(128)), true);
  assert.equal(validateDavUid(''), false);
  assert.equal(validateDavUid('a'.repeat(129)), false);
  assert.equal(validateDavUid('.hidden'), false);
  assert.equal(validateDavUid('..'), false);
  assert.equal(validateDavUid('a..b'), false);
  assert.equal(validateDavUid('../escape'), false);
  assert.equal(validateDavUid('a/b'), false);
  assert.equal(validateDavUid('a\\b'), false);
  assert.equal(validateDavUid('has space'), false);
  assert.equal(validateDavUid('привет'), false);
  assert.equal(validateDavUid('line\nbreak'), false);
});
