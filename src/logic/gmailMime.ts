/**
 * RFC 5322/MIME builder for the Gmail API `messages.send` raw payload.
 * Delegates to the shared pure builder (rawMime) so Gmail sends support
 * HTML bodies, inline cid: images and regular attachments identically to SMTP.
 */

import { buildRawMime, toGmailBase64Url } from './rawMime';

export interface GmailMimeAttachment {
  filename: string;
  contentType?: string;
  contentBase64: string;
  cid?: string;
}

export function buildGmailRawMessage(params: {
  fromEmail: string;
  to: string[];
  cc?: string[];
  bcc?: string[];
  subject: string;
  textBody: string;
  htmlBody?: string;
  attachments?: GmailMimeAttachment[];
}): string {
  const raw = buildRawMime({
    from: params.fromEmail,
    to: params.to,
    cc: params.cc,
    bcc: params.bcc,
    subject: params.subject,
    text: params.textBody,
    ...(params.htmlBody ? { html: params.htmlBody } : {}),
    attachments: (params.attachments || [])
      .filter((a) => a && typeof a.contentBase64 === 'string' && a.contentBase64.length > 0)
      .map((a) => ({
        filename: a.filename || 'attachment',
        contentType: a.contentType || 'application/octet-stream',
        contentBase64: a.contentBase64,
        ...(a.cid ? { cid: a.cid, inline: true } : {}),
      })),
  });
  return toGmailBase64Url(raw);
}
