import { apiFetch, apiUrl } from '../services/apiClient';
import React, { useEffect, useState } from 'react';
import {
  Bot,
  Play,
  ShieldAlert,
  CheckCircle2,
  Copy,
  Check,
  X,
  RefreshCw,
  AlertTriangle,
  Link2,
} from 'lucide-react';
import { EmailMessage } from '../types/mail';

interface McpServerModalProps {
  isOpen: boolean;
  onClose: () => void;
  emails: EmailMessage[];
}

interface McpToolMeta {
  id: 'search' | 'summarize' | 'deadlines' | 'draft' | 'drafts';
  name: string;
  description: string;
  requiresApproval: boolean;
}

export const McpServerModal: React.FC<McpServerModalProps> = ({
  isOpen,
  onClose,
  emails,
}) => {
  const [selectedTool, setSelectedTool] = useState<'search' | 'summarize' | 'deadlines' | 'draft' | 'drafts'>('search');
  const [queryInput, setQueryInput] = useState('');
  const [threadIdInput, setThreadIdInput] = useState('');
  const [draftTo, setDraftTo] = useState('');
  const [draftSubject, setDraftSubject] = useState('');
  const [draftBody, setDraftBody] = useState('');
  const [tools, setTools] = useState<McpToolMeta[]>([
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
  ]);
  const [serverMeta, setServerMeta] = useState<{
    protocol: string;
    endpoint: string;
    sdk: string;
    indexedEmails: number;
  } | null>(null);
  const [toolResult, setToolResult] = useState<unknown>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isRunning, setIsRunning] = useState(false);
  const [isSyncingCtx, setIsSyncingCtx] = useState(false);
  const [copied, setCopied] = useState(false);
  const [copiedConfig, setCopiedConfig] = useState(false);
  const [drafts, setDrafts] = useState<
    Array<{ id: string; to: string; subject: string; body: string; createdAt: string; status: string }>
  >([]);
  const [draftsBusy, setDraftsBusy] = useState(false);

  const loadDrafts = async () => {
    try {
      const res = await apiFetch('/api/mcp/drafts');
      const json = (await res.json()) as {
        ok?: boolean;
        drafts?: Array<{ id: string; to: string; subject: string; body: string; createdAt: string; status: string }>;
      };
      if (res.ok && json.ok && Array.isArray(json.drafts)) setDrafts(json.drafts);
    } catch {
      // Offline / server unavailable.
    }
  };

  const decideDraft = async (id: string, decision: 'approve' | 'reject') => {
    setDraftsBusy(true);
    try {
      const res = await apiFetch(`/api/mcp/drafts/${encodeURIComponent(id)}/${decision}`, { method: 'POST' });
      const json = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) throw new Error(json.error || `Draft ${decision} failed.`);
      await loadDrafts();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : `Draft ${decision} failed.`);
    } finally {
      setDraftsBusy(false);
    }
  };

  const compactEmails = emails.slice(0, 150).map((e) => ({
    id: e.id,
    threadId: e.threadId,
    subject: e.subject,
    from: e.from,
    date: e.date,
    folder: e.folder,
    previewSnippet: e.previewSnippet,
    bodyPlain: e.bodyPlain.slice(0, 6000),
    attachments: e.attachments.map((a) => ({ name: a.name, size: a.size, type: a.type })),
    securityRadar: {
      dkim: e.securityRadar?.dkim,
      spf: e.securityRadar?.spf,
      dmarc: e.securityRadar?.dmarc,
      trackingPixelsBlocked: e.securityRadar?.trackingPixelsBlocked || 0,
    },
  }));

  const syncContextToServer = async () => {
    setIsSyncingCtx(true);
    try {
      const res = await apiFetch('/api/mcp/context', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ emails: compactEmails }),
      });
      const json = (await res.json()) as { ok?: boolean; indexedEmails?: number };
      if (json.ok) {
        setServerMeta((prev) =>
          prev
            ? { ...prev, indexedEmails: json.indexedEmails ?? compactEmails.length }
            : {
                protocol: 'MCP 2025-03-26 (Streamable HTTP)',
                endpoint: '/mcp',
                sdk: '@modelcontextprotocol/sdk',
                indexedEmails: json.indexedEmails ?? compactEmails.length,
              }
        );
      }
    } catch {
      // ignore offline
    } finally {
      setIsSyncingCtx(false);
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg(null);
    if (!queryInput && emails[0]?.subject) {
      const firstWord = emails[0].subject.split(/\s+/).find((w) => w.length >= 4) || '';
      setQueryInput(firstWord);
    }
    if (!threadIdInput && emails[0]?.id) {
      setThreadIdInput(emails[0].id);
    }
    void apiFetch('/api/mcp/tools')
      .then((r) => r.json())
      .then((data: { ok?: boolean; protocol?: string; endpoint?: string; sdk?: string; indexedEmails?: number; tools?: McpToolMeta[] }) => {
        if (data.ok) {
          if (Array.isArray(data.tools)) setTools(data.tools);
          setServerMeta({
            protocol: data.protocol || 'MCP 2025-03-26 (Streamable HTTP)',
            endpoint: data.endpoint || '/mcp',
            sdk: data.sdk || '@modelcontextprotocol/sdk',
            indexedEmails: data.indexedEmails || 0,
          });
        }
      })
      .catch(() => {});
    void syncContextToServer();
    void loadDrafts();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, emails.length]);

  if (!isOpen) return null;

  const mcpFullUrl = apiUrl('/mcp');

  const handleExecuteTool = async () => {
    setIsRunning(true);
    setErrorMsg(null);
    setToolResult(null);

    try {
      const args: Record<string, unknown> =
        selectedTool === 'search'
          ? { query: queryInput.trim() || 'OmniMail', limit: 12 }
          : selectedTool === 'summarize'
          ? { threadId: threadIdInput.trim() || undefined }
          : selectedTool === 'draft'
          ? {
              to: draftTo.trim() || emails[0]?.from.email || 'recipient@example.com',
              subject: draftSubject.trim() || `Re: ${emails[0]?.subject || 'Follow-up'}`,
              body: draftBody.trim() || 'Draft created via OmniMail MCP Server.',
            }
          : {};

      const res = await apiFetch('/api/mcp/call', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tool: selectedTool,
          args,
          emails: compactEmails,
        }),
      });
      const json = (await res.json()) as { ok?: boolean; result?: unknown; error?: string };
      if (!res.ok || !json.ok) {
        throw new Error(json.error || `MCP server error (HTTP ${res.status})`);
      }
      setToolResult(json.result);
      if (selectedTool === 'draft') {
        await loadDrafts();
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to execute MCP tool.');
    } finally {
      setIsRunning(false);
    }
  };

  const handleCopyResult = () => {
    if (!toolResult) return;
    void navigator.clipboard.writeText(JSON.stringify(toolResult, null, 2));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleCopyMcpConfig = () => {
    const snippet = JSON.stringify(
      {
        mcpServers: {
          'omnimail-sovereign': {
            type: 'http',
            url: mcpFullUrl,
          },
        },
      },
      null,
      2
    );
    void navigator.clipboard.writeText(snippet);
    setCopiedConfig(true);
    setTimeout(() => setCopiedConfig(false), 2000);
  };

  return (
    <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
      <div className="w-full max-w-3xl bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="p-4 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-indigo-600/20 border border-indigo-500/30 flex items-center justify-center text-indigo-400">
              <Bot className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-sm font-bold text-slate-100">
                  Model Context Protocol (MCP) Server
                </h3>
                <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-emerald-950 text-emerald-300 border border-emerald-700/50">
                  LIVE · {serverMeta?.indexedEmails ?? emails.length} EMAILS
                </span>
              </div>
              <p className="text-[11px] text-slate-400 font-mono">
                {serverMeta?.sdk || '@modelcontextprotocol/sdk'} · Streamable HTTP: {serverMeta?.endpoint || '/mcp'}
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            aria-label="Close MCP Server modal"
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {/* External Agent Connection Banner */}
          <div className="p-3 rounded-xl bg-slate-950/90 border border-slate-800 flex items-center justify-between gap-3 flex-wrap">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-200">
                <Link2 className="w-3.5 h-3.5 text-indigo-400" />
                <span>Connect Claude Desktop, Cursor or External Agents</span>
              </div>
              <div className="text-[11px] font-mono text-slate-400 truncate mt-0.5">{mcpFullUrl}</div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={syncContextToServer}
                disabled={isSyncingCtx}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 border border-slate-700 disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isSyncingCtx ? 'animate-spin' : ''}`} />
                <span>Sync Index</span>
              </button>
              <button
                type="button"
                onClick={handleCopyMcpConfig}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-indigo-600/20 hover:bg-indigo-600/30 text-xs text-indigo-300 border border-indigo-500/40"
              >
                {copiedConfig ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedConfig ? 'Copied JSON' : 'Copy Client Config'}</span>
              </button>
            </div>
          </div>

          {/* Tool selector */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {tools.map((t) => (
              <button
                key={t.id}
                onClick={() => {
                  setSelectedTool(t.id);
                  setToolResult(null);
                  setErrorMsg(null);
                }}
                className={`p-2.5 rounded-xl border text-left transition-all ${
                  selectedTool === t.id
                    ? 'bg-indigo-950/60 border-indigo-500/60 shadow-sm'
                    : 'bg-slate-950/60 border-slate-800/80 hover:border-slate-700'
                }`}
              >
                <div className="text-xs font-semibold font-mono text-slate-200 truncate">
                  {t.name.replace(/^omnimail_/, '')}
                </div>
                <div className="text-[10px] text-slate-400 line-clamp-2 mt-0.5">{t.description}</div>
              </button>
            ))}
          </div>

          {/* Tool Parameters & Execution Bar */}
          <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 space-y-3">
            <div className="flex items-center justify-between text-xs text-slate-300">
              <span className="font-semibold font-mono">
                Tool: {tools.find((t) => t.id === selectedTool)?.name}
              </span>
              <span className="text-[10px] font-mono text-slate-400">
                Human-in-the-Loop: {selectedTool === 'draft' ? 'REQUIRED' : 'READ-ONLY'}
              </span>
            </div>

            {selectedTool === 'search' && (
              <input
                type="text"
                value={queryInput}
                onChange={(e) => setQueryInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void handleExecuteTool();
                }}
                placeholder="Query live Orama full-text index (typo-tolerant)..."
                className="w-full bg-slate-900 border border-slate-800 rounded-lg px-3 py-1.5 text-xs text-slate-200 outline-none focus:border-indigo-500"
              />
            )}

            {selectedTool === 'summarize' && (
              <select
                value={threadIdInput}
                onChange={(e) => setThreadIdInput(e.target.value)}
                className="w-full bg-slate-900 border border-slate-800 rounded-lg px-3 py-1.5 text-xs text-slate-200 outline-none focus:border-indigo-500"
              >
                {emails.slice(0, 40).map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.subject || '(No subject)'} — {m.from.email}
                  </option>
                ))}
              </select>
            )}

            {selectedTool === 'draft' && (
              <div className="space-y-2">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="email"
                    value={draftTo}
                    onChange={(e) => setDraftTo(e.target.value)}
                    placeholder="Recipient email"
                    className="bg-slate-900 border border-slate-800 rounded-lg px-3 py-1.5 text-xs text-slate-200 outline-none focus:border-indigo-500"
                  />
                  <input
                    type="text"
                    value={draftSubject}
                    onChange={(e) => setDraftSubject(e.target.value)}
                    placeholder="Subject"
                    className="bg-slate-900 border border-slate-800 rounded-lg px-3 py-1.5 text-xs text-slate-200 outline-none focus:border-indigo-500"
                  />
                </div>
                <textarea
                  rows={3}
                  value={draftBody}
                  onChange={(e) => setDraftBody(e.target.value)}
                  placeholder="Draft body (scanned for leaked keys/secrets before queuing)..."
                  className="w-full bg-slate-900 border border-slate-800 rounded-lg px-3 py-1.5 text-xs text-slate-200 outline-none focus:border-indigo-500 resize-none"
                />
              </div>
            )}

            <div className="flex justify-between items-center pt-1 gap-3">
              <span className="text-[11px] text-slate-400">
                Calls live Express MCP route <code className="text-indigo-300">/api/mcp/call</code> (Orama index).
              </span>
              <button
                onClick={() => void handleExecuteTool()}
                disabled={isRunning}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-medium text-xs shadow transition-all active:scale-95 disabled:opacity-50 shrink-0"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>{isRunning ? 'Executing...' : 'Invoke Tool'}</span>
              </button>
            </div>
          </div>

          {errorMsg && (
            <div className="p-3 rounded-lg bg-red-950/40 border border-red-700/50 text-xs text-red-200 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* JSON Result Console */}
          {toolResult !== null && (
            <div className="rounded-xl bg-slate-950 border border-slate-800 overflow-hidden">
              <div className="h-8 bg-slate-900 border-b border-slate-800 px-3 flex items-center justify-between text-xs text-slate-400">
                <span className="font-mono text-[11px] text-emerald-400 flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Live MCP Response (HTTP 200)</span>
                </span>
                <button
                  onClick={handleCopyResult}
                  className="flex items-center gap-1 text-[11px] text-indigo-400 hover:text-indigo-300"
                >
                  {copied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                  <span>{copied ? 'Copied JSON' : 'Copy'}</span>
                </button>
              </div>

              <pre className="p-3 text-xs font-mono text-slate-300 overflow-x-auto max-h-64 leading-relaxed">
                {JSON.stringify(toolResult, null, 2)}
              </pre>
            </div>
          )}

          {/* Human-in-the-Loop draft queue */}
          {drafts.length > 0 && (
            <div className="rounded-xl bg-slate-950 border border-slate-800 overflow-hidden">
              <div className="h-8 bg-slate-900 border-b border-slate-800 px-3 flex items-center justify-between text-xs text-slate-400">
                <span className="font-mono text-[11px] text-indigo-300">
                  Draft approval queue ({drafts.filter((d) => d.status === 'pending_approval').length} pending)
                </span>
                <button
                  type="button"
                  onClick={() => void loadDrafts()}
                  className="flex items-center gap-1 text-[11px] text-indigo-400 hover:text-indigo-300"
                >
                  <RefreshCw className="w-3 h-3" />
                  Refresh
                </button>
              </div>
              <div className="divide-y divide-slate-800 max-h-52 overflow-y-auto">
                {drafts.slice(0, 8).map((draft) => (
                  <div key={draft.id} className="p-3 text-[11px] space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-100 truncate">{draft.subject}</div>
                        <div className="font-mono text-[10px] text-slate-500 truncate">To: {draft.to}</div>
                      </div>
                      <span
                        className={`px-1.5 py-0.5 rounded font-mono text-[10px] uppercase border ${
                          draft.status === 'approved'
                            ? 'bg-emerald-950 text-emerald-300 border-emerald-700/50'
                            : draft.status === 'rejected'
                            ? 'bg-red-950 text-red-300 border-red-700/50'
                            : 'bg-amber-950 text-amber-300 border-amber-700/50'
                        }`}
                      >
                        {draft.status.replace('_', ' ')}
                      </span>
                    </div>
                    <div className="text-slate-400 line-clamp-2">{draft.body}</div>
                    {draft.status === 'pending_approval' && (
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={draftsBusy}
                          onClick={() => void decideDraft(draft.id, 'approve')}
                          className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-semibold"
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          disabled={draftsBusy}
                          onClick={() => void decideDraft(draft.id, 'reject')}
                          className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-slate-200 font-semibold"
                        >
                          Reject
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Security & Audit note */}
          <div className="p-3 rounded-lg bg-amber-950/20 border border-amber-800/40 text-xs text-amber-200 flex items-center gap-2.5">
            <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0" />
            <span>
              Mailbox snapshots stay in ephemeral RAM only (zero disk writes). Outgoing drafts require explicit human approval and are scanned for leaked secrets.
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
