/**
 * RFC 822 (.eml) & Unix Mailbox (.mbox) Importer
 * Parses raw email text into structured OmniMail EmailMessage objects with
 * live anti-tracking, homoglyph spoof detection, and entity extraction.
 */

import { EmailMessage } from '../types/mail';
import { detectHomoglyphSpoof, checkFromReplyToMismatch } from './antiTracking';
import { extractOtpCode, extractParcelTracking, extractReceiptInfo } from './entityExtractor';

function parseHeadersAndBody(raw: string): { headers: Record<string, string>; body: string } {
  const normalized = raw.replace(/\r\n/g, '\n');
  const splitIdx = normalized.indexOf('\n\n');
  const headerBlock = splitIdx >= 0 ? normalized.slice(0, splitIdx) : normalized;
  const body = splitIdx >= 0 ? normalized.slice(splitIdx + 2).trim() : '';

  const headers: Record<string, string> = {};
  let lastKey = '';

  for (const line of headerBlock.split('\n')) {
    if (!line.trim()) continue;
    // Header continuation (folded line)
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
  const parsedDate = dateHeader && !Number.isNaN(Date.parse(dateHeader))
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
    bodyHtml: `<div style="line-height: 1.6;">${escapeHtml(body)}</div>`,
    bodyPlain: body,
    rawHeaders: headers,
    attachments: [],
    securityRadar: {
      dkim,
      spf,
      dmarc,
      arc: 'none',
      trackingPixelsBlocked: 0,
      trackersStripped: [],
      hasHomoglyphSpoof: spoof.isSpoof,
      homoglyphDetails: spoof.details,
      fromReplyToMismatch: replyMismatch,
      isEncrypted: /-----BEGIN PGP MESSAGE-----/i.test(body),
      encryptionType: /-----BEGIN PGP MESSAGE-----/i.test(body) ? 'OpenPGP' : undefined,
    },
    extractedEntities: otp || parcel || receipt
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
    sizeBytes: new Blob([rawEml]).size || rawEml.length,
  };
}

export function parseMboxToMessages(rawMbox: string, accountId: string): EmailMessage[] {
  const normalized = rawMbox.replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];

  // Split by Unix mbox "From " separator lines
  const chunks = normalized
    .split(/\n(?=From \S+ )/g)
    .map((chunk) => chunk.replace(/^From [^\n]+\n/, '').replace(/^>From /gm, 'From ').trim())
    .filter(Boolean);

  if (chunks.length === 0) {
    return [parseEmlToMessage(normalized, accountId, 0)];
  }

  return chunks.map((chunk, idx) => parseEmlToMessage(chunk, accountId, idx));
}
