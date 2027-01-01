import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import PostalMime from 'postal-mime';
import {
  buildRawMime,
  encodeHeaderWord,
  sanitizeHeaderValue,
  toGmailBase64Url,
} from './rawMime.ts';
import { extractInlineImages } from './inlineImages.ts';

const PNG_1X1_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=';
const PNG_1X1_BYTES = Buffer.from(PNG_1X1_BASE64, 'base64');
const PNG_CID = `${createHash('sha256').update(PNG_1X1_BYTES).digest('hex').slice(0, 16)}@omnimail.local`;

function contentToBuffer(content: ArrayBuffer | Uint8Array | string): Buffer {
  if (typeof content === 'string') return Buffer.from(content, 'utf8');
  if (content instanceof Uint8Array) return Buffer.from(content);
  return Buffer.from(new Uint8Array(content));
}

test('sanitizeHeaderValue strips CR/LF and control characters', () => {
  assert.equal(sanitizeHeaderValue('Hello\r\nBcc: evil@example.com\0\t'), 'HelloBcc: evil@example.com');
  assert.equal(sanitizeHeaderValue('  padded  '), 'padded');
  assert.equal(sanitizeHeaderValue('line1\nline2\rline3'), 'line1line2line3');
});

test('encodeHeaderWord encodes non-ASCII as RFC 2047 base64 words and leaves ASCII plain', async () => {
  assert.equal(encodeHeaderWord('Hello world'), 'Hello world');
  const encoded = encodeHeaderWord('Привет, мир!');
  assert.equal(encoded.startsWith('=?UTF-8?B?'), true);
  assert.equal(encoded.endsWith('?='), true);
  assert.equal(Buffer.from(encoded.slice('=?UTF-8?B?'.length, -2), 'base64').toString('utf8'), 'Привет, мир!');

  const long = 'Привет '.repeat(20).trim();
  const folded = encodeHeaderWord(long);
  const words = folded.match(/=\?UTF-8\?B\?[^?]+\?=/g) ?? [];
  assert.equal(words.length > 1, true);
  for (const word of words) assert.equal(word.length <= 75, true);
  assert.equal(
    words.map((word) => Buffer.from(word.slice('=?UTF-8?B?'.length, -2), 'base64').toString('utf8')).join(''),
    long
  );

  const raw = buildRawMime({
    from: 'alice@example.com',
    to: ['bob@example.com'],
    subject: long,
    text: 'Body',
    date: new Date('2026-12-29T12:00:00Z'),
  });
  const parsed = await PostalMime.parse(raw);
  assert.equal(parsed.subject, long);
});

test('buildRawMime: builds a plain text RFC 5322 message with CRLF and base64 body', async () => {
  const text =
    'Hello Bob,\r\nPlain text body with symbols & <tags> and enough characters to wrap across multiple base64 lines cleanly.\r\nSecond paragraph: 0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ.';
  const raw = buildRawMime({
    from: 'Alice <alice@example.com>',
    to: ['bob@example.com'],
    cc: ['carol@example.com'],
    subject: 'Quarterly report',
    text,
    date: new Date('2026-12-29T12:00:00Z'),
    messageId: 'msg-1@omnimail.local',
  });

  assert.equal(raw.endsWith('\r\n'), true);
  assert.equal(raw.replace(/\r\n/g, '').includes('\n'), false);
  assert.equal(raw.replace(/\r\n/g, '').includes('\r'), false);
  assert.equal(raw.includes('From: Alice <alice@example.com>\r\n'), true);
  assert.equal(raw.includes('To: bob@example.com\r\n'), true);
  assert.equal(raw.includes('Cc: carol@example.com\r\n'), true);
  assert.equal(raw.split('\r\n').some((line) => /^Bcc:/i.test(line)), false);
  assert.equal(raw.includes('Subject: Quarterly report\r\n'), true);
  assert.equal(raw.includes('Date: Tue, 29 Dec 2026 12:00:00 GMT\r\n'), true);
  assert.equal(raw.includes('Message-ID: <msg-1@omnimail.local>\r\n'), true);
  assert.equal(raw.includes('MIME-Version: 1.0\r\n'), true);
  assert.equal(raw.includes('Content-Type: text/plain; charset=utf-8\r\n'), true);
  assert.equal(raw.includes('Content-Transfer-Encoding: base64\r\n'), true);
  assert.equal(raw.includes('multipart/'), false);

  const body = raw.split('\r\n\r\n')[1].trimEnd();
  const lines = body.split('\r\n');
  assert.equal(lines.length > 1, true);
  for (const line of lines) {
    assert.equal(line.length <= 76, true);
    assert.match(line, /^[A-Za-z0-9+/=]+$/);
  }
  assert.equal(Buffer.from(lines.join(''), 'base64').toString('utf8'), text);

  const parsed = await PostalMime.parse(raw);
  assert.equal(parsed.from?.address, 'alice@example.com');
  assert.equal(parsed.to?.[0]?.address, 'bob@example.com');
  assert.equal(parsed.cc?.[0]?.address, 'carol@example.com');
  assert.equal(parsed.subject, 'Quarterly report');
  assert.equal(parsed.text, text.replace(/\r\n/g, '\n'));
  assert.equal(parsed.attachments.length, 0);
});

test('buildRawMime: generates a Message-ID and omits empty Cc/Bcc when not provided', () => {
  const raw = buildRawMime({
    from: 'alice@example.com',
    to: ['bob@example.com'],
    subject: 'No extras',
    text: 'Body only',
    date: new Date('2026-12-29T12:00:00Z'),
  });
  const messageIdLine = raw.split('\r\n').find((line) => line.startsWith('Message-ID: '));
  assert.ok(messageIdLine);
  assert.match(messageIdLine, /^Message-ID: <[0-9a-f-]+@omnimail\.local>$/);
  assert.equal(raw.split('\r\n').some((line) => /^Cc:/i.test(line)), false);
  assert.equal(raw.split('\r\n').some((line) => /^Bcc:/i.test(line)), false);
});

test('buildRawMime: html + text uses multipart/alternative and round-trips Cyrillic content', async () => {
  const text = 'Привет, это текстовая версия.';
  const html = '<p>Привет, <b>мир</b>!</p>';
  const raw = buildRawMime({
    from: 'alice@example.com',
    to: ['bob@example.com'],
    subject: 'Привет, мир!',
    text,
    html,
    date: new Date('2026-12-29T12:00:00Z'),
  });

  assert.equal(raw.includes('Content-Type: multipart/alternative; boundary="----=_omnimail_'), true);
  assert.equal(raw.includes('Subject: =?UTF-8?B?'), true);
  assert.equal(raw.indexOf('Content-Type: text/plain; charset=utf-8') < raw.indexOf('Content-Type: text/html; charset=utf-8'), true);

  const parsed = await PostalMime.parse(raw);
  assert.equal(parsed.subject, 'Привет, мир!');
  assert.equal(parsed.text, text);
  assert.equal(parsed.html, html);
});

test('buildRawMime: html-only uses a single text/html entity', async () => {
  const html = '<p>Only HTML</p>';
  const raw = buildRawMime({
    from: 'alice@example.com',
    to: ['bob@example.com'],
    subject: 'HTML only',
    html,
    date: new Date('2026-12-29T12:00:00Z'),
  });

  assert.equal(raw.includes('multipart/'), false);
  assert.equal(raw.includes('Content-Type: text/html; charset=utf-8\r\n'), true);
  const parsed = await PostalMime.parse(raw);
  assert.equal(parsed.html, html);
});

test('buildRawMime: empty text and html still produce a valid empty text/plain entity', async () => {
  const raw = buildRawMime({
    from: 'alice@example.com',
    to: ['bob@example.com'],
    subject: 'Empty',
    date: new Date('2026-12-29T12:00:00Z'),
  });

  assert.equal(raw.endsWith('\r\n'), true);
  assert.equal(raw.includes('Content-Type: text/plain; charset=utf-8\r\n'), true);
  assert.equal(raw.includes('multipart/'), false);
  const parsed = await PostalMime.parse(raw);
  assert.equal(parsed.subject, 'Empty');
  assert.equal((parsed.text ?? '').trim(), '');
});

test('buildRawMime: regular attachment uses multipart/mixed and parses back with exact bytes', async () => {
  const pdfBytes = Buffer.from('%PDF-1.4\nreport bytes \x00\x01\x02', 'latin1');
  const pdfBase64 = pdfBytes.toString('base64');
  const text = 'See attached report.';
  const raw = buildRawMime({
    from: 'alice@example.com',
    to: ['bob@example.com'],
    subject: 'Report attached',
    text,
    attachments: [{ filename: 'report.pdf', contentType: 'application/pdf', contentBase64: pdfBase64 }],
    date: new Date('2026-12-29T12:00:00Z'),
  });

  assert.equal(raw.includes('Content-Type: multipart/mixed; boundary="----=_omnimail_'), true);
  assert.equal(raw.includes('Content-Type: application/pdf; name="report.pdf"'), true);
  assert.equal(raw.includes('Content-Disposition: attachment; filename="report.pdf"'), true);
  assert.equal(raw.includes('Content-Transfer-Encoding: base64'), true);

  const attachmentSection = raw.slice(raw.indexOf('Content-Type: application/pdf'));
  const attachmentLines = attachmentSection.split('\r\n\r\n')[1].split('\r\n--')[0].split('\r\n');
  for (const line of attachmentLines) assert.equal(line.length <= 76, true);

  const parsed = await PostalMime.parse(raw);
  assert.equal(parsed.text, text);
  assert.equal(parsed.attachments.length, 1);
  const attachment = parsed.attachments[0];
  assert.equal(attachment.filename, 'report.pdf');
  assert.equal(attachment.mimeType, 'application/pdf');
  assert.equal(attachment.disposition, 'attachment');
  assert.deepEqual(contentToBuffer(attachment.content), pdfBytes);
});

test('buildRawMime: non-ASCII filename uses RFC 2231 and default content type falls back', async () => {
  const bytes = Buffer.from('data');
  const raw = buildRawMime({
    from: 'alice@example.com',
    to: ['bob@example.com'],
    subject: 'Filename',
    text: 'Body',
    attachments: [
      { filename: 'отчёт.pdf', contentType: 'application/pdf', contentBase64: bytes.toString('base64') },
      { filename: '', contentType: '', contentBase64: bytes.toString('base64') },
    ],
    date: new Date('2026-12-29T12:00:00Z'),
  });

  assert.equal(raw.includes("filename*=UTF-8''"), true);
  assert.equal(raw.includes('Content-Type: application/octet-stream; name="attachment"'), true);
  assert.equal(raw.includes('Content-Disposition: attachment; filename="attachment"'), true);

  const parsed = await PostalMime.parse(raw);
  assert.equal(parsed.attachments.length, 2);
  assert.equal(parsed.attachments[0].filename, 'отчёт.pdf');
  assert.equal(parsed.attachments[0].mimeType, 'application/pdf');
  assert.equal(parsed.attachments[1].filename, 'attachment');
  assert.equal(parsed.attachments[1].mimeType, 'application/octet-stream');
});

test('buildRawMime: inline cid image lives in multipart/related and is not duplicated in outer mixed', async () => {
  const pdfBytes = Buffer.from('%PDF-1.4 report');
  const html = '<p>Logo: <img src="cid:pixel-1@omnimail.local" alt="logo"></p>';
  const text = 'Logo attached inline.';
  const raw = buildRawMime({
    from: 'alice@example.com',
    to: ['bob@example.com'],
    subject: 'Inline',
    text,
    html,
    attachments: [
      {
        filename: 'pixel.png',
        contentType: 'image/png',
        contentBase64: PNG_1X1_BASE64,
        cid: 'pixel-1@omnimail.local',
        inline: true,
      },
      {
        filename: 'report.pdf',
        contentType: 'application/pdf',
        contentBase64: pdfBytes.toString('base64'),
      },
    ],
    date: new Date('2026-12-29T12:00:00Z'),
  });

  assert.equal(raw.includes('multipart/mixed'), true);
  assert.equal(raw.includes('multipart/alternative'), true);
  assert.equal(raw.includes('multipart/related'), true);
  assert.equal(raw.includes('Content-ID: <pixel-1@omnimail.local>'), true);
  assert.equal(raw.includes('Content-Disposition: inline; filename="pixel.png"'), true);
  assert.equal(raw.indexOf('multipart/alternative') < raw.indexOf('multipart/related'), true);

  const parsed = await PostalMime.parse(raw);
  assert.equal(parsed.html, html);
  assert.equal(parsed.text, text);
  assert.equal(parsed.attachments.length, 2);

  const inlineImage = parsed.attachments.find((att) => att.filename === 'pixel.png');
  assert.ok(inlineImage);
  assert.equal(inlineImage.mimeType, 'image/png');
  assert.equal(inlineImage.disposition, 'inline');
  assert.equal(inlineImage.related, true);
  assert.equal(inlineImage.contentId?.includes('pixel-1@omnimail.local'), true);
  assert.deepEqual(contentToBuffer(inlineImage.content), PNG_1X1_BYTES);
  assert.equal(parsed.attachments.filter((att) => att.filename === 'pixel.png').length, 1);

  const regular = parsed.attachments.find((att) => att.filename === 'report.pdf');
  assert.ok(regular);
  assert.equal(regular.mimeType, 'application/pdf');
  assert.equal(regular.disposition, 'attachment');
  assert.equal(regular.related, undefined);
  assert.deepEqual(contentToBuffer(regular.content), pdfBytes);
});

test('buildRawMime: html + inline image without text puts html and inline image directly in multipart/related', async () => {
  const html = '<p><img src="cid:pixel-1@omnimail.local"></p>';
  const raw = buildRawMime({
    from: 'alice@example.com',
    to: ['bob@example.com'],
    subject: 'Inline only',
    html,
    attachments: [
      {
        filename: 'pixel.png',
        contentType: 'image/png',
        contentBase64: PNG_1X1_BASE64,
        cid: 'pixel-1@omnimail.local',
      },
    ],
    date: new Date('2026-12-29T12:00:00Z'),
  });

  assert.equal(raw.includes('Content-Type: multipart/related; boundary="----=_omnimail_'), true);
  assert.equal(raw.includes('multipart/alternative'), false);
  assert.equal(raw.includes('multipart/mixed'), false);
  assert.equal(raw.includes('Content-ID: <pixel-1@omnimail.local>'), true);

  const parsed = await PostalMime.parse(raw);
  assert.equal(parsed.html, html);
  assert.equal(parsed.attachments.length, 1);
  assert.equal(parsed.attachments[0].filename, 'pixel.png');
  assert.equal(parsed.attachments[0].related, true);
  assert.deepEqual(contentToBuffer(parsed.attachments[0].content), PNG_1X1_BYTES);
});

test('buildRawMime: header injection attempts are neutralized in subject and filename', async () => {
  const raw = buildRawMime({
    from: 'alice@example.com',
    to: ['bob@example.com'],
    subject: 'Hello\r\nBcc: evil@example.com\r\nX-Injected: yes',
    text: 'Body',
    attachments: [
      {
        filename: 'bad/"report"\r\nBcc: evil@example.com.pdf',
        contentType: 'application/pdf',
        contentBase64: Buffer.from('%PDF-1.4').toString('base64'),
      },
      {
        filename: '../../"\r\n',
        contentType: '',
        contentBase64: Buffer.from('fallback').toString('base64'),
      },
      {
        filename: '../../../secret\\report.pdf',
        contentType: 'application/pdf',
        contentBase64: Buffer.from('traversal').toString('base64'),
      },
    ],
    date: new Date('2026-12-29T12:00:00Z'),
  });

  const headerLines = raw.slice(0, raw.indexOf('\r\n\r\n')).split('\r\n');
  assert.equal(headerLines.some((line) => /^bcc:/i.test(line)), false);
  assert.equal(headerLines.some((line) => /^x-injected:/i.test(line)), false);
  assert.equal(raw.includes('\r\nBcc: evil@example.com'), false);
  assert.equal(raw.includes('\nBcc: evil@example.com'), false);

  const subjectLine = headerLines.find((line) => line.startsWith('Subject: '));
  assert.ok(subjectLine);
  assert.equal(subjectLine.includes('\r'), false);
  assert.equal(subjectLine.includes('\n'), false);
  assert.equal(subjectLine.includes('Hello'), true);

  const dispositionLine = raw.split('\r\n').find((line) => line.startsWith('Content-Disposition: attachment; filename="bad'));
  assert.ok(dispositionLine);
  const filenameMatch = /filename="([^"]*)"/.exec(dispositionLine);
  assert.ok(filenameMatch);
  const sanitizedFilename = filenameMatch[1];
  assert.equal(sanitizedFilename.includes('"'), false);
  assert.equal(sanitizedFilename.includes('/'), false);
  assert.equal(sanitizedFilename.includes('\\'), false);
  assert.equal(sanitizedFilename.includes('\r'), false);
  assert.equal(sanitizedFilename.includes('\n'), false);
  assert.equal(raw.includes('filename="attachment"'), true);

  const parsed = await PostalMime.parse(raw);
  assert.equal(parsed.headers.some((header) => header.key === 'bcc'), false);
  assert.equal(parsed.headers.some((header) => header.key === 'x-injected'), false);
  assert.equal(parsed.attachments.length, 3);
  assert.equal(parsed.attachments[0].filename, sanitizedFilename);
  assert.equal(parsed.attachments[1].filename, 'attachment');
  const traversalName = parsed.attachments[2].filename ?? '';
  assert.equal(traversalName.includes('..'), false);
  assert.equal(traversalName.includes('/'), false);
  assert.equal(traversalName.includes('\\'), false);
  assert.equal(traversalName.includes('secretreport.pdf'), true);
});

test('toGmailBase64Url produces URL-safe unpadded base64 that round-trips', () => {
  const raw = buildRawMime({
    from: 'alice@example.com',
    to: ['bob@example.com'],
    subject: 'Gmail raw',
    text: 'Hello ??? >>> world',
    date: new Date('2026-12-29T12:00:00Z'),
  });
  const encoded = toGmailBase64Url(raw);
  assert.equal(encoded.includes('+'), false);
  assert.equal(encoded.includes('/'), false);
  assert.equal(encoded.includes('='), false);
  assert.equal(Buffer.from(encoded, 'base64url').toString('utf8'), raw);

  const direct = toGmailBase64Url('???>>>');
  assert.equal(direct, 'Pz8_Pj4-');
  assert.equal(Buffer.from(direct, 'base64url').toString('utf8'), '???>>>');
});

test('inlineImages: extracts base64 png data URLs, replaces src with cid and deduplicates', async () => {
  const html = `<div>Hello</div><img alt="Pixel" src="data:image/png;base64,${PNG_1X1_BASE64}" width="1"><img src='data:image/png;base64,${PNG_1X1_BASE64}' />`;
  const result = await extractInlineImages(html);

  assert.equal(result.images.length, 1);
  assert.deepEqual(result.images[0], {
    cid: PNG_CID,
    filename: 'inline-1.png',
    contentType: 'image/png',
    contentBase64: PNG_1X1_BASE64,
  });
  assert.equal(
    result.html,
    `<div>Hello</div><img alt="Pixel" src="cid:${PNG_CID}" width="1"><img src='cid:${PNG_CID}' />`
  );
});

test('inlineImages: handles uppercase tags/attrs, single quotes, attribute order and jpeg/gif/webp normalization', async () => {
  const jpgBytes = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
  const gifBytes = Buffer.from('GIF89a');
  const webpBytes = Buffer.from('RIFFxxxxWEBP');
  const jpgBase64 = jpgBytes.toString('base64');
  const gifBase64 = gifBytes.toString('base64');
  const webpBase64 = webpBytes.toString('base64');
  const jpgCid = `${createHash('sha256').update(jpgBytes).digest('hex').slice(0, 16)}@omnimail.local`;
  const html = `<IMG ALT="x" SRC="data:image/jpg;base64,${jpgBase64}"><img data-extra="src=ignored" src = 'data:image/gif;base64,${gifBase64}'><img src="data:image/webp;base64,${webpBase64}">`;
  const result = await extractInlineImages(html);

  assert.equal(result.images.length, 3);
  assert.deepEqual(result.images[0], {
    cid: jpgCid,
    filename: 'inline-1.jpg',
    contentType: 'image/jpeg',
    contentBase64: jpgBase64,
  });
  assert.equal(result.images[1].filename, 'inline-2.gif');
  assert.equal(result.images[1].contentType, 'image/gif');
  assert.equal(result.images[1].contentBase64, gifBase64);
  assert.equal(result.images[2].filename, 'inline-3.webp');
  assert.equal(result.images[2].contentType, 'image/webp');
  assert.equal(result.images[2].contentBase64, webpBase64);

  assert.equal(result.html.includes(`<IMG ALT="x" SRC="cid:${jpgCid}">`), true);
  assert.equal(result.html.includes(`<img data-extra="src=ignored" src = 'cid:${result.images[1].cid}'>`), true);
  assert.equal(result.html.includes(`<img src="cid:${result.images[2].cid}">`), true);
});

test('inlineImages: leaves disallowed svg data URLs and malformed or empty base64 unchanged', async () => {
  const svgBase64 = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>').toString('base64');
  const html = [
    '<p>svg and invalid images</p>',
    `<img alt="svg" src="data:image/svg+xml;base64,${svgBase64}">`,
    '<img src="data:image/png;base64,!!!not-base64!!!">',
    '<img src="data:image/png;base64,">',
    '<img src="data:image/png;base64,abc">',
    '<img src="data:image/png;base64,AAAA===">',
    '<img src="https://example.com/x.png">',
  ].join('');

  const result = await extractInlineImages(html);
  assert.equal(result.html, html);
  assert.deepEqual(result.images, []);
});

test('inlineImages: ignores data URLs inside comments, scripts and other tag attributes', async () => {
  const dataUrl = `data:image/png;base64,${PNG_1X1_BASE64}`;
  const html = [
    `<!-- <img src="${dataUrl}"> -->`,
    `<script>const x = '<img src="${dataUrl}">';</script>`,
    `<div title="<img src='${dataUrl}'>">ok</div>`,
    `<img src="${dataUrl}">`,
  ].join('');
  const result = await extractInlineImages(html);

  assert.equal(result.images.length, 1);
  assert.equal(result.html.startsWith(`<!-- <img src="${dataUrl}"> -->`), true);
  assert.equal(result.html.includes(`<script>const x = '<img src="${dataUrl}">';</script>`), true);
  assert.equal(result.html.includes(`<div title="<img src='${dataUrl}'>">ok</div>`), true);
  assert.equal(result.html.endsWith(`<img src="cid:${PNG_CID}">`), true);
});

test('inlineImages: throws clear errors when maxImages is exceeded', async () => {
  const manyHtml = Array.from(
    { length: 21 },
    (_, index) => `<img src="data:image/png;base64,${Buffer.from([index]).toString('base64')}">`
  ).join('');
  await assert.rejects(() => extractInlineImages(manyHtml), /Too many inline images \(max 20\)\./);

  const twoHtml = [
    `<img src="data:image/png;base64,${Buffer.from('one').toString('base64')}">`,
    `<img src="data:image/png;base64,${Buffer.from('two').toString('base64')}">`,
  ].join('');
  await assert.rejects(() => extractInlineImages(twoHtml, { maxImages: 1 }), /Too many inline images \(max 1\)\./);
});

test('inlineImages: throws clear errors when an image exceeds maxBytesPerImage', async () => {
  const html = `<img src="data:image/png;base64,${PNG_1X1_BASE64}">`;
  await assert.rejects(
    () => extractInlineImages(html, { maxBytesPerImage: 10 }),
    /Inline image exceeds 10 bytes limit\./
  );
  await assert.rejects(
    () => extractInlineImages(html, { maxBytesPerImage: PNG_1X1_BYTES.length - 1 }),
    /Inline image exceeds \d+ bytes limit\./
  );

  const oversizedBase64 = Buffer.alloc(10 * 1024 * 1024 + 1).toString('base64');
  await assert.rejects(
    () => extractInlineImages(`<img src="data:image/png;base64,${oversizedBase64}">`),
    /Inline image exceeds 10 MB limit\./
  );
});
