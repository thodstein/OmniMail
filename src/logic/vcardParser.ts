/**
 * Pure RFC 6350 vCard (.vcf) parser & serializer for CardDAV sync and contact backup.
 */

export interface ParsedVCardContact {
  id: string;
  name: string;
  email: string;
  organization: string;
  phone?: string;
  notes?: string;
  source: string;
}

function unescapeVCardValue(val: string): string {
  return val
    .replace(/\\n/gi, '\n')
    .replace(/\\,/g, ',')
    .replace(/\\;/g, ';')
    .replace(/\\\\/g, '\\')
    .trim();
}

export function parseVCardContent(rawVcf: string, sourceLabel = 'CardDAV'): ParsedVCardContact[] {
  if (!rawVcf || !rawVcf.toUpperCase().includes('BEGIN:VCARD')) {
    return [];
  }

  // Unfold RFC 6350 folded lines
  const unfolded = rawVcf.replace(/\r?\n[ \t]/g, '');
  const cards = unfolded.split(/BEGIN:VCARD/i).slice(1);
  const results: ParsedVCardContact[] = [];

  cards.forEach((card, idx) => {
    const body = card.split(/END:VCARD/i)[0] || '';
    const lines = body.split(/\r?\n/);

    let uid = '';
    let fn = '';
    let nField = '';
    let email = '';
    let org = '';
    let phone = '';
    let note = '';

    for (const line of lines) {
      const colonIdx = line.indexOf(':');
      if (colonIdx <= 0) continue;
      const rawKey = line.slice(0, colonIdx).trim().toUpperCase();
      const baseKey = rawKey.split(';')[0].replace(/^ITEM\d+\./, '');
      const value = unescapeVCardValue(line.slice(colonIdx + 1));
      if (!value) continue;

      if (baseKey === 'UID') uid = value;
      else if (baseKey === 'FN' && !fn) fn = value;
      else if (baseKey === 'N' && !nField) {
        const parts = value.split(';').filter(Boolean);
        nField = parts.length >= 2 ? `${parts[1]} ${parts[0]}`.trim() : parts[0] || '';
      } else if (baseKey === 'EMAIL' && !email) {
        const cleaned = value.replace(/^mailto:/i, '').trim();
        if (cleaned.includes('@')) email = cleaned;
      } else if (baseKey === 'ORG' && !org) {
        org = value.split(';').filter(Boolean).join(' · ');
      } else if (baseKey === 'TEL' && !phone) {
        phone = value;
      } else if (baseKey === 'NOTE' && !note) {
        note = value;
      }
    }

    if (!email) return;
    const displayName = fn || nField || email.split('@')[0];
    results.push({
      id: uid || `vcf_${Date.now()}_${idx}`,
      name: displayName,
      email: email.toLowerCase(),
      organization: org || sourceLabel,
      phone: phone || undefined,
      notes: note || undefined,
      source: sourceLabel,
    });
  });

  return results;
}

export function buildVCardExport(contacts: Array<{ name: string; email: string; organization?: string; notes?: string }>): string {
  return contacts
    .map((c) => {
      const lines = [
        'BEGIN:VCARD',
        'VERSION:3.0',
        `FN:${c.name}`,
        `EMAIL;TYPE=INTERNET:${c.email}`,
      ];
      if (c.organization) lines.push(`ORG:${c.organization}`);
      if (c.notes) lines.push(`NOTE:${c.notes.replace(/\r?\n/g, '\\n')}`);
      lines.push('END:VCARD');
      return lines.join('\r\n');
    })
    .join('\r\n');
}
