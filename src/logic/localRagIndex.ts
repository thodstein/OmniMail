/**
 * Offline BM25 Multi-Field Search & Local RAG Retrieval Engine
 * Indexes emails across subject, sender, attachments, and body in Russian & English,
 * ranking the most relevant context chunks for hybrid AI RAG Q&A or offline search.
 */

import { EmailMessage } from '../types/mail';

export interface IndexedDocEntry {
  emailId: string;
  termFreqs: Map<string, number>;
  length: number;
}

export interface LocalRagIndex {
  docs: Map<string, IndexedDocEntry>;
  docFreq: Map<string, number>;
  avgDocLen: number;
  totalDocs: number;
}

export interface RankedRagHit {
  email: EmailMessage;
  score: number;
  matchedTerms: string[];
  excerpt: string;
}

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'that', 'with', 'this', 'from', 'your', 'are', 'was',
  'have', 'has', 'had', 'not', 'but', 'what', 'all', 'were', 'when', 'can',
  'или', 'что', 'это', 'как', 'для', 'при', 'все', 'уже', 'где', 'кто', 'над',
  'под', 'без', 'после', 'про', 'через', 'мне', 'вам', 'нас', 'вас',
]);

export function tokenizeText(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, ' ')
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 && !STOP_WORDS.has(t));
}

export function buildLocalRagIndex(emails: EmailMessage[]): LocalRagIndex {
  const docs = new Map<string, IndexedDocEntry>();
  const docFreq = new Map<string, number>();
  let totalLength = 0;

  for (const msg of emails) {
    const weightedTokens = [
      ...tokenizeText(msg.subject),
      ...tokenizeText(msg.subject),
      ...tokenizeText(msg.subject),
      ...tokenizeText(`${msg.from.name} ${msg.from.email}`),
      ...tokenizeText(`${msg.from.name} ${msg.from.email}`),
      ...tokenizeText(msg.attachments.map((a) => a.name).join(' ')),
      ...tokenizeText(msg.bodyPlain.slice(0, 4000)),
    ];

    const tf = new Map<string, number>();
    for (const tok of weightedTokens) {
      tf.set(tok, (tf.get(tok) || 0) + 1);
    }

    for (const uniqueTok of tf.keys()) {
      docFreq.set(uniqueTok, (docFreq.get(uniqueTok) || 0) + 1);
    }

    docs.set(msg.id, {
      emailId: msg.id,
      termFreqs: tf,
      length: weightedTokens.length || 1,
    });
    totalLength += weightedTokens.length || 1;
  }

  return {
    docs,
    docFreq,
    avgDocLen: emails.length > 0 ? totalLength / emails.length : 1,
    totalDocs: emails.length,
  };
}

export function queryLocalRagIndex(
  emails: EmailMessage[],
  query: string,
  topK = 8,
  existingIndex?: LocalRagIndex
): RankedRagHit[] {
  const index = existingIndex || buildLocalRagIndex(emails);
  const queryTerms = Array.from(new Set(tokenizeText(query)));
  if (queryTerms.length === 0 || emails.length === 0) return [];

  const k1 = 1.5;
  const b = 0.75;
  const emailMap = new Map(emails.map((e) => [e.id, e]));
  const hits: RankedRagHit[] = [];

  for (const doc of index.docs.values()) {
    let score = 0;
    const matchedTerms: string[] = [];

    for (const term of queryTerms) {
      const tf = doc.termFreqs.get(term) || 0;
      if (tf === 0) continue;
      matchedTerms.push(term);
      const df = index.docFreq.get(term) || 0;
      const idf = Math.log((index.totalDocs - df + 0.5) / (df + 0.5) + 1);
      const denom = tf + k1 * (1 - b + b * (doc.length / Math.max(1, index.avgDocLen)));
      score += idf * ((tf * (k1 + 1)) / denom);
    }

    if (score > 0) {
      const email = emailMap.get(doc.emailId);
      if (email) {
        hits.push({
          email,
          score: Number(score.toFixed(3)),
          matchedTerms,
          excerpt: email.previewSnippet || email.bodyPlain.slice(0, 140),
        });
      }
    }
  }

  return hits.sort((a, b) => b.score - a.score).slice(0, topK);
}
