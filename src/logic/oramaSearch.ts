/**
 * Real Orama Full-Text & Fuzzy Search Engine (@orama/orama)
 * Replaces simple keyword matching with typo-tolerant BM25+ search across emails and documents.
 */

import { create, insertMultiple, search, type AnyOrama } from '@orama/orama';
import type { EmailMessage } from '../types/mail';
import type { AttachedDocument } from './documentIntelligence';

export interface OramaMailHit {
  email: EmailMessage;
  score: number;
  excerpt: string;
}

export interface OramaDocHit {
  doc: AttachedDocument;
  score: number;
}

function buildExcerpt(text: string, query: string): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  const firstToken = query.toLowerCase().split(/\s+/).find((t) => t.length >= 2);
  if (!firstToken) return clean.slice(0, 180);
  const idx = clean.toLowerCase().indexOf(firstToken);
  if (idx === -1) return clean.slice(0, 180);
  const start = Math.max(0, idx - 50);
  const end = Math.min(clean.length, idx + 130);
  return `${start > 0 ? '…' : ''}${clean.slice(start, end)}${end < clean.length ? '…' : ''}`;
}

export async function buildOramaMailIndex(emails: EmailMessage[]): Promise<AnyOrama> {
  const db = create({
    schema: {
      id: 'string',
      subject: 'string',
      fromName: 'string',
      fromEmail: 'string',
      folder: 'string',
      category: 'string',
      attachmentsText: 'string',
      body: 'string',
    },
  });

  if (emails.length > 0) {
    await insertMultiple(
      db,
      emails.map((m) => ({
        id: m.id,
        subject: m.subject || '',
        fromName: m.from?.name || '',
        fromEmail: m.from?.email || '',
        folder: m.folder || '',
        category: m.category || '',
        attachmentsText: (m.attachments || []).map((a) => a.name).join(' '),
        body: (m.bodyPlain || m.previewSnippet || '').slice(0, 6000),
      }))
    );
  }
  return db;
}

export async function searchOramaMail(
  emails: EmailMessage[],
  query: string,
  options?: { limit?: number; tolerance?: number; existingDb?: AnyOrama }
): Promise<OramaMailHit[]> {
  const trimmed = query.trim();
  if (!trimmed || emails.length === 0) return [];
  const db = options?.existingDb || (await buildOramaMailIndex(emails));
  const map = new Map(emails.map((e) => [e.id, e]));

  const result = await search(db, {
    term: trimmed,
    properties: ['subject', 'fromName', 'fromEmail', 'attachmentsText', 'body'],
    boost: { subject: 3.5, fromName: 2, fromEmail: 2, attachmentsText: 1.5, body: 1 },
    tolerance: options?.tolerance ?? 1,
    limit: options?.limit ?? 12,
  });

  const hits: OramaMailHit[] = [];
  for (const hit of result.hits) {
    const id = String((hit.document as { id?: string }).id || '');
    const email = map.get(id);
    if (!email) continue;
    hits.push({
      email,
      score: Number(hit.score.toFixed(3)),
      excerpt: buildExcerpt(email.bodyPlain || email.previewSnippet || email.subject, trimmed),
    });
  }
  if (hits.length === 0) {
    const tokens = trimmed
      .toLowerCase()
      .split(/[^\p{L}\p{N}]+/u)
      .filter((t) => t.length >= 2);
    if (tokens.length > 0) {
      for (const email of emails) {
        const subj = (email.subject || '').toLowerCase();
        const fromStr = `${email.from?.name || ''} ${email.from?.email || ''}`.toLowerCase();
        const bodyStr = (email.bodyPlain || email.previewSnippet || '').toLowerCase();
        let score = 0;
        for (const tok of tokens) {
          if (subj.includes(tok)) score += 3.5;
          if (fromStr.includes(tok)) score += 2;
          if (bodyStr.includes(tok)) score += 1;
        }
        if (score > 0) {
          hits.push({
            email,
            score,
            excerpt: buildExcerpt(email.bodyPlain || email.previewSnippet || email.subject, trimmed),
          });
        }
      }
      hits.sort((a, b) => b.score - a.score);
      return hits.slice(0, options?.limit ?? 12);
    }
  }
  return hits;
}

export async function searchOramaDocs(
  docs: AttachedDocument[],
  query: string,
  limit = 10
): Promise<OramaDocHit[]> {
  const trimmed = query.trim();
  if (!trimmed || docs.length === 0) return [];

  const db = create({
    schema: {
      id: 'string',
      name: 'string',
      category: 'string',
      content: 'string',
    },
  });
  await insertMultiple(
    db,
    docs.map((d) => ({
      id: d.id,
      name: d.name || '',
      category: d.category || '',
      content: (d.text || d.textSnippet || '').slice(0, 12000),
    }))
  );

  const map = new Map(docs.map((d) => [d.id, d]));
  const result = await search(db, {
    term: trimmed,
    properties: ['name', 'category', 'content'],
    boost: { name: 3, category: 1.5, content: 1 },
    tolerance: 1,
    limit,
  });

  return result.hits
    .map((h) => {
      const doc = map.get(String((h.document as { id?: string }).id || ''));
      if (!doc) return null;
      return { doc, score: Number(h.score.toFixed(3)) };
    })
    .filter((x): x is OramaDocHit => x !== null);
}
