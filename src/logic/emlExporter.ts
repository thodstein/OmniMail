/**
 * RFC 822 (.eml) & Unix Mailbox (.mbox) Exporter
 * Implements real forensic export with DKIM/SPF/DMARC audit headers (PRD Feature #26).
 */

import { EmailMessage } from '../types/mail';

export function buildEmlContent(email: EmailMessage): string {
  const lines: string[] = [];

  const hasRaw = Object.keys(email.rawHeaders || {}).length > 0;
  if (hasRaw) {
    for (const [k, v] of Object.entries(email.rawHeaders)) {
      lines.push(`${k}: ${v}`);
    }
  } else {
    lines.push(`From: "${email.from.name}" <${email.from.email}>`);
    lines.push(`To: ${email.to.map((r) => `"${r.name}" <${r.email}>`).join(', ')}`);
    lines.push(`Subject: ${email.subject}`);
    lines.push(`Date: ${new Date(email.date).toUTCString()}`);
    lines.push(`Message-ID: <${email.id}@omnimail.local>`);
  }

  lines.push(
    `X-OmniMail-Audit: dkim=${email.securityRadar.dkim}; spf=${email.securityRadar.spf}; dmarc=${email.securityRadar.dmarc}; pixels_blocked=${email.securityRadar.trackingPixelsBlocked}`
  );
  lines.push('MIME-Version: 1.0');
  lines.push('Content-Type: text/plain; charset="UTF-8"');
  lines.push('Content-Transfer-Encoding: 8bit');
  lines.push('');
  lines.push(email.bodyPlain || email.previewSnippet || '');

  return lines.join('\r\n');
}

export function buildMboxContent(emails: EmailMessage[]): string {
  return emails
    .map((email) => {
      const fromAddr = email.from.email || 'unknown@omnimail.local';
      const dateStr = new Date(email.date).toUTCString();
      const eml = buildEmlContent(email).replace(/^From /gm, '>From ');
      return `From ${fromAddr} ${dateStr}\n${eml}\n`;
    })
    .join('\n');
}

export function triggerTextDownload(filename: string, content: string, mimeType = 'text/plain;charset=utf-8'): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
