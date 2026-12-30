import { PrivacyAlias } from '../types/mail';
import { scanAttachmentRisk } from './dnsAndTemplates';

export type FollowUpUrgency = 'overdue' | 'due_soon' | 'upcoming';

export interface FollowUpUrgencyInfo {
  urgency: FollowUpUrgency;
  daysDelta: number;
  label: string;
}

/**
 * Classifies a follow-up reminder due date relative to now.
 */
export function classifyFollowUpUrgency(
  dueDateIso: string,
  nowMs: number = Date.now()
): FollowUpUrgencyInfo {
  const dueMs = Date.parse(dueDateIso);
  if (Number.isNaN(dueMs)) {
    return { urgency: 'upcoming', daysDelta: 0, label: 'Scheduled' };
  }
  const diffDays = Math.ceil((dueMs - nowMs) / (24 * 60 * 60 * 1000));
  if (diffDays < 0) {
    const abs = Math.abs(diffDays);
    return { urgency: 'overdue', daysDelta: diffDays, label: `Overdue ${abs}d` };
  }
  if (diffDays <= 1) {
    return {
      urgency: 'due_soon',
      daysDelta: diffDays,
      label: diffDays === 0 ? 'Due today' : 'Due tomorrow',
    };
  }
  return { urgency: 'upcoming', daysDelta: diffDays, label: `In ${diffDays}d` };
}

export interface AttachmentRegistryEntry {
  name: string;
  size: number;
  type: string;
  isTnefExtracted?: boolean;
  fromEmail: string;
  subject: string;
}

/**
 * Computes summary counts & storage totals for the Attachment Vault.
 */
export function computeAttachmentStats(items: AttachmentRegistryEntry[]): {
  totalCount: number;
  totalMb: number;
  riskyCount: number;
  tnefCount: number;
} {
  let totalBytes = 0;
  let riskyCount = 0;
  let tnefCount = 0;
  for (const item of items) {
    totalBytes += item.size || 0;
    if (scanAttachmentRisk(item.name).isRisky) riskyCount++;
    if (item.isTnefExtracted) tnefCount++;
  }
  return {
    totalCount: items.length,
    totalMb: Number((totalBytes / (1024 * 1024)).toFixed(2)),
    riskyCount,
    tnefCount,
  };
}

function escapeCsvCell(value: string | number): string {
  let s = String(value ?? '');
  // Neutralize spreadsheet formula injection (CSV injection)
  if (/^[=+\-@\t\r]/.test(s)) {
    s = `'${s}`;
  }
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

/**
 * Exports attachment metadata as an RFC 4180 CSV registry safe for spreadsheet import.
 */
export function exportAttachmentsRegistryCsv(items: AttachmentRegistryEntry[]): string {
  const header = ['Filename', 'SizeBytes', 'MimeType', 'RiskLevel', 'TnefExtracted', 'SenderEmail', 'Subject'].join(',');
  const rows = items.map((item) => {
    const risk = scanAttachmentRisk(item.name);
    return [
      escapeCsvCell(item.name),
      escapeCsvCell(item.size),
      escapeCsvCell(item.type || 'application/octet-stream'),
      escapeCsvCell(risk.riskLevel),
      escapeCsvCell(item.isTnefExtracted ? 'yes' : 'no'),
      escapeCsvCell(item.fromEmail),
      escapeCsvCell(item.subject),
    ].join(',');
  });
  return [header, ...rows].join('\n');
}

const VALID_PROVIDERS = new Set<PrivacyAlias['provider']>([
  'SimpleLogin',
  'Addy.io',
  'ForwardEmail',
  'suffix',
]);
const EMAIL_RE = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;

/**
 * Strictly validates and imports an Alias Shield JSON backup.
 */
export function parseAliasesImportJson(
  raw: string,
  defaultTargetAccountId: string
): { aliases: PrivacyAlias[]; error?: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { aliases: [], error: 'Invalid JSON file.' };
  }
  const list = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object' && Array.isArray((parsed as Record<string, unknown>).aliases)
    ? ((parsed as Record<string, unknown>).aliases as unknown[])
    : null;
  if (!list) {
    return { aliases: [], error: 'Expected a JSON array of aliases or an object with an "aliases" array.' };
  }
  const out: PrivacyAlias[] = [];
  for (let i = 0; i < list.length; i++) {
    const entry = list[i];
    if (!entry || typeof entry !== 'object') continue;
    const obj = entry as Record<string, unknown>;
    const address = typeof obj.address === 'string' ? obj.address.trim() : '';
    const label = typeof obj.label === 'string' ? obj.label.trim() : '';
    if (!EMAIL_RE.test(address) || !label) continue;
    const rawProvider = typeof obj.provider === 'string' ? obj.provider : 'SimpleLogin';
    const provider: PrivacyAlias['provider'] = VALID_PROVIDERS.has(rawProvider as PrivacyAlias['provider'])
      ? (rawProvider as PrivacyAlias['provider'])
      : 'SimpleLogin';
    out.push({
      id: typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : `alias_imp_${Date.now()}_${i}`,
      address,
      label: label.slice(0, 64),
      provider,
      targetAccountId:
        typeof obj.targetAccountId === 'string' && obj.targetAccountId.trim()
          ? obj.targetAccountId.trim()
          : defaultTargetAccountId,
      active: typeof obj.active === 'boolean' ? obj.active : true,
      emailsReceived: typeof obj.emailsReceived === 'number' && obj.emailsReceived >= 0 ? Math.floor(obj.emailsReceived) : 0,
      createdAt: typeof obj.createdAt === 'string' ? obj.createdAt : new Date().toISOString(),
    });
  }
  if (out.length === 0) {
    return { aliases: [], error: 'No valid alias entries found in backup.' };
  }
  return { aliases: out };
}
