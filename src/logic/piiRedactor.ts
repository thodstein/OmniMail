/**
 * Local PII Redaction Engine
 * Inspired by godwit-email/godwit: masks sensitive data locally BEFORE sending
 * email text to cloud LLM endpoints, then restores placeholders in the response.
 */

export interface RedactionEntry {
  token: string;
  original: string;
  category: 'EMAIL' | 'PHONE' | 'CARD' | 'IP' | 'SECRET' | 'DOC_ID' | 'IBAN';
}

export interface RedactionResult {
  redactedText: string;
  entries: RedactionEntry[];
  countsByCategory: Record<string, number>;
}

const PATTERNS: Array<{ category: RedactionEntry['category']; regex: RegExp }> = [
  // API keys / secrets / tokens
  {
    category: 'SECRET',
    regex: /\b(?:AKIA[0-9A-Z]{16}|sk-[a-zA-Z0-9_-]{20,}|ghp_[a-zA-Z0-9]{20,}|AIza[0-9A-Za-z_-]{35})\b/g,
  },
  // Credit cards (13-19 digits with optional spaces/hyphens)
  {
    category: 'CARD',
    regex: /\b(?:\d{4}[-\s]?){3}\d{1,4}\b/g,
  },
  // IBAN
  {
    category: 'IBAN',
    regex: /\b[A-Z]{2}\d{2}[A-Z0-9]{11,30}\b/g,
  },
  // Emails
  {
    category: 'EMAIL',
    regex: /\b[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}\b/g,
  },
  // Phone numbers (international and Russian formats)
  {
    category: 'PHONE',
    regex: /(?:\+?\d{1,3}[\s-]?)?(?:\(\d{3,4}\)[\s-]?)\d{3}[\s-]?\d{2}[\s-]?\d{2}|\+\d{1,3}[\s-]?\d{3}[\s-]?\d{3}[\s-]?\d{2,4}[\s-]?\d{0,2}/g,
  },
  // IPv4 addresses
  {
    category: 'IP',
    regex: /\b(?:(?:25[0-5]|2[0-4]\d|[01]?\d\d?)\.){3}(?:25[0-5]|2[0-4]\d|[01]?\d\d?)\b/g,
  },
  // Russian SNILS (XXX-XXX-XXX XX) or INN (10-12 digits labeled)
  {
    category: 'DOC_ID',
    regex: /\b\d{3}-\d{3}-\d{3}\s\d{2}\b|\b(?:ИНН|INN)[:\s]*\d{10,12}\b/gi,
  },
];

export function redactPii(input: string): RedactionResult {
  const entries: RedactionEntry[] = [];
  const countsByCategory: Record<string, number> = {};
  const valueToToken = new Map<string, string>();
  let redacted = input;

  for (const { category, regex } of PATTERNS) {
    regex.lastIndex = 0;
    redacted = redacted.replace(regex, (match) => {
      // Skip already redacted tokens or short dates
      if (match.startsWith('[REDACTED_')) return match;
      const existing = valueToToken.get(match);
      if (existing) return existing;

      countsByCategory[category] = (countsByCategory[category] || 0) + 1;
      const token = `[REDACTED_${category}_${countsByCategory[category]}]`;
      valueToToken.set(match, token);
      entries.push({ token, original: match, category });
      return token;
    });
  }

  return {
    redactedText: redacted,
    entries,
    countsByCategory,
  };
}

export function restorePii(text: string, entries: RedactionEntry[]): string {
  let restored = text;
  for (const entry of entries) {
    restored = restored.split(entry.token).join(entry.original);
  }
  return restored;
}
