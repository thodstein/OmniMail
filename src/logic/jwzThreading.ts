/**
 * JWZ Threading Engine
 * Inspired by Jamie Zawinski's classic algorithm adapted in Betterbird and FairEmail.
 */

import { EmailMessage } from '../types/mail';

export interface ThreadNode {
  message: EmailMessage;
  depth: number;
  replies: ThreadNode[];
}

export interface ThreadGroup {
  threadId: string;
  normalizedSubject: string;
  messagesCount: number;
  rootNode: ThreadNode;
  participants: Array<{ name: string; email: string }>;
  lastDate: string;
}

/**
 * Normalizes email subject by stripping repetitive Re:, Fwd:, etc.
 */
export function normalizeSubject(subject: string): string {
  return subject
    .replace(/^(\s*(re|fwd?|aw|wg|vs|antw):\s*)+/gi, '')
    .trim();
}

/**
 * Groups a collection of email messages into conversation threads using JWZ algorithm heuristics.
 */
export function buildJwzThreads(emails: EmailMessage[]): ThreadGroup[] {
  const threadsMap = new Map<string, EmailMessage[]>();

  for (const email of emails) {
    const normSubj = normalizeSubject(email.subject);
    const key = email.threadId || normSubj.toLowerCase();

    if (!threadsMap.has(key)) {
      threadsMap.set(key, []);
    }
    threadsMap.get(key)!.push(email);
  }

  const results: ThreadGroup[] = [];

  for (const [key, msgs] of threadsMap.entries()) {
    // Sort chronologically
    const sorted = [...msgs].sort(
      (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()
    );

    // Collect distinct participants
    const participantsMap = new Map<string, { name: string; email: string }>();
    for (const m of sorted) {
      participantsMap.set(m.from.email.toLowerCase(), m.from);
      for (const t of m.to) {
        participantsMap.set(t.email.toLowerCase(), t);
      }
    }

    // Build hierarchy: first message is root
    const rootMessage = sorted[0];
    const rootNode: ThreadNode = {
      message: rootMessage,
      depth: 0,
      replies: sorted.slice(1).map((m, idx) => ({
        message: m,
        depth: 1,
        replies: []
      }))
    };

    results.push({
      threadId: key,
      normalizedSubject: normalizeSubject(rootMessage.subject),
      messagesCount: sorted.length,
      rootNode,
      participants: Array.from(participantsMap.values()),
      lastDate: sorted[sorted.length - 1].date
    });
  }

  return results.sort(
    (a, b) => new Date(b.lastDate).getTime() - new Date(a.lastDate).getTime()
  );
}
