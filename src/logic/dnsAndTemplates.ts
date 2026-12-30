/**
 * Security Trust Grading, RFC 8058 Unsubscribe Safety Auditing,
 * Attachment Risk Scanning, and RFC 5228 Sieve Script Export.
 */

import { SecurityRadar } from '../types/mail.ts';
import { SieveRule } from './sieveRules.ts';

export interface SenderTrustGrade {
  score: number;
  grade: 'A+' | 'A' | 'B' | 'C' | 'F';
  summary: string;
}

export interface UnsubscribeAuditResult {
  status: 'one_click_https' | 'mailto' | 'suspicious_link' | 'none';
  domainMismatch: boolean;
  details: string;
  httpsUrl?: string | null;
}

export interface AttachmentRiskResult {
  isRisky: boolean;
  riskLevel: 'safe' | 'warning' | 'danger';
  extension: string;
  reason: string;
}

const DANGER_EXTENSIONS = new Set([
  '.exe', '.scr', '.bat', '.cmd', '.com', '.pif', '.msi', '.ps1', '.vbs', '.vbe', '.js', '.jse', '.wsf', '.hta',
]);

const WARNING_EXTENSIONS = new Set([
  '.xlsm', '.docm', '.pptm', '.iso', '.img', '.dmg', '.jar', '.reg', '.lnk', '.zip',
]);

function extractDomain(emailOrUrl: string): string {
  const trimmed = emailOrUrl.trim().toLowerCase();
  if (trimmed.includes('@') && !trimmed.startsWith('http')) {
    const parts = trimmed.split('@');
    return (parts[parts.length - 1] || '').replace(/[>'"\s].*$/, '');
  }
  try {
    const u = new URL(trimmed);
    return u.hostname.toLowerCase();
  } catch {
    return '';
  }
}

function domainsAlign(a: string, b: string): boolean {
  if (!a || !b) return false;
  if (a === b) return true;
  return a.endsWith(`.${b}`) || b.endsWith(`.${a}`);
}

/**
 * Computes a 0-100 cryptographic sender trust score and letter grade.
 */
export function computeSenderTrustScore(radar: SecurityRadar): SenderTrustGrade {
  let score = 50;
  const notes: string[] = [];

  if (radar.dkim === 'pass') {
    score += 15;
  } else if (radar.dkim === 'fail') {
    score -= 25;
    notes.push('DKIM failed');
  }

  if (radar.spf === 'pass') {
    score += 12;
  } else if (radar.spf === 'fail') {
    score -= 20;
    notes.push('SPF failed');
  }

  if (radar.dmarc === 'pass') {
    score += 13;
  } else if (radar.dmarc === 'fail') {
    score -= 20;
    notes.push('DMARC failed');
  }

  if (radar.arc === 'pass') {
    score += 5;
  } else if (radar.arc === 'fail') {
    score -= 10;
    notes.push('ARC failed');
  }

  if (radar.isEncrypted) {
    score += 5;
    notes.push(radar.encryptionType || 'E2EE');
  }

  if (radar.hasHomoglyphSpoof) {
    score -= 45;
    notes.push('Homoglyph spoof');
  }

  if (radar.fromReplyToMismatch) {
    score -= 25;
    notes.push('Reply-To mismatch');
  }

  const clamped = Math.max(0, Math.min(100, score));

  let grade: SenderTrustGrade['grade'] = 'F';
  if (clamped >= 95 && !radar.hasHomoglyphSpoof && !radar.fromReplyToMismatch) grade = 'A+';
  else if (clamped >= 80) grade = 'A';
  else if (clamped >= 65) grade = 'B';
  else if (clamped >= 45) grade = 'C';
  else grade = 'F';

  return {
    score: clamped,
    grade,
    summary: notes.length > 0 ? notes.join(' · ') : 'DKIM / SPF / DMARC aligned',
  };
}

/**
 * Audits an RFC 8058 List-Unsubscribe header for HTTPS safety and domain alignment.
 */
export function auditUnsubscribeHeader(
  unsubscribeHeader: { httpUrl?: string; mailto?: string } | undefined,
  fromEmail: string
): UnsubscribeAuditResult {
  if (!unsubscribeHeader || (!unsubscribeHeader.httpUrl && !unsubscribeHeader.mailto)) {
    return {
      status: 'none',
      domainMismatch: false,
      details: 'No List-Unsubscribe header present.',
    };
  }

  const senderDomain = extractDomain(fromEmail);

  if (unsubscribeHeader.httpUrl) {
    const rawUrl = unsubscribeHeader.httpUrl.trim();
    const isHttps = rawUrl.toLowerCase().startsWith('https://');
    const urlDomain = extractDomain(rawUrl);
    const mismatch = Boolean(senderDomain && urlDomain && !domainsAlign(senderDomain, urlDomain));

    if (!isHttps) {
      return {
        status: 'suspicious_link',
        domainMismatch: mismatch,
        details: 'Insecure non-HTTPS unsubscribe endpoint.',
      };
    }

    if (mismatch) {
      return {
        status: 'suspicious_link',
        domainMismatch: true,
        details: `Unsubscribe domain (${urlDomain}) differs from sender (${senderDomain}).`,
        httpsUrl: rawUrl,
      };
    }

    return {
      status: 'one_click_https',
      domainMismatch: false,
      details: `Verified HTTPS RFC 8058 endpoint (${urlDomain || 'aligned'}).`,
      httpsUrl: rawUrl,
    };
  }

  const mailtoRaw = (unsubscribeHeader.mailto || '').replace(/^mailto:/i, '').split('?')[0];
  const mailtoDomain = extractDomain(mailtoRaw);
  const mismatch = Boolean(senderDomain && mailtoDomain && !domainsAlign(senderDomain, mailtoDomain));

  return {
    status: mismatch ? 'suspicious_link' : 'mailto',
    domainMismatch: mismatch,
    details: mismatch
      ? `Mailto unsubscribe domain (${mailtoDomain}) differs from sender (${senderDomain}).`
      : `Mailto unsubscribe aligned with ${mailtoDomain || senderDomain}.`,
  };
}

/**
 * Scans an attachment filename for risky executable, script, or macro extensions.
 */
export function scanAttachmentRisk(filename: string): AttachmentRiskResult {
  const clean = filename.trim().toLowerCase();
  const lastDot = clean.lastIndexOf('.');
  const ext = lastDot >= 0 ? clean.slice(lastDot) : '';

  if (!ext) {
    return { isRisky: false, riskLevel: 'safe', extension: '', reason: 'No extension detected' };
  }

  // Double extension check (e.g., invoice.pdf.exe)
  const parts = clean.split('.');
  if (parts.length >= 3 && DANGER_EXTENSIONS.has(ext)) {
    return {
      isRisky: true,
      riskLevel: 'danger',
      extension: ext,
      reason: `Double extension masquerading with executable ${ext}`,
    };
  }

  if (DANGER_EXTENSIONS.has(ext)) {
    return {
      isRisky: true,
      riskLevel: 'danger',
      extension: ext,
      reason: `Executable or script file (${ext}) — verify sender before opening`,
    };
  }

  if (WARNING_EXTENSIONS.has(ext)) {
    return {
      isRisky: true,
      riskLevel: 'warning',
      extension: ext,
      reason:
        ext === '.zip'
          ? 'Compressed archive may contain hidden executables'
          : `Macro-enabled or disk image format (${ext}) — inspect carefully`,
    };
  }

  return {
    isRisky: false,
    riskLevel: 'safe',
    extension: ext,
    reason: 'Standard document/media format',
  };
}

function escapeSieveString(input: string): string {
  return input.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

/**
 * Exports an array of OmniMail Sieve rules into a valid multi-rule RFC 5228 .sieve script.
 */
export function exportSieveRulesScript(rules: SieveRule[]): string {
  const enabledRules = rules.filter((r) => r.enabled);
  const requires = new Set<string>(['fileinto', 'imap4flags']);

  for (const r of enabledRules) {
    if (r.operator === 'regex') requires.add('regex');
    if (r.field === 'body') requires.add('body');
  }

  const lines: string[] = [
    '# Generated by OmniMail Sieve RFC 5228 Exporter',
    `# Active rules: ${enabledRules.length} / ${rules.length}`,
    `require [${Array.from(requires).map((x) => `"${x}"`).join(', ')}];`,
    '',
  ];

  for (const rule of enabledRules) {
    const val = escapeSieveString(rule.value);
    const matchType =
      rule.operator === 'equals' ? ':is' : rule.operator === 'regex' ? ':regex' : ':contains';

    lines.push(`# ${rule.name}`);

    if (rule.field === 'from') {
      lines.push(`if address ${matchType} "From" "${val}" {`);
    } else if (rule.field === 'subject') {
      lines.push(`if header ${matchType} "Subject" "${val}" {`);
    } else if (rule.field === 'body') {
      lines.push(`if body :text ${matchType} "${val}" {`);
    } else if (rule.field === 'hasAttachment') {
      lines.push(`if header :contains "Content-Type" "multipart/mixed" {`);
    } else {
      lines.push(`if header ${matchType} "X-OmniMail-Category" "${val}" {`);
    }

    if (rule.action.type === 'moveToFolder') {
      lines.push(`  fileinto "${escapeSieveString(rule.action.target || 'archive')}";`);
      lines.push('  stop;');
    } else if (rule.action.type === 'setCategory') {
      lines.push(`  fileinto "${escapeSieveString(rule.action.target || 'primary')}";`);
    } else if (rule.action.type === 'markRead') {
      lines.push('  setflag "\\\\Seen";');
    } else if (rule.action.type === 'addStar') {
      lines.push('  addflag "\\\\Flagged";');
    } else if (rule.action.type === 'mute') {
      lines.push('  addflag "$Muted";');
      lines.push('  stop;');
    }

    lines.push('}');
    lines.push('');
  }

  return lines.join('\n');
}
