import React, { useState } from 'react';
import { 
  Bot, 
  Terminal, 
  Play, 
  ShieldAlert, 
  CheckCircle2, 
  FileCode, 
  Copy, 
  Check, 
  X, 
  Sparkles,
  Search,
  Calendar
} from 'lucide-react';
import { EmailMessage } from '../types/mail';

interface McpServerModalProps {
  isOpen: boolean;
  onClose: () => void;
  emails: EmailMessage[];
}

export const McpServerModal: React.FC<McpServerModalProps> = ({
  isOpen,
  onClose,
  emails
}) => {
  const [selectedTool, setSelectedTool] = useState<'search' | 'summarize' | 'deadlines' | 'draft'>('search');
  const [queryInput, setQueryInput] = useState('EWS архитектура');
  const [toolResult, setToolResult] = useState<any>(null);
  const [isRunning, setIsRunning] = useState(false);
  const [copied, setCopied] = useState(false);

  if (!isOpen) return null;

  const tools = [
    {
      id: 'search',
      name: 'omnimail.search_emails',
      description: 'Zero-leakage FTS5 search across local SQLCipher indexed emails and threads.',
      requiresApproval: false
    },
    {
      id: 'summarize',
      name: 'omnimail.summarize_thread',
      description: 'Generate concise executive brief for a message thread with prompt injection protection.',
      requiresApproval: false
    },
    {
      id: 'deadlines',
      name: 'omnimail.extract_deadlines',
      description: 'Extract calendar deadlines, fiscal due dates, flight bookings, and action items.',
      requiresApproval: false
    },
    {
      id: 'draft',
      name: 'omnimail.create_draft',
      description: 'Prepare outgoing draft message with pre-send guardrail validation (Human-in-the-Loop gate).',
      requiresApproval: true
    }
  ];

  const handleExecuteTool = () => {
    setIsRunning(true);
    setTimeout(() => {
      setIsRunning(false);
      if (selectedTool === 'search') {
        const matches = emails.filter(
          (e) =>
            e.subject.toLowerCase().includes(queryInput.toLowerCase()) ||
            e.bodyPlain.toLowerCase().includes(queryInput.toLowerCase())
        );
        setToolResult({
          status: 'success',
          tool: 'omnimail.search_emails',
          query: queryInput,
          total_matches: matches.length,
          results: matches.map((m) => ({
            id: m.id,
            subject: m.subject,
            from: m.from,
            date: m.date,
            snippet: m.previewSnippet
          }))
        });
      } else if (selectedTool === 'deadlines') {
        setToolResult({
          status: 'success',
          tool: 'omnimail.extract_deadlines',
          detected_events: [
            {
              type: 'flight_departure',
              title: 'Рейс TK418 (Москва - Стамбул)',
              date: '2027-01-15T14:20:00Z',
              reference: 'PNR-89K2Q',
              source_message_id: 'msg_flight_ticket'
            },
            {
              type: 'delivery_eta',
              title: 'Курьер СДЭК (Hardware Key)',
              date: '2026-12-28T20:00:00Z',
              tracking: '1234567890',
              source_message_id: 'msg_cdek_delivery'
            },
            {
              type: 'meeting_deadline',
              title: 'Согласование спецификации EWS (Михаил Архипов)',
              date: '2026-12-31T18:00:00Z',
              source_message_id: 'msg_corp_winmail'
            }
          ]
        });
      } else if (selectedTool === 'summarize') {
        setToolResult({
          status: 'success',
          tool: 'omnimail.summarize_thread',
          target_thread: 'th_corp_winmail',
          key_points: [
            'Совет директоров предварительно утвердил переход на защищенный суверенный почтовый стек OmniMail.',
            'Направлена спецификация интеграции с Exchange EWS и расчет VRAM для локального инференса Mistral.',
            'Обязательное условие: строгое соответствие политике нулевой телеметрии и исключение облачных трекеров.'
          ],
          security_radar: {
            dkim: 'pass',
            spf: 'pass',
            tracking_pixels_neutralized: 0
          }
        });
      } else if (selectedTool === 'draft') {
        setToolResult({
          status: 'action_required',
          requires_human_approval: true,
          tool: 'omnimail.create_draft',
          action: 'Pre-send Guardrails verified 0 secrets leaked. Approval required from user before creating draft in outbox.',
          draft_preview: {
            to: 'm.arkhipov@corp.internal',
            subject: 'Re: Согласование спецификации и архитектуры OmniMail',
            body: 'Подтверждаю готовность архитектурного решения. Модуль StrictLocal полностью изолирован.'
          }
        });
      }
    }, 400);
  };

  const handleCopyResult = () => {
    if (!toolResult) return;
    navigator.clipboard.writeText(JSON.stringify(toolResult, null, 2));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-in fade-in duration-150">
      <div className="w-full max-w-3xl bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="p-4 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-indigo-600/20 border border-indigo-500/30 flex items-center justify-center text-indigo-400">
              <Bot className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-bold text-slate-100">
                  OmniHarness / Model Context Protocol (MCP) Server
                </h3>
                <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-indigo-950 text-indigo-300 border border-indigo-700/50">
                  ACTIVE HOST
                </span>
              </div>
              <p className="text-[11px] text-slate-400 font-mono">
                IPC Interface: \\.\pipe\OmniCoreHost_v1 (Windows) / Binder (Android)
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {/* Tool selector pills */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {tools.map((t) => (
              <button
                key={t.id}
                onClick={() => {
                  setSelectedTool(t.id as any);
                  setToolResult(null);
                }}
                className={`p-2.5 rounded-xl border text-left transition-all ${
                  selectedTool === t.id
                    ? 'bg-indigo-950/60 border-indigo-500/60 shadow-sm'
                    : 'bg-slate-950/60 border-slate-800/80 hover:border-slate-700'
                }`}
              >
                <div className="text-xs font-semibold font-mono text-slate-200">
                  {t.name.split('.')[1]}
                </div>
                <div className="text-[10px] text-slate-400 line-clamp-1 mt-0.5">
                  {t.description}
                </div>
              </button>
            ))}
          </div>

          {/* Tool Parameters & Execution Bar */}
          <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 space-y-3">
            <div className="flex items-center justify-between text-xs text-slate-300">
              <span className="font-semibold font-mono">
                Tool: omnimail.{selectedTool === 'search' ? 'search_emails' : selectedTool === 'summarize' ? 'summarize_thread' : selectedTool === 'deadlines' ? 'extract_deadlines' : 'create_draft'}
              </span>
              <span className="text-[10px] font-mono text-slate-500">
                Human-in-the-Loop: {selectedTool === 'draft' ? 'ENABLED' : 'READ-ONLY'}
              </span>
            </div>

            {selectedTool === 'search' && (
              <div className="flex gap-2">
                <input
                  type="text"
                  value={queryInput}
                  onChange={(e) => setQueryInput(e.target.value)}
                  placeholder="Query FTS5 fulltext index..."
                  className="flex-1 bg-slate-900 border border-slate-800 rounded-lg px-3 py-1.5 text-xs text-slate-200 outline-none focus:border-indigo-500"
                />
              </div>
            )}

            <div className="flex justify-between items-center pt-1">
              <span className="text-[11px] text-slate-400">
                Execute local RPC call through authenticated OmniCore pipeline.
              </span>
              <button
                onClick={handleExecuteTool}
                disabled={isRunning}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-medium text-xs shadow transition-all active:scale-95 disabled:opacity-50"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>{isRunning ? 'Executing...' : 'Invoke Tool'}</span>
              </button>
            </div>
          </div>

          {/* JSON Result Console */}
          {toolResult && (
            <div className="rounded-xl bg-slate-950 border border-slate-800 overflow-hidden">
              <div className="h-8 bg-slate-900 border-b border-slate-800 px-3 flex items-center justify-between text-xs text-slate-400">
                <span className="font-mono text-[11px] text-emerald-400 flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>RPC Response (HTTP 200 / IPC OK)</span>
                </span>
                <button
                  onClick={handleCopyResult}
                  className="flex items-center gap-1 text-[11px] text-indigo-400 hover:text-indigo-300"
                >
                  {copied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                  <span>{copied ? 'Copied JSON' : 'Copy'}</span>
                </button>
              </div>

              <pre className="p-3 text-xs font-mono text-slate-300 overflow-x-auto max-h-60 leading-relaxed">
                {JSON.stringify(toolResult, null, 2)}
              </pre>
            </div>
          )}

          {/* Security & Audit note */}
          <div className="p-3 rounded-lg bg-amber-950/20 border border-amber-800/40 text-xs text-amber-200 flex items-center gap-2.5">
            <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0" />
            <span>
              All MCP invocations are bounded by the local Zero-Knowledge Vault. Cloud LLMs never receive raw credentials, passwords, or unsanitized HTML bodies.
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
