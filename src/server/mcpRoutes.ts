/**
 * Real Model Context Protocol (MCP) Server using official `@modelcontextprotocol/sdk`.
 * Exposes OmniMail tools via:
 *   - POST /mcp  (Streamable HTTP MCP endpoint for Claude Desktop / Cursor / external agents)
 *   - GET  /api/mcp/tools
 *   - POST /api/mcp/context  (syncs current active mailbox snapshot into server memory)
 *   - POST /api/mcp/call     (executes real MCP tool against live mailbox index)
 */

import type { Express } from 'express';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { z } from 'zod';
import { create, insertMultiple, search } from '@orama/orama';

export interface McpMailSnapshot {
  id: string;
  threadId?: string;
  subject: string;
  from: { name: string; email: string };
  to?: Array<{ name?: string; email: string }>;
  date: string;
  folder?: string;
  previewSnippet?: string;
  bodyPlain: string;
  attachments?: Array<{ name: string; size?: number; type?: string }>;
  securityRadar?: { dkim?: string; spf?: string; dmarc?: string; trackingPixelsBlocked?: number };
}

export interface McpDraftItem {
  id: string;
  to: string;
  subject: string;
  body: string;
  createdAt: string;
  status: 'pending_approval';
}

// Ephemeral in-memory mailbox snapshot (zero disk persistence, zero leaks)
let mailboxSnapshot: McpMailSnapshot[] = [];
let pendingDrafts: McpDraftItem[] = [];

const DEADLINE_RE =
  /(\b\d{4}-\d{2}-\d{2}(?:[T\s]\d{2}:\d{2})?\b|\b\d{1,2}\.\d{1,2}\.\d{4}\b|\b\d{1,2}\s+(?:января|февраля|марта|апреля|мая|июня|июля|августа|сентября|октября|ноября|декабря|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-zа-я]*\b|\b(?:до|by|deadline|срок|рейс|flight|eta|встреча|meeting)\b[^.!?\n]{0,80})/gi;

async function runSearchEmails(query: string, limit = 10) {
  const cleanQuery = query.trim();
  if (!cleanQuery || mailboxSnapshot.length === 0) {
    return { status: 'success', tool: 'omnimail.search_emails', query: cleanQuery, total_matches: 0, results: [] };
  }
  const db = create({
    schema: {
      id: 'string',
      subject: 'string',
      fromName: 'string',
      fromEmail: 'string',
      body: 'string',
    },
  });
  await insertMultiple(
    db,
    mailboxSnapshot.map((m) => ({
      id: m.id,
      subject: m.subject || '',
      fromName: m.from?.name || '',
      fromEmail: m.from?.email || '',
      body: (m.bodyPlain || m.previewSnippet || '').slice(0, 6000),
    }))
  );
  const byId = new Map(mailboxSnapshot.map((m) => [m.id, m]));
  const res = await search(db, {
    term: cleanQuery,
    properties: ['subject', 'fromName', 'fromEmail', 'body'],
    boost: { subject: 3, fromName: 2, fromEmail: 2, body: 1 },
    tolerance: 1,
    limit: Math.min(Math.max(1, limit), 30),
  });
  let results = res.hits
    .map((h) => {
      const m = byId.get(String((h.document as { id?: string }).id || ''));
      if (!m) return null;
      return {
        id: m.id,
        threadId: m.threadId,
        subject: m.subject,
        from: m.from,
        date: m.date,
        score: Number(h.score.toFixed(3)),
        snippet: (m.previewSnippet || m.bodyPlain || '').slice(0, 220),
      };
    })
    .filter(Boolean);

  // Orama's default tokenizer targets ASCII/Latin words; run Unicode-aware scoring for Cyrillic/mixed queries
  if (results.length === 0) {
    const tokens = cleanQuery
      .toLowerCase()
      .split(/[^\p{L}\p{N}]+/u)
      .filter((t) => t.length >= 2);
    if (tokens.length > 0) {
      results = mailboxSnapshot
        .map((m) => {
          const subj = (m.subject || '').toLowerCase();
          const fromStr = `${m.from?.name || ''} ${m.from?.email || ''}`.toLowerCase();
          const bodyStr = (m.bodyPlain || m.previewSnippet || '').toLowerCase();
          let score = 0;
          for (const tok of tokens) {
            if (subj.includes(tok)) score += 3;
            if (fromStr.includes(tok)) score += 2;
            if (bodyStr.includes(tok)) score += 1;
          }
          if (score === 0) return null;
          return {
            id: m.id,
            threadId: m.threadId,
            subject: m.subject,
            from: m.from,
            date: m.date,
            score,
            snippet: (m.previewSnippet || m.bodyPlain || '').slice(0, 220),
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null)
        .sort((a, b) => b.score - a.score)
        .slice(0, Math.min(Math.max(1, limit), 30));
    }
  }

  return {
    status: 'success',
    tool: 'omnimail.search_emails',
    query: cleanQuery,
    indexed_emails: mailboxSnapshot.length,
    total_matches: results.length,
    results,
  };
}

function runSummarizeThread(targetId?: string) {
  const email =
    (targetId && mailboxSnapshot.find((m) => m.id === targetId || m.threadId === targetId)) || mailboxSnapshot[0];
  if (!email) {
    return { status: 'empty', tool: 'omnimail.summarize_thread', message: 'No emails loaded in MCP context yet.' };
  }
  const threadMsgs = mailboxSnapshot.filter((m) => (email.threadId ? m.threadId === email.threadId : m.id === email.id));
  const combined = threadMsgs
    .map((m) => m.bodyPlain || m.previewSnippet || '')
    .join('\n')
    .replace(/\r/g, '');
  const sentences = combined
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 20 && s.length <= 260);

  return {
    status: 'success',
    tool: 'omnimail.summarize_thread',
    target_thread: email.threadId || email.id,
    subject: email.subject,
    message_count: threadMsgs.length,
    key_points: sentences.slice(0, 5),
    participants: Array.from(new Set(threadMsgs.map((m) => m.from?.email).filter(Boolean))),
    security_radar: {
      dkim: email.securityRadar?.dkim || 'unknown',
      spf: email.securityRadar?.spf || 'unknown',
      dmarc: email.securityRadar?.dmarc || 'unknown',
      tracking_pixels_neutralized: email.securityRadar?.trackingPixelsBlocked || 0,
    },
  };
}

function runExtractDeadlines() {
  const detected: Array<{
    type: string;
    excerpt: string;
    subject: string;
    date: string;
    source_message_id: string;
  }> = [];

  for (const m of mailboxSnapshot) {
    const text = `${m.subject}\n${m.bodyPlain || m.previewSnippet || ''}`;
    const matches = text.match(DEADLINE_RE) || [];
    const seen = new Set<string>();
    for (const raw of matches) {
      const cleaned = raw.replace(/\s+/g, ' ').trim();
      if (cleaned.length < 6 || seen.has(cleaned.toLowerCase())) continue;
      seen.add(cleaned.toLowerCase());
      const lower = cleaned.toLowerCase();
      const type =
        lower.includes('рейс') || lower.includes('flight')
          ? 'travel'
          : lower.includes('достав') || lower.includes('сдэк') || lower.includes('eta')
          ? 'delivery'
          : lower.includes('встреч') || lower.includes('meeting')
          ? 'meeting'
          : 'deadline';
      detected.push({
        type,
        excerpt: cleaned.slice(0, 140),
        subject: m.subject,
        date: m.date,
        source_message_id: m.id,
      });
      if (detected.length >= 25) break;
    }
    if (detected.length >= 25) break;
  }

  return {
    status: 'success',
    tool: 'omnimail.extract_deadlines',
    scanned_emails: mailboxSnapshot.length,
    total_events: detected.length,
    detected_events: detected,
  };
}

function runCreateDraft(to: string, subject: string, body: string) {
  const secretLeak = /(?:sk-[A-Za-z0-9]{16,}|AIza[0-9A-Za-z_-]{20,}|AKIA[0-9A-Z]{16}|BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY)/i.test(
    body
  );
  const draft: McpDraftItem = {
    id: `mcp_draft_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    to: to.trim() || 'recipient@example.com',
    subject: subject.trim() || 'Draft from MCP Agent',
    body: body.trim(),
    createdAt: new Date().toISOString(),
    status: 'pending_approval',
  };
  pendingDrafts = [draft, ...pendingDrafts].slice(0, 20);

  return {
    status: 'action_required',
    requires_human_approval: true,
    tool: 'omnimail.create_draft',
    secret_leak_detected: secretLeak,
    action: secretLeak
      ? 'Blocked automatic send: potential secret detected in draft body. Human review required.'
      : 'Queued draft for Human-in-the-Loop approval before sending.',
    draft_preview: draft,
  };
}

export function createOmniMailMcpServer(): McpServer {
  const server = new McpServer({
    name: 'omnimail-sovereign',
    version: '2.0.0',
  });

  server.tool(
    'omnimail_search_emails',
    'Typo-tolerant Orama full-text search across active OmniMail emails.',
    { query: z.string().min(1), limit: z.number().int().min(1).max(30).optional() },
    async ({ query, limit }) => {
      const result = await runSearchEmails(query, limit);
      return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
    }
  );

  server.tool(
    'omnimail_summarize_thread',
    'Generate a structured brief for a thread or email by id/threadId.',
    { threadId: z.string().optional() },
    async ({ threadId }) => {
      const result = runSummarizeThread(threadId);
      return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
    }
  );

  server.tool(
    'omnimail_extract_deadlines',
    'Extract dates, flights, deliveries, meetings, and deadlines from loaded emails.',
    {},
    async () => {
      const result = runExtractDeadlines();
      return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
    }
  );

  server.tool(
    'omnimail_create_draft',
    'Queue an outgoing draft message for human-in-the-loop review with secret-leak scanning.',
    {
      to: z.string().min(3),
      subject: z.string().min(1),
      body: z.string().min(1),
    },
    async ({ to, subject, body }) => {
      const result = runCreateDraft(to, subject, body);
      return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
    }
  );

  return server;
}

export const MCP_TOOL_CATALOG = [
  {
    id: 'search',
    name: 'omnimail_search_emails',
    description: 'Typo-tolerant Orama full-text search across live synced emails.',
    requiresApproval: false,
  },
  {
    id: 'summarize',
    name: 'omnimail_summarize_thread',
    description: 'Structured thread brief with participants and DKIM/SPF/DMARC status.',
    requiresApproval: false,
  },
  {
    id: 'deadlines',
    name: 'omnimail_extract_deadlines',
    description: 'Extract real deadlines, flight references, deliveries, and meeting cues.',
    requiresApproval: false,
  },
  {
    id: 'draft',
    name: 'omnimail_create_draft',
    description: 'Queue draft with secret-leak guardrail (Human-in-the-Loop approval required).',
    requiresApproval: true,
  },
];

export function registerMcpRoutes(app: Express): void {
  // Official MCP Streamable HTTP endpoint for Claude Desktop / Cursor / external agents
  app.post('/mcp', async (req, res) => {
    const server = createOmniMailMcpServer();
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
    });
    res.on('close', () => {
      void transport.close();
      void server.close();
    });
    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (err: unknown) {
      if (!res.headersSent) {
        res.status(500).json({
          jsonrpc: '2.0',
          error: { code: -32603, message: err instanceof Error ? err.message : 'MCP transport error' },
          id: null,
        });
      }
    }
  });

  app.get('/api/mcp/tools', (_req, res) => {
    res.json({
      ok: true,
      protocol: 'MCP 2025-03-26 (Streamable HTTP)',
      endpoint: '/mcp',
      sdk: '@modelcontextprotocol/sdk',
      indexedEmails: mailboxSnapshot.length,
      pendingDrafts: pendingDrafts.length,
      tools: MCP_TOOL_CATALOG,
    });
  });

  app.post('/api/mcp/context', (req, res) => {
    const { emails } = req.body as { emails?: McpMailSnapshot[] };
    if (!Array.isArray(emails)) {
      res.status(400).json({ ok: false, error: 'emails array required.' });
      return;
    }
    mailboxSnapshot = emails.slice(0, 200).map((m) => ({
      id: String(m.id || ''),
      threadId: m.threadId ? String(m.threadId) : undefined,
      subject: String(m.subject || '').slice(0, 300),
      from: {
        name: String(m.from?.name || '').slice(0, 120),
        email: String(m.from?.email || '').slice(0, 200),
      },
      date: String(m.date || ''),
      folder: m.folder ? String(m.folder) : undefined,
      previewSnippet: String(m.previewSnippet || '').slice(0, 400),
      bodyPlain: String(m.bodyPlain || '').slice(0, 8000),
      attachments: Array.isArray(m.attachments) ? m.attachments.slice(0, 20) : [],
      securityRadar: m.securityRadar,
    }));
    res.json({ ok: true, indexedEmails: mailboxSnapshot.length });
  });

  app.post('/api/mcp/call', async (req, res) => {
    const { tool, args, emails } = req.body as {
      tool?: string;
      args?: Record<string, unknown>;
      emails?: McpMailSnapshot[];
    };

    if (Array.isArray(emails) && emails.length > 0) {
      mailboxSnapshot = emails.slice(0, 200);
    }

    try {
      if (tool === 'search' || tool === 'omnimail_search_emails') {
        const result = await runSearchEmails(String(args?.query || ''), Number(args?.limit || 10));
        res.json({ ok: true, result });
        return;
      }
      if (tool === 'summarize' || tool === 'omnimail_summarize_thread') {
        const result = runSummarizeThread(args?.threadId ? String(args.threadId) : undefined);
        res.json({ ok: true, result });
        return;
      }
      if (tool === 'deadlines' || tool === 'omnimail_extract_deadlines') {
        const result = runExtractDeadlines();
        res.json({ ok: true, result });
        return;
      }
      if (tool === 'draft' || tool === 'omnimail_create_draft') {
        const result = runCreateDraft(
          String(args?.to || ''),
          String(args?.subject || ''),
          String(args?.body || '')
        );
        res.json({ ok: true, result });
        return;
      }
      res.status(400).json({ ok: false, error: `Unknown MCP tool: ${String(tool)}` });
    } catch (err: unknown) {
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'MCP execution failed.' });
    }
  });
}
