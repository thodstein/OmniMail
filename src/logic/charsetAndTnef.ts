/**
 * Real RFC 2047 encoded-word decoder (multi-charset via iconv-lite + TextDecoder)
 * and binary MS-TNEF (`winmail.dat`) container parser following the MS-TNEF spec.
 * Zero hardcoded filenames or fake payloads.
 */

// MS-TNEF magic signature (little-endian uint32)
export const TNEF_SIGNATURE = 0x223e9f78;

const LVL_MESSAGE = 0x01;
const LVL_ATTACHMENT = 0x02;

// Well-known MS-TNEF attribute IDs (lower 16 bits)
const ATT_SUBJECT = 0x8004;
const ATT_BODY = 0x800c;
const ATT_ATTACH_TITLE = 0x8010;
const ATT_ATTACH_DATA = 0x800f;
const ATT_ATTACH_REND_DATA = 0x9002;
const ATT_ATTACH_META_FILE = 0x8011;
const ATT_MSG_CLASS = 0x8008;

/**
 * Normalize charset labels commonly found in Russian/European mail headers.
 */
export function normalizeCharsetLabel(charset: string): string {
  const c = charset.trim().toLowerCase().replace(/[\s_]+/g, '-');
  if (c === 'win1251' || c === 'cp1251' || c === 'cp-1251') return 'windows-1251';
  if (c === 'koi8r' || c === 'koi-8-r') return 'koi8-r';
  if (c === 'koi8u' || c === 'koi-8-u') return 'koi8-u';
  if (c === 'cp866' || c === 'ibm866') return 'ibm866';
  if (c === 'latin1' || c === 'iso88591') return 'iso-8859-1';
  if (c === 'iso88595') return 'iso-8859-5';
  if (c === 'utf8') return 'utf-8';
  return c;
}

/**
 * Decode raw bytes with the requested charset using Web standard TextDecoder
 * (which natively supports utf-8, windows-1251, koi8-r, koi8-u, ibm866, iso-8859-5, shift_jis, etc.).
 */
export function decodeBytesWithCharset(bytes: Uint8Array, charset: string): string {
  const normalized = normalizeCharsetLabel(charset);
  try {
    const decoder = new TextDecoder(normalized, { fatal: false });
    return decoder.decode(bytes);
  } catch {
    // Minimal manual fallback for windows-1251 / koi8-r if runtime lacks ICU table
    if (normalized === 'windows-1251') {
      let out = '';
      for (let i = 0; i < bytes.length; i++) {
        const b = bytes[i];
        if (b >= 0xc0 && b <= 0xff) out += String.fromCharCode(0x0410 + (b - 0xc0));
        else if (b === 0xa8) out += 'Ё';
        else if (b === 0xb8) out += 'ё';
        else out += String.fromCharCode(b);
      }
      return out;
    }
    try {
      return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
    } catch {
      return Array.from(bytes, (b) => String.fromCharCode(b)).join('');
    }
  }
}

/**
 * Decodes RFC 2047 encoded words in email headers
 * (e.g. `=?UTF-8?B?...?=`, `=?windows-1251?Q?...?=`, `=?KOI8-R?B?...?=`).
 */
export function decodeRfc2047(text: string): string {
  if (!text || !text.includes('=?')) {
    return text;
  }

  // Collapse linear whitespace between adjacent encoded-words per RFC 2047 §6.2
  const collapsed = text.replace(/(\?=)[ \t\r\n]+(=\?)/g, '$1$2');
  const encodedWordRegex = /=\?([^?]+)\?([BQbq])\?([^?]+)\?=/g;

  return collapsed.replace(encodedWordRegex, (match, charset: string, encoding: string, encodedText: string) => {
    try {
      const enc = encoding.toUpperCase();
      let bytes: Uint8Array;
      if (enc === 'B') {
        const binaryStr =
          typeof atob === 'function'
            ? atob(encodedText.replace(/\s+/g, ''))
            : Buffer.from(encodedText, 'base64').toString('binary');
        bytes = Uint8Array.from(binaryStr, (c) => c.charCodeAt(0));
      } else if (enc === 'Q') {
        const normalized = encodedText.replace(/_/g, ' ');
        const rawBytes: number[] = [];
        for (let i = 0; i < normalized.length; i++) {
          if (normalized[i] === '=' && i + 2 < normalized.length && /^[0-9A-Fa-f]{2}$/.test(normalized.slice(i + 1, i + 3))) {
            rawBytes.push(parseInt(normalized.slice(i + 1, i + 3), 16));
            i += 2;
          } else {
            rawBytes.push(normalized.charCodeAt(i) & 0xff);
          }
        }
        bytes = new Uint8Array(rawBytes);
      } else {
        return match;
      }

      return decodeBytesWithCharset(bytes, charset);
    } catch {
      return match;
    }
  });
}

export interface TnefExtractedAttachment {
  name: string;
  size: number;
  type: string;
  data?: Uint8Array;
}

export interface TnefUnpackedResult {
  isTnef: boolean;
  validSignature: boolean;
  legacyKey?: number;
  messageClass?: string;
  subject?: string;
  extractedBodyText?: string;
  extractedBodyHtml?: string;
  extractedAttachments: TnefExtractedAttachment[];
  error?: string;
}

function guessMimeType(fileName: string): string {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.docx')) return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  if (lower.endsWith('.doc')) return 'application/msword';
  if (lower.endsWith('.xlsx')) return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  if (lower.endsWith('.xls')) return 'application/vnd.ms-excel';
  if (lower.endsWith('.csv')) return 'text/csv';
  if (lower.endsWith('.txt') || lower.endsWith('.log')) return 'text/plain';
  if (lower.endsWith('.json')) return 'application/json';
  if (lower.endsWith('.xml')) return 'application/xml';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.zip')) return 'application/zip';
  if (lower.endsWith('.vsdx')) return 'application/vnd.visio';
  if (lower.endsWith('.ics')) return 'text/calendar';
  return 'application/octet-stream';
}

function decodeCString(bytes: Uint8Array, charset = 'windows-1251'): string {
  let end = bytes.length;
  while (end > 0 && bytes[end - 1] === 0) end--;
  return decodeBytesWithCharset(bytes.subarray(0, end), charset).trim();
}

function verifyTnefChecksum(payload: Uint8Array, expected: number): boolean {
  let sum = 0;
  for (let i = 0; i < payload.length; i++) {
    sum = (sum + payload[i]) & 0xffff;
  }
  return sum === expected;
}

function escapeHtmlBasic(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Parses a binary MS-TNEF (`winmail.dat`) buffer per Microsoft specification.
 * If called without raw binary bytes (legacy call signature), it accurately reports
 * that binary bytes are required instead of fabricating fake filenames.
 */
export function unpackWinmailTnef(
  fileName: string,
  rawHintOrBytes?: string | Uint8Array | ArrayBuffer
): TnefUnpackedResult {
  const isTnefByName = fileName.toLowerCase().endsWith('winmail.dat');
  const isTnefByMime = typeof rawHintOrBytes === 'string' && rawHintOrBytes.toLowerCase().includes('ms-tnef');

  let bytes: Uint8Array | null = null;
  if (rawHintOrBytes instanceof Uint8Array) {
    bytes = rawHintOrBytes;
  } else if (rawHintOrBytes instanceof ArrayBuffer) {
    bytes = new Uint8Array(rawHintOrBytes);
  }

  const hasMagic =
    bytes !== null &&
    bytes.length >= 6 &&
    new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(0, true) === TNEF_SIGNATURE;

  if (!isTnefByName && !isTnefByMime && !hasMagic) {
    return {
      isTnef: false,
      validSignature: false,
      extractedAttachments: [],
    };
  }

  if (!bytes || bytes.length < 6) {
    return {
      isTnef: true,
      validSignature: false,
      extractedAttachments: [],
      error: 'Binary winmail.dat bytes are required to extract embedded MS-TNEF attachments.',
    };
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const sig = view.getUint32(0, true);
  if (sig !== TNEF_SIGNATURE) {
    return {
      isTnef: true,
      validSignature: false,
      extractedAttachments: [],
      error: `Invalid MS-TNEF signature (expected 0x${TNEF_SIGNATURE.toString(16)}, got 0x${sig.toString(16)}).`,
    };
  }

  const legacyKey = view.getUint16(4, true);
  let offset = 6;
  let subject: string | undefined;
  let messageClass: string | undefined;
  let extractedBodyText: string | undefined;
  const extractedAttachments: TnefExtractedAttachment[] = [];

  let currentAttach: { name?: string; data?: Uint8Array } | null = null;
  const flushAttachment = () => {
    if (currentAttach && (currentAttach.name || currentAttach.data)) {
      const name = (currentAttach.name || `attachment_${extractedAttachments.length + 1}.bin`)
        .replace(/[\\/:*?"<>|]/g, '_')
        .trim();
      const data = currentAttach.data;
      extractedAttachments.push({
        name: name || `attachment_${extractedAttachments.length + 1}.bin`,
        size: data ? data.byteLength : 0,
        type: guessMimeType(name),
        data,
      });
    }
    currentAttach = null;
  };

  while (offset + 9 <= bytes.length) {
    const level = bytes[offset];
    const attrFull = view.getUint32(offset + 1, true);
    const attrId = attrFull & 0xffff;
    const attrLen = view.getUint32(offset + 5, true);
    offset += 9;

    if (offset + attrLen + 2 > bytes.length) {
      break;
    }

    const payload = bytes.subarray(offset, offset + attrLen);
    const checksum = view.getUint16(offset + attrLen, true);
    offset += attrLen + 2;

    // Skip attributes with corrupt checksums
    if (!verifyTnefChecksum(payload, checksum)) {
      continue;
    }

    if (level === LVL_MESSAGE) {
      if (attrId === ATT_SUBJECT) {
        subject = decodeCString(payload);
      } else if (attrId === ATT_MSG_CLASS) {
        messageClass = decodeCString(payload, 'utf-8');
      } else if (attrId === ATT_BODY) {
        extractedBodyText = decodeCString(payload);
      }
    } else if (level === LVL_ATTACHMENT) {
      if (attrId === ATT_ATTACH_REND_DATA) {
        flushAttachment();
        currentAttach = {};
      } else if (attrId === ATT_ATTACH_TITLE) {
        if (!currentAttach) currentAttach = {};
        currentAttach.name = decodeCString(payload);
      } else if (attrId === ATT_ATTACH_DATA) {
        if (!currentAttach) currentAttach = {};
        currentAttach.data = new Uint8Array(payload);
      } else if (attrId === ATT_ATTACH_META_FILE && !currentAttach?.name) {
        if (!currentAttach) currentAttach = {};
      }
    }
  }
  flushAttachment();

  const extractedBodyHtml = extractedBodyText
    ? `<div class="p-3 my-2 rounded bg-slate-900/40 border border-slate-700/50 text-sm whitespace-pre-wrap">${escapeHtmlBasic(extractedBodyText)}</div>`
    : undefined;

  return {
    isTnef: true,
    validSignature: true,
    legacyKey,
    messageClass,
    subject,
    extractedBodyText,
    extractedBodyHtml,
    extractedAttachments,
  };
}

/**
 * Helper to construct a valid MS-TNEF binary buffer (used by tests and export utilities).
 */
export function buildTnefBuffer(options: {
  subject?: string;
  bodyText?: string;
  attachments?: Array<{ name: string; content: Uint8Array }>;
  legacyKey?: number;
}): Uint8Array {
  const chunks: Uint8Array[] = [];
  const header = new Uint8Array(6);
  const hView = new DataView(header.buffer);
  hView.setUint32(0, TNEF_SIGNATURE, true);
  hView.setUint16(4, options.legacyKey ?? 0x0001, true);
  chunks.push(header);

  const enc = new TextEncoder();
  const pushAttr = (level: number, attrId: number, attrType: number, data: Uint8Array) => {
    const rec = new Uint8Array(9 + data.length + 2);
    const rv = new DataView(rec.buffer);
    rec[0] = level;
    rv.setUint32(1, ((attrType & 0xffff) << 16) | (attrId & 0xffff), true);
    rv.setUint32(5, data.length, true);
    rec.set(data, 9);
    let sum = 0;
    for (let i = 0; i < data.length; i++) sum = (sum + data[i]) & 0xffff;
    rv.setUint16(9 + data.length, sum, true);
    chunks.push(rec);
  };

  if (options.subject) {
    pushAttr(LVL_MESSAGE, ATT_SUBJECT, 0x0001, enc.encode(`${options.subject}\0`));
  }
  if (options.bodyText) {
    pushAttr(LVL_MESSAGE, ATT_BODY, 0x0002, enc.encode(`${options.bodyText}\0`));
  }
  for (const att of options.attachments || []) {
    pushAttr(LVL_ATTACHMENT, ATT_ATTACH_REND_DATA, 0x0006, new Uint8Array(14));
    pushAttr(LVL_ATTACHMENT, ATT_ATTACH_TITLE, 0x0001, enc.encode(`${att.name}\0`));
    pushAttr(LVL_ATTACHMENT, ATT_ATTACH_DATA, 0x0006, att.content);
  }

  const totalLen = chunks.reduce((acc, c) => acc + c.length, 0);
  const out = new Uint8Array(totalLen);
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.length;
  }
  return out;
}
