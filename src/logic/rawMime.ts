/**
 * RFC 5322 / MIME builder for outgoing messages.
 *
 * Shared by SMTP, IMAP APPEND and Gmail API send paths (browser + Node) so every
 * transport emits the same CRLF-framed message with sanitized headers,
 * base64-wrapped bodies and proper multipart/alternative, multipart/related
 * (inline cid images) and multipart/mixed layouts.
 */

function utf8Bytes(value: string): Uint8Array {
  return new TextEncoder().encode(value);
}

function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const end = Math.min(i + chunkSize, bytes.length);
    for (let j = i; j < end; j++) binary += String.fromCharCode(bytes[j]);
  }
  return btoa(binary);
}

function randomHex(byteLength: number): string {
  const bytes = new Uint8Array(byteLength);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function randomUuid(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  return `${randomHex(4)}-${randomHex(2)}-4${randomHex(2).slice(1)}-8${randomHex(2).slice(1)}-${randomHex(6)}`;
}

export interface RawMimeAttachment {
  filename: string;
  contentType: string;
  contentBase64: string;
  cid?: string;
  inline?: boolean;
}

export interface RawMimeInput {
  from: string;
  to: string[];
  cc?: string[];
  bcc?: string[];
  subject: string;
  text?: string;
  html?: string;
  attachments?: RawMimeAttachment[];
  date?: Date;
  messageId?: string;
}

const CRLF = '\r\n';
const BASE64_LINE_LENGTH = 76;
const ENCODED_WORD_MAX_RAW_BYTES = 45; // 12-char wrapper + 60 base64 chars = 72 <= 75 (RFC 2047)
const CONTROL_CHARS_RE = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g;
const PLAIN_ASCII_RE = /^[\x20-\x7e]*$/;

interface MimeEntity {
  headers: string[];
  body: string;
}

/**
 * Removes CR, LF and all other control characters from a header value so user input can
 * never inject an additional header line, then trims surrounding whitespace.
 */
export function sanitizeHeaderValue(raw: string): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(CONTROL_CHARS_RE, '').trim();
}

function toBase64Utf8(value: string): string {
  return bytesToBase64(utf8Bytes(value));
}

/**
 * Encodes an unstructured header value as RFC 2047 UTF-8 base64 encoded-words when it
 * contains non-ASCII characters, folding long values into <= 75 character words.
 * Plain printable ASCII is returned sanitized as-is.
 */
export function encodeHeaderWord(raw: string): string {
  const sanitized = sanitizeHeaderValue(raw);
  if (!sanitized) return '';
  if (PLAIN_ASCII_RE.test(sanitized)) return sanitized;

  const words: string[] = [];
  let current = '';
  let currentBytes = 0;

  for (const char of sanitized) {
    const charBytes = utf8Bytes(char).length;
    if (current && currentBytes + charBytes > ENCODED_WORD_MAX_RAW_BYTES) {
      words.push(`=?UTF-8?B?${toBase64Utf8(current)}?=`);
      current = '';
      currentBytes = 0;
    }
    current += char;
    currentBytes += charBytes;
  }
  if (current) words.push(`=?UTF-8?B?${toBase64Utf8(current)}?=`);

  return words.join(`${CRLF} `);
}

function wrapBase64(base64: string): string {
  const compact = base64.replace(/\s+/g, '');
  if (!compact) return '';
  const lines: string[] = [];
  for (let i = 0; i < compact.length; i += BASE64_LINE_LENGTH) {
    lines.push(compact.slice(i, i + BASE64_LINE_LENGTH));
  }
  return lines.join(CRLF);
}

function sanitizeFilename(raw: string): string {
  if (typeof raw !== 'string') return 'attachment';
  const cleaned = raw
    .replace(CONTROL_CHARS_RE, '')
    .replace(/[/\\]/g, '')
    .replace(/["']/g, '')
    .replace(/\.{2,}/g, '.')
    .trim();
  if (!cleaned || /^\.+$/.test(cleaned)) return 'attachment';
  return cleaned;
}

function sanitizeContentType(raw: string | undefined): string {
  const cleaned = sanitizeHeaderValue(typeof raw === 'string' ? raw : '');
  return cleaned || 'application/octet-stream';
}

function encodeRfc2231(value: string): string {
  const bytes = utf8Bytes(value);
  let encoded = '';
  for (const byte of bytes) {
    const isAttrChar =
      (byte >= 0x41 && byte <= 0x5a) ||
      (byte >= 0x61 && byte <= 0x7a) ||
      (byte >= 0x30 && byte <= 0x39) ||
      byte === 0x21 ||
      byte === 0x23 ||
      byte === 0x24 ||
      byte === 0x26 ||
      byte === 0x2b ||
      byte === 0x2d ||
      byte === 0x2e ||
      byte === 0x5e ||
      byte === 0x5f ||
      byte === 0x60 ||
      byte === 0x7c ||
      byte === 0x7e;
    encoded += isAttrChar ? String.fromCharCode(byte) : `%${byte.toString(16).toUpperCase().padStart(2, '0')}`;
  }
  return encoded;
}

function buildFilenameParams(filename: string): { name: string; filename: string } {
  if (PLAIN_ASCII_RE.test(filename)) {
    return { name: `name="${filename}"`, filename: `filename="${filename}"` };
  }
  const encoded = encodeRfc2231(filename);
  return { name: `name*=UTF-8''${encoded}`, filename: `filename*=UTF-8''${encoded}` };
}

function sanitizeCid(raw: string | undefined): string {
  if (typeof raw !== 'string') return '';
  return sanitizeHeaderValue(raw).replace(/[<>]/g, '').replace(/\s+/g, '');
}

function formatAddressList(list: string[] | undefined): string {
  if (!Array.isArray(list)) return '';
  return list
    .map((address) => sanitizeHeaderValue(typeof address === 'string' ? address : ''))
    .filter((address) => address.length > 0)
    .join(', ');
}

function formatDate(date: Date | undefined): string {
  const value = date instanceof Date && !Number.isNaN(date.getTime()) ? date : new Date();
  return value.toUTCString();
}

function formatMessageId(messageId: string | undefined): string {
  const provided =
    typeof messageId === 'string'
      ? sanitizeHeaderValue(messageId)
          .replace(/[<>]/g, '')
          .replace(/\s+/g, '')
      : '';
  const id = provided || `${randomUuid()}@omnimail.local`;
  return `<${id}>`;
}

function generateBoundary(): string {
  return `----=_omnimail_${randomHex(12)}`;
}

function serializeEntity(entity: MimeEntity): string {
  return [...entity.headers, '', entity.body].join(CRLF);
}

function textEntity(subtype: 'plain' | 'html', content: string): MimeEntity {
  const encoded = toBase64Utf8(content);
  return {
    headers: [`Content-Type: text/${subtype}; charset=utf-8`, 'Content-Transfer-Encoding: base64'],
    body: wrapBase64(encoded),
  };
}

function multipartEntity(subtype: 'alternative' | 'related' | 'mixed', parts: MimeEntity[]): MimeEntity {
  const boundary = generateBoundary();
  const chunks: string[] = [];
  for (const part of parts) {
    chunks.push(`--${boundary}`, serializeEntity(part));
  }
  chunks.push(`--${boundary}--`);
  return {
    headers: [`Content-Type: multipart/${subtype}; boundary="${boundary}"`],
    body: chunks.join(CRLF),
  };
}

function inlineImageEntity(attachment: RawMimeAttachment, cid: string): MimeEntity {
  const filename = sanitizeFilename(attachment.filename);
  const contentType = sanitizeContentType(attachment.contentType);
  const params = buildFilenameParams(filename);
  const contentBase64 = typeof attachment.contentBase64 === 'string' ? attachment.contentBase64 : '';
  return {
    headers: [
      `Content-Type: ${contentType}; ${params.name}`,
      'Content-Transfer-Encoding: base64',
      `Content-ID: <${cid}>`,
      `Content-Disposition: inline; ${params.filename}`,
    ],
    body: wrapBase64(contentBase64),
  };
}

function attachmentEntity(attachment: RawMimeAttachment): MimeEntity {
  const filename = sanitizeFilename(attachment.filename);
  const contentType = sanitizeContentType(attachment.contentType);
  const params = buildFilenameParams(filename);
  const contentBase64 = typeof attachment.contentBase64 === 'string' ? attachment.contentBase64 : '';
  return {
    headers: [
      `Content-Type: ${contentType}; ${params.name}`,
      `Content-Disposition: attachment; ${params.filename}`,
      'Content-Transfer-Encoding: base64',
    ],
    body: wrapBase64(contentBase64),
  };
}

/**
 * Builds a complete RFC 5322 message with CRLF line endings and a trailing CRLF.
 */
export function buildRawMime(input: RawMimeInput): string {
  const headers: string[] = [
    `From: ${sanitizeHeaderValue(typeof input.from === 'string' ? input.from : '')}`,
    `To: ${formatAddressList(input.to)}`,
  ];

  const cc = formatAddressList(input.cc);
  if (cc) headers.push(`Cc: ${cc}`);
  const bcc = formatAddressList(input.bcc);
  if (bcc) headers.push(`Bcc: ${bcc}`);

  headers.push(`Subject: ${encodeHeaderWord(typeof input.subject === 'string' ? input.subject : '')}`);
  headers.push(`Date: ${formatDate(input.date)}`);
  headers.push(`Message-ID: ${formatMessageId(input.messageId)}`);
  headers.push('MIME-Version: 1.0');

  const hasHtml = typeof input.html === 'string' && input.html.length > 0;
  const hasText = typeof input.text === 'string' && input.text.length > 0;

  const attachments = Array.isArray(input.attachments)
    ? input.attachments.filter((item): item is RawMimeAttachment => Boolean(item) && typeof item === 'object')
    : [];

  const inlineAttachments: Array<{ attachment: RawMimeAttachment; cid: string }> = [];
  const regularAttachments: RawMimeAttachment[] = [];
  for (const attachment of attachments) {
    const cid = sanitizeCid(attachment.cid);
    // Inline resources are only useful inside multipart/related under an HTML body.
    if (hasHtml && cid.length > 0 && attachment.inline !== false) {
      inlineAttachments.push({ attachment, cid });
    } else {
      regularAttachments.push(attachment);
    }
  }

  const textPart = textEntity('plain', typeof input.text === 'string' ? input.text : '');
  const htmlPart = hasHtml ? textEntity('html', input.html ?? '') : null;

  let bodyEntity: MimeEntity;
  if (hasHtml && htmlPart) {
    let htmlBranch: MimeEntity = htmlPart;
    if (inlineAttachments.length > 0) {
      htmlBranch = multipartEntity('related', [
        htmlPart,
        ...inlineAttachments.map(({ attachment, cid }) => inlineImageEntity(attachment, cid)),
      ]);
    }
    bodyEntity = hasText ? multipartEntity('alternative', [textPart, htmlBranch]) : htmlBranch;
  } else {
    // Empty or undefined text/html still produces a valid empty text/plain entity.
    bodyEntity = textPart;
  }

  if (regularAttachments.length > 0) {
    bodyEntity = multipartEntity('mixed', [bodyEntity, ...regularAttachments.map((attachment) => attachmentEntity(attachment))]);
  }

  const message = [...headers, ...bodyEntity.headers, '', bodyEntity.body].join(CRLF);
  return message.endsWith(CRLF) ? message : `${message}${CRLF}`;
}

/**
 * Encodes a UTF-8 message string as Gmail `raw` payload (standard base64url, unpadded).
 */
export function toGmailBase64Url(raw: string): string {
  return bytesToBase64(utf8Bytes(raw))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}
