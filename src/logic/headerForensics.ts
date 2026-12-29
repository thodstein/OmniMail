/**
 * Pure RFC 822 Received-hop forensic parser, newsletter cadence analytics,
 * OpenPGP keyring .asc export, and storage reclamation estimator.
 */

import { EmailMessage, PgpKey } from '../types/mail.ts';

export interface ReceivedHop {
  index: number;
  fromHost: string;
  byHost: string;
  protocol: string;
  timestamp: string;
  raw: string;
}

export interface NewsletterCadenceStats {
  totalIssues: number;
  totalMb: number;
  avgSizeKb: number;
  totalTrackersBlocked: number;
  avgTrackersPerIssue: number;
  withOneClickUnsub: number;
}

export interface StorageSavingsEstimate {
  removedCount: number;
  bytesSaved: number;
  mbSaved: number;
  pctOfActive: number;
}

/**
 * Parses RFC 822 Received header(s) into a structured chronological SMTP hop chain.
 */
export function parseReceivedHops(rawHeaders: Record<string, string>): ReceivedHop[] {
  const receivedEntries = Object.entries(rawHeaders)
    .filter(([k]) => k.toLowerCase().startsWith('received'))
    .map(([, v]) => v.trim())
    .filter(Boolean);

  // Split multi-line entries joined with newlines if multiple hops share one header key
  const lines: string[] = [];
  for (const entry of receivedEntries) {
    if (entry.includes('\nfrom ')) {
      lines.push(...entry.split(/\n(?=from\s)/i).map((s) => s.trim()).filter(Boolean));
    } else {
      lines.push(entry.replace(/\s+/g, ' '));
    }
  }

  // RFC 822 prepends newest hop at top, so reverse to show origin -> destination
  return lines.reverse().map((raw, idx) => {
    const fromMatch = raw.match(/\bfrom\s+([^\s;()]+)/i);
    const byMatch = raw.match(/\bby\s+([^\s;()]+)/i);
    const protoMatch = raw.match(/\bwith\s+([A-Z0-9._-]+)/i);
    const semiIdx = raw.lastIndexOf(';');
    const timestamp = semiIdx >= 0 ? raw.slice(semiIdx + 1).trim() : '';

    return {
      index: idx + 1,
      fromHost: fromMatch?.[1] || 'origin',
      byHost: byMatch?.[1] || 'relay',
      protocol: protoMatch?.[1] || 'SMTP',
      timestamp,
      raw,
    };
  });
}

/**
 * Computes newsletter volume, average footprint, and tracker density statistics.
 */
export function analyzeNewsletterCadence(messages: EmailMessage[]): NewsletterCadenceStats {
  const totalIssues = messages.length;
  if (totalIssues === 0) {
    return {
      totalIssues: 0,
      totalMb: 0,
      avgSizeKb: 0,
      totalTrackersBlocked: 0,
      avgTrackersPerIssue: 0,
      withOneClickUnsub: 0,
    };
  }

  const totalBytes = messages.reduce((acc, m) => acc + m.sizeBytes, 0);
  const totalTrackers = messages.reduce((acc, m) => acc + m.securityRadar.trackingPixelsBlocked, 0);
  const withOneClickUnsub = messages.filter((m) => Boolean(m.unsubscribeHeader)).length;

  return {
    totalIssues,
    totalMb: Number((totalBytes / 1024 / 1024).toFixed(2)),
    avgSizeKb: Math.round(totalBytes / 1024 / totalIssues),
    totalTrackersBlocked: totalTrackers,
    avgTrackersPerIssue: Number((totalTrackers / totalIssues).toFixed(1)),
    withOneClickUnsub,
  };
}

/**
 * Exports configured OpenPGP public keys into a single ASCII-armored .asc keyring backup file.
 */
export function buildPgpKeyringAsc(keys: PgpKey[]): string {
  const header = [
    '# OmniMail Sovereign OpenPGP Public Keyring Export',
    `# Exported keys: ${keys.length}`,
    '',
  ];

  const blocks = keys.map((k) =>
    [
      `# Key: ${k.name} <${k.email}> (${k.type})`,
      `# Fingerprint: ${k.fingerprint}`,
      k.publicKeyArmored.trim(),
      '',
    ].join('\n')
  );

  return [...header, ...blocks].join('\n');
}

/**
 * Estimates exact disk space reclaimed if a set of email IDs were deleted/cleaned.
 */
export function estimateStorageSavings(
  emails: EmailMessage[],
  idsToRemove: string[]
): StorageSavingsEstimate {
  const active = emails.filter((e) => e.folder !== 'trash');
  const totalBytes = active.reduce((acc, e) => acc + e.sizeBytes, 0);
  const removeSet = new Set(idsToRemove);
  const removed = active.filter((e) => removeSet.has(e.id));
  const bytesSaved = removed.reduce((acc, e) => acc + e.sizeBytes, 0);

  return {
    removedCount: removed.length,
    bytesSaved,
    mbSaved: Number((bytesSaved / 1024 / 1024).toFixed(2)),
    pctOfActive: totalBytes > 0 ? Math.round((bytesSaved / totalBytes) * 100) : 0,
  };
}
