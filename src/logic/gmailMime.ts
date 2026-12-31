/**
 * RFC 822/MIME builder for the Gmail API `messages.send` raw payload.
 * Kept dependency-free (btoa/TextEncoder only) so it is unit-testable in Node
 * without Firebase; gmailService uses it for both text-only and attachment sends.
 */

export interface GmailMimeAttachment {
  filename: string;
  contentType?: string;
  contentBase64: string;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const end = Math.min(i + chunkSize, bytes.length);
    for (let j = i; j < end; j++) binary += String.fromCharCode(bytes[j]);
  }
  return btoa(binary);
}

function bytesToBase64Url(bytes: Uint8Array): string {
  return bytesToBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_');
}

export function buildGmailRawMessage(params: {
  fromEmail: string;
  to: string[];
  subject: string;
  textBody: string;
  attachments?: GmailMimeAttachment[];
}): string {
  const encodedSubject = `=?UTF-8?B?${bytesToBase64(new TextEncoder().encode(params.subject))}?=`;
  const headers = [
    `From: ${params.fromEmail}`,
    `To: ${params.to.join(', ')}`,
    `Subject: ${encodedSubject}`,
    'MIME-Version: 1.0',
  ];
  const attachments = (params.attachments || []).filter(
    (a) => a && typeof a.contentBase64 === 'string' && a.contentBase64.length > 0
  );

  let rfc822: string;
  if (attachments.length === 0) {
    rfc822 = [
      ...headers,
      'Content-Type: text/plain; charset="UTF-8"',
      'Content-Transfer-Encoding: 8bit',
      '',
      params.textBody,
    ].join('\r\n');
  } else {
    const boundary = `----OmniMail_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
    const parts: string[] = [];
    parts.push(`--${boundary}`);
    parts.push('Content-Type: text/plain; charset="UTF-8"');
    parts.push('Content-Transfer-Encoding: base64');
    parts.push('');
    parts.push(bytesToBase64(new TextEncoder().encode(params.textBody)));
    for (const att of attachments) {
      const safeName = att.filename.replace(/[\r\n"\\]/g, '_');
      parts.push(`--${boundary}`);
      parts.push(`Content-Type: ${att.contentType || 'application/octet-stream'}; name="${safeName}"`);
      parts.push(`Content-Disposition: attachment; filename="${safeName}"`);
      parts.push('Content-Transfer-Encoding: base64');
      parts.push('');
      parts.push(att.contentBase64.replace(/\s+/g, ''));
    }
    parts.push(`--${boundary}--`);
    rfc822 = [
      ...headers,
      `Content-Type: multipart/mixed; boundary="${boundary}"`,
      '',
      parts.join('\r\n'),
    ].join('\r\n');
  }
  return bytesToBase64Url(new TextEncoder().encode(rfc822));
}
