/**
 * RFC 822 (.eml) & Unix Mailbox (.mbox) Importer
 * Powered by postalsys/postal-mime + DOMPurify zero-trust pipeline.
 * Supports both synchronous fast-path for legacy callers and full async MIME/attachment parsing.
 */

import PostalMime from 'postal-mime';
import { EmailAttachment, EmailMessage } from '../types/mail';
import { detectHomoglyphSpoof, checkFromReplyToMismatch } from './antiTracking';
import { extractOtpCode, extractParcelTracking, extractReceiptInfo } from './entityExtractor';
import { sanitizeEmailHtml } from './htmlSanitizer';

function parseHeadersAndBody(raw: string): { headers: Record<string, string>; body: string } {
  const normalized = raw.replace(/\r\n/g, '\n');
  const splitIdx = normalized.indexOf('\n\n');
  const headerBlock = splitIdx >= 0 ? normalized.slice(0, splitIdx) : normalized;
  const body = splitIdx >= 0 ? normalized.slice(splitIdx + 2).trim() : '';

  const headers: Record<string, string> = {};
  let lastKey = '';

  for (const line of headerBlock.split('\n')) {
    if (!line.trim()) continue;
    if ((line.startsWith(' ') || line.startsWith('\t')) && lastKey) {
      headers[lastKey] = `${headers[lastKey]} ${line.trim()}`;
      continue;
    }
    const colonIdx = line.indexOf(':');
    if (colonIdx > 0) {
      const key = line.slice(0, colonIdx).trim();
      const val = line.slice(colonIdx + 1).trim();
      headers[key] = val;
      lastKey = key;
    }
  }

  return { headers, body };
}

function parseAddress(rawAddr: string): { name: string; email: string } {
  if (!rawAddr) return { name: 'Unknown Sender', email: 'unknown@local' };
  const angleMatch = /^(.*?)<([^>]+)>/.exec(rawAddr.trim());
  if (angleMatch) {
    const name = angleMatch[1].replace(/^"|"$/g, '').trim() || angleMatch[2].split('@')[0];
    return { name, email: angleMatch[2].trim() };
  }
  const clean = rawAddr.trim();
  return { name: clean.split('@')[0] || clean, email: clean };
}

function findHeader(headers: Record<string, string>, name: string): string {
  const lower = name.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === lower) return v;
  }
  return '';
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\n/g, '<br/>');
}

function uint8ToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

/**
 * Full async RFC 822 / MIME parser via postalsys/postal-mime + Zero-Trust HTML sanitization.
 */
export async function parseEmlWithPostalMime(
  rawInput: string | ArrayBuffer | Uint8Array,
  accountId: string,
  index = 0
): Promise<EmailMessage> {
  const parser = new PostalMime();
  const parsed = await parser.parse(rawInput);

  const headers: Record<string, string> = {};
  for (const h of parsed.headers || []) {
    if (h?.key) {
      headers[h.key] = h.value || '';
    }
  }

  const fromObj = parsed.from?.address
    ? { name: parsed.from.name || parsed.from.address.split('@')[0], email: parsed.from.address }
    : parseAddress(findHeader(headers, 'From'));

  const toList =
    parsed.to && parsed.to.length > 0
      ? parsed.to
          .filter((r) => Boolean(r.address))
          .map((r) => ({ name: r.name || r.address!.split('@')[0], email: r.address! }))
      : [{ name: 'Me', email: 'inbox@omnimail.local' }];

  const replyToEmail = parsed.replyTo?.[0]?.address || (findHeader(headers, 'Reply-To') ? parseAddress(findHeader(headers, 'Reply-To')).email : undefined);
  const subject = parsed.subject || '(Imported No Subject)';
  const parsedDate =
    parsed.date && !Number.isNaN(Date.parse(parsed.date))
      ? new Date(parsed.date).toISOString()
      : new Date().toISOString();
  const messageId = (parsed.messageId || findHeader(headers, 'Message-ID')).replace(/[<>]/g, '') || `imported_${Date.now()}_${index}`;
  const authResults = findHeader(headers, 'authentication-results').toLowerCase();

  const dkim = authResults.includes('dkim=pass') ? 'pass' : authResults.includes('dkim=fail') ? 'fail' : 'neutral';
  const spf = authResults.includes('spf=pass') ? 'pass' : authResults.includes('spf=fail') ? 'fail' : 'neutral';
  const dmarc = authResults.includes('dmarc=pass') ? 'pass' : authResults.includes('dmarc=fail') ? 'fail' : 'neutral';
  const arc = authResults.includes('arc=pass') ? 'pass' : authResults.includes('arc=fail') ? 'fail' : 'none';

  const spoof = detectHomoglyphSpoof(fromObj.email);
  const replyMismatch = replyToEmail ? checkFromReplyToMismatch(fromObj.email, replyToEmail) : false;

  const attachments: EmailAttachment[] = [];
  const cidDataMap = new Map<string, string>();

  for (let i = 0; i < (parsed.attachments || []).length; i++) {
    const att = parsed.attachments[i];
    const bytes =
      att.content instanceof Uint8Array
        ? att.content
        : typeof att.content === 'string'
        ? new TextEncoder().encode(att.content)
        : new Uint8Array(att.content as ArrayBuffer);
    const mimeType = att.mimeType || 'application/octet-stream';
    const b64 = bytes.byteLength <= 1_500_000 ? uint8ToBase64(bytes) : undefined;
    const cidClean = att.contentId ? att.contentId.replace(/[<>]/g, '') : undefined;

    if (cidClean && b64 && mimeType.startsWith('image/')) {
      cidDataMap.set(cidClean, `data:${mimeType};base64,${b64}`);
    }

    attachments.push({
      id: `att_${messageId.slice(0, 10)}_${i}`,
      name: att.filename || `attachment_${i + 1}`,
      size: bytes.byteLength,
      type: mimeType,
      cid: cidClean,
      contentBase64: b64,
    });
  }

  const plainBody = (parsed.text || '').trim() || (parsed.html ? parsed.html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim() : '');
  let htmlBody = parsed.html || `<div style="line-height: 1.6;">${escapeHtml(plainBody)}</div>`;

  // Replace inline cid: references with embedded safe image data URLs
  for (const [cid, dataUrl] of cidDataMap.entries()) {
    const escapedCid = cid.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    htmlBody = htmlBody.replace(new RegExp(`cid:${escapedCid}`, 'gi'), dataUrl);
  }

  const sanitized = sanitizeEmailHtml(htmlBody, { allowRemoteImages: false });

  const otp = extractOtpCode(subject, plainBody);
  const parcel = extractParcelTracking(`${subject}\n${plainBody}`);
  const receipt = extractReceiptInfo(`${subject}\n${plainBody}`);

  const listUnsub = findHeader(headers, 'list-unsubscribe');
  const isNewsletter = Boolean(listUnsub) || /newsletter|digest|unsubscribe/i.test(`${subject}\n${plainBody}`);
  const isPgpEncrypted = /-----BEGIN PGP MESSAGE-----/i.test(plainBody);
  const isPgpSigned = /-----BEGIN PGP SIGNED MESSAGE-----/i.test(plainBody);

  const approxBytes =
    typeof rawInput === 'string'
      ? rawInput.length
      : rawInput.byteLength;

  return {
    id: `msg_imp_${Date.now()}_${index}_${Math.random().toString(36).slice(2, 5)}`,
    threadId: `th_${messageId.slice(0, 18)}`,
    accountId,
    folder: spoof.isSpoof ? 'spam' : 'inbox',
    category: otp ? 'alerts' : parcel || receipt ? 'transactions' : isNewsletter ? 'newsletters' : 'primary',
    isRead: false,
    isStarred: false,
    from: fromObj,
    to: toList,
    replyTo: replyToEmail,
    subject,
    date: parsedDate,
    previewSnippet: plainBody.replace(/\s+/g, ' ').slice(0, 140) || '(Empty body)',
    bodyHtml: sanitized.sanitizedHtml,
    bodyPlain: plainBody,
    rawHeaders: headers,
    attachments,
    securityRadar: {
      dkim,
      spf,
      dmarc,
      arc,
      trackingPixelsBlocked: sanitized.pixelsBlocked + sanitized.remoteImagesBlocked,
      trackersStripped: sanitized.externalLinks.filter((l) => l.href !== l.cleanHref).map((l) => l.host),
      hasHomoglyphSpoof: spoof.isSpoof,
      homoglyphDetails: spoof.details,
      fromReplyToMismatch: replyMismatch,
      isEncrypted: isPgpEncrypted,
      encryptionType: isPgpEncrypted ? 'OpenPGP' : undefined,
      pgpSigned: isPgpSigned,
    },
    extractedEntities:
      otp || parcel || receipt
        ? {
            ...(otp ? { otpCode: otp } : {}),
            ...(parcel ? { parcel } : {}),
            ...(receipt ? { receipt } : {}),
          }
        : undefined,
    unsubscribeHeader: listUnsub
      ? {
          httpUrl: listUnsub.match(/<(https?:\/\/[^>]+)>/i)?.[1],
          mailto: listUnsub.match(/<(mailto:[^>]+)>/i)?.[1],
        }
      : undefined,
    sizeBytes: approxBytes,
  };
}

export function parseEmlToMessage(rawEml: string, accountId: string, index = 0): EmailMessage {
  const { headers, body } = parseHeadersAndBody(rawEml);
  const from = parseAddress(findHeader(headers, 'From'));
  const toRaw = findHeader(headers, 'To');
  const to = toRaw
    ? toRaw.split(',').map((addr) => parseAddress(addr))
    : [{ name: 'Me', email: 'inbox@omnimail.local' }];
  const replyToRaw = findHeader(headers, 'Reply-To');
  const subject = findHeader(headers, 'Subject') || '(Imported No Subject)';
  const dateHeader = findHeader(headers, 'Date');
  const parsedDate =
    dateHeader && !Number.isNaN(Date.parse(dateHeader))
      ? new Date(dateHeader).toISOString()
      : new Date().toISOString();
  const messageId = findHeader(headers, 'Message-ID').replace(/[<>]/g, '') || `imported_${Date.now()}_${index}`;
  const authResults = findHeader(headers, 'Authentication-Results').toLowerCase();

  const dkim = authResults.includes('dkim=pass') ? 'pass' : authResults.includes('dkim=fail') ? 'fail' : 'neutral';
  const spf = authResults.includes('spf=pass') ? 'pass' : authResults.includes('spf=fail') ? 'fail' : 'neutral';
  const dmarc = authResults.includes('dmarc=pass') ? 'pass' : authResults.includes('dmarc=fail') ? 'fail' : 'neutral';

  const spoof = detectHomoglyphSpoof(from.email);
  const replyMismatch = replyToRaw ? checkFromReplyToMismatch(from.email, parseAddress(replyToRaw).email) : false;

  const otp = extractOtpCode(subject, body);
  const parcel = extractParcelTracking(`${subject}\n${body}`);
  const receipt = extractReceiptInfo(`${subject}\n${body}`);

  const listUnsub = findHeader(headers, 'List-Unsubscribe');
  const isNewsletter = Boolean(listUnsub) || /newsletter|digest|unsubscribe/i.test(`${subject}\n${body}`);
  const sanitized = sanitizeEmailHtml(`<div style="line-height: 1.6;">${escapeHtml(body)}</div>`);

  return {
    id: `msg_imp_${Date.now()}_${index}_${Math.random().toString(36).slice(2, 5)}`,
    threadId: `th_${messageId.slice(0, 18)}`,
    accountId,
    folder: spoof.isSpoof ? 'spam' : 'inbox',
    category: otp ? 'alerts' : parcel || receipt ? 'transactions' : isNewsletter ? 'newsletters' : 'primary',
    isRead: false,
    isStarred: false,
    from,
    to,
    replyTo: replyToRaw ? parseAddress(replyToRaw).email : undefined,
    subject,
    date: parsedDate,
    previewSnippet: body.replace(/\s+/g, ' ').slice(0, 140) || '(Empty body)',
    bodyHtml: sanitized.sanitizedHtml,
    bodyPlain: body,
    rawHeaders: headers,
    attachments: [],
    securityRadar: {
      dkim,
      spf,
      dmarc,
      arc: 'none',
      trackingPixelsBlocked: sanitized.pixelsBlocked,
      trackersStripped: [],
      hasHomoglyphSpoof: spoof.isSpoof,
      homoglyphDetails: spoof.details,
      fromReplyToMismatch: replyMismatch,
      isEncrypted: /-----BEGIN PGP MESSAGE-----/i.test(body),
      encryptionType: /-----BEGIN PGP MESSAGE-----/i.test(body) ? 'OpenPGP' : undefined,
      pgpSigned: /-----BEGIN PGP SIGNED MESSAGE-----/i.test(body),
    },
    extractedEntities:
      otp || parcel || receipt
        ? {
            ...(otp ? { otpCode: otp } : {}),
            ...(parcel ? { parcel } : {}),
            ...(receipt ? { receipt } : {}),
          }
        : undefined,
    unsubscribeHeader: listUnsub
      ? {
          httpUrl: listUnsub.match(/<(https?:\/\/[^>]+)>/i)?.[1],
          mailto: listUnsub.match(/<(mailto:[^>]+)>/i)?.[1],
        }
      : undefined,
    sizeBytes: typeof Blob !== 'undefined' ? new Blob([rawEml]).size || rawEml.length : rawEml.length,
  };
}

export function parseMboxToMessages(rawMbox: string, accountId: string): EmailMessage[] {
  const normalized = rawMbox.replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];

  const chunks = normalized
    .split(/\n(?=From \S+ )/g)
    .map((chunk) => chunk.replace(/^From [^\n]+\n/, '').replace(/^>From /gm, 'From ').trim())
    .filter(Boolean);

  if (chunks.length === 0) {
    return [parseEmlToMessage(normalized, accountId, 0)];
  }

  return chunks.map((chunk, idx) => parseEmlToMessage(chunk, accountId, idx));
}

export async function parseMboxToMessagesAsync(rawMbox: string, accountId: string): Promise<EmailMessage[]> {
  const normalized = rawMbox.replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];

  const chunks = normalized
    .split(/\n(?=From \S+ )/g)
    .map((chunk) => chunk.replace(/^From [^\n]+\n/, '').replace(/^>From /gm, 'From ').trim())
    .filter(Boolean);

  const list = chunks.length === 0 ? [normalized] : chunks;
  return Promise.all(list.map((chunk, idx) => parseEmlWithPostalMime(chunk, accountId, idx)));
}
