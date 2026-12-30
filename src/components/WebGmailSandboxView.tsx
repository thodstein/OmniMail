import React, { useMemo, useState } from 'react';
import {
  Globe,
  ShieldCheck,
  Sparkles,
  RotateCw,
  Lock,
  Send,
  LogIn,
  Trash2,
  CheckCircle2,
  AlertTriangle,
  MailOpen,
} from 'lucide-react';
import type { EmailMessage } from '../types/mail';
import { PrivacyGateMode, runAiTask } from '../services/aiClient';
import { redactPii } from '../logic/piiRedactor';

interface WebGmailSandboxViewProps {
  emails?: EmailMessage[];
  gmailConnected?: boolean;
  gmailEmail?: string | null;
  privacyMode?: PrivacyGateMode;
  onConnectGmail?: () => void;
  onSyncGmail?: () => void;
  onZeroizeGmailSession?: () => void;
  onOpenEmail?: (email: EmailMessage) => void;
  onInsertDraftToCompose?: (content: string) => void;
}

export const WebGmailSandboxView: React.FC<WebGmailSandboxViewProps> = ({
  emails = [],
  gmailConnected = false,
  gmailEmail = null,
  privacyMode = 'StrictLocal',
  onConnectGmail,
  onSyncGmail,
  onZeroizeGmailSession,
  onOpenEmail,
  onInsertDraftToCompose,
}) => {
  const [activeTab, setActiveTab] = useState<'live' | 'copilot' | 'isolation'>('live');
  const [cookiesZeroized, setCookiesZeroized] = useState(false);
  const [promptInput, setPromptInput] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [generatedDraft, setGeneratedDraft] = useState<string | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);
  const [selectedMsgId, setSelectedMsgId] = useState<string | null>(null);

  const visibleEmails = useMemo(() => {
    const liveGmail = emails.filter((e) => e.accountId === 'acc_live_gmail');
    return liveGmail.length > 0 ? liveGmail.slice(0, 20) : emails.slice(0, 15);
  }, [emails]);

  const selectedEmail =
    visibleEmails.find((e) => e.id === selectedMsgId) || visibleEmails[0] || null;

  const handleGenerateReply = async (customPrompt?: string) => {
    const prompt = (customPrompt ?? promptInput).trim();
    if (!prompt) return;
    setIsGenerating(true);
    setAiError(null);
    setGeneratedDraft(null);
    try {
      const contextText = selectedEmail
        ? `Subject: ${selectedEmail.subject}\nFrom: ${selectedEmail.from.name} <${selectedEmail.from.email}>\nBody: ${selectedEmail.bodyPlain.slice(0, 2500)}`
        : visibleEmails
            .slice(0, 5)
            .map((e) => `- ${e.subject} (${e.from.email}): ${e.previewSnippet}`)
            .join('\n');

      const { redactedText } = redactPii(contextText);
      const res = await runAiTask<{ text?: string } | string>(
        'compose_draft',
        {
          prompt,
          context: redactedText,
          tone: 'professional',
        },
        privacyMode
      );
      const text =
        typeof res.data === 'string'
          ? res.data
          : res.data && typeof res.data === 'object' && 'text' in res.data && res.data.text
          ? String(res.data.text)
          : res.text || '';
      if (!text.trim()) throw new Error('AI returned an empty draft.');
      setGeneratedDraft(text.trim());
    } catch (err: unknown) {
      setAiError(err instanceof Error ? err.message : 'AI draft generation failed.');
    } finally {
      setIsGenerating(false);
    }
  };

  const handleZeroize = () => {
    onZeroizeGmailSession?.();
    setCookiesZeroized(true);
    setGeneratedDraft(null);
    setTimeout(() => setCookiesZeroized(false), 2500);
  };

  return (
    <div className="flex-1 flex flex-col bg-slate-950 text-slate-100 overflow-hidden">
      {/* Top Controls Bar */}
      <div className="h-14 border-b border-slate-800 bg-slate-900/60 px-4 flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-red-600/20 border border-red-500/30 flex items-center justify-center text-red-400 shrink-0">
            <Globe className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-bold text-slate-100 truncate">Gmail OAuth RAM-Isolated Workspace</h2>
              <span
                className={`text-[10px] font-mono px-1.5 py-0.5 rounded border shrink-0 ${
                  gmailConnected
                    ? 'bg-emerald-950 text-emerald-300 border-emerald-700/50'
                    : 'bg-slate-800 text-slate-300 border-slate-700'
                }`}
              >
                {gmailConnected ? 'CONNECTED (RAM TOKEN)' : 'NOT CONNECTED'}
              </span>
            </div>
            <p className="text-[11px] text-slate-400 font-mono truncate">
              {gmailConnected && gmailEmail
                ? `Active account: ${gmailEmail} · Zero localStorage token persistence`
                : 'Connect Google Workspace OAuth to inspect live Gmail messages with AI Copilot'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            onClick={() => setActiveTab('live')}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
              activeTab === 'live' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white hover:bg-slate-800'
            }`}
          >
            Live Inbox
          </button>
          <button
            onClick={() => setActiveTab('copilot')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
              activeTab === 'copilot' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white hover:bg-slate-800'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5 text-amber-400" />
            <span>AI Copilot</span>
          </button>
          <button
            onClick={() => setActiveTab('isolation')}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
              activeTab === 'isolation' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white hover:bg-slate-800'
            }`}
          >
            Isolation
          </button>
        </div>
      </div>

      {/* Main Workspace */}
      <div className="flex-1 flex overflow-hidden">
        {activeTab === 'live' && (
          <div className="flex-1 flex flex-col p-4 sm:p-6 overflow-y-auto">
            <div className="max-w-5xl w-full mx-auto bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-2xl flex flex-col">
              {/* Session Header */}
              <div className="h-11 bg-slate-950 border-b border-slate-800 px-4 flex items-center justify-between text-xs font-mono text-slate-400 gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Lock className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <span className="text-slate-300 truncate">
                    https://gmail.googleapis.com/gmail/v1/users/me/messages
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {gmailConnected ? (
                    <>
                      <button
                        type="button"
                        onClick={onSyncGmail}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px]"
                      >
                        <RotateCw className="w-3 h-3" />
                        <span>Sync</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleZeroize}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded bg-red-950/60 hover:bg-red-900/60 border border-red-800/50 text-red-200 text-[11px]"
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>{cookiesZeroized ? 'Zeroized!' : 'Zeroize RAM Token'}</span>
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={onConnectGmail}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-red-600 hover:bg-red-500 text-white text-[11px] font-semibold"
                    >
                      <LogIn className="w-3 h-3" />
                      <span>Connect Gmail OAuth</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Real Message List */}
              <div className="p-4 space-y-2 bg-slate-950/60">
                <div className="text-[11px] text-slate-400 pb-1 flex items-center justify-between">
                  <span>
                    {gmailConnected
                      ? `Showing ${visibleEmails.length} live Gmail message(s)`
                      : `Showing ${visibleEmails.length} active local mailbox message(s) — connect Gmail OAuth for live sync`}
                  </span>
                  <span className="font-mono text-indigo-300">Privacy Gate: {privacyMode}</span>
                </div>

                {visibleEmails.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-400 border border-dashed border-slate-800 rounded-xl">
                    No messages loaded yet. Connect Gmail OAuth or sync an IMAP/JMAP account.
                  </div>
                ) : (
                  <div className="space-y-1.5 max-h-72 overflow-y-auto pr-1">
                    {visibleEmails.map((msg) => {
                      const isSel = selectedEmail?.id === msg.id;
                      return (
                        <button
                          key={msg.id}
                          type="button"
                          onClick={() => setSelectedMsgId(msg.id)}
                          className={`w-full text-left p-3 rounded-xl border flex items-center justify-between gap-3 transition-colors ${
                            isSel
                              ? 'bg-indigo-950/40 border-indigo-500/60'
                              : 'bg-slate-900/80 border-slate-800 hover:border-slate-700'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span
                              className={`w-2 h-2 rounded-full shrink-0 ${
                                msg.isRead ? 'bg-slate-600' : 'bg-indigo-400'
                              }`}
                            />
                            <span className="font-semibold text-xs text-slate-200 shrink-0 max-w-[160px] truncate">
                              {msg.from.name || msg.from.email}
                            </span>
                            <span className="text-xs text-slate-300 truncate">{msg.subject}</span>
                          </div>
                          <span className="text-[11px] font-mono text-slate-500 shrink-0">
                            {new Date(msg.date).toLocaleDateString()}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}

                {selectedEmail && onOpenEmail && (
                  <div className="flex justify-end pt-1">
                    <button
                      type="button"
                      onClick={() => onOpenEmail(selectedEmail)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 border border-slate-700"
                    >
                      <MailOpen className="w-3.5 h-3.5" />
                      <span>Open Full Reader</span>
                    </button>
                  </div>
                )}

                {/* Real AI Copilot Draft Bar */}
                <div className="mt-4 p-4 rounded-xl bg-slate-900 border border-indigo-500/40 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-indigo-300 flex items-center gap-2">
                      <Sparkles className="w-4 h-4 text-amber-400" />
                      <span>Live AI Copilot ({privacyMode})</span>
                    </span>
                    <span className="text-[10px] font-mono text-slate-400">
                      PII Redactor active before model call
                    </span>
                  </div>

                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={promptInput}
                      onChange={(e) => setPromptInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') void handleGenerateReply();
                      }}
                      placeholder={
                        selectedEmail
                          ? `Draft reply for "${selectedEmail.subject.slice(0, 38)}..."`
                          : 'Ask AI to draft a reply or summarize inbox...'
                      }
                      className="flex-1 bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-200 outline-none focus:border-indigo-500"
                    />
                    <button
                      type="button"
                      onClick={() => void handleGenerateReply()}
                      disabled={isGenerating || !promptInput.trim()}
                      className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-medium text-xs flex items-center gap-1.5 transition-colors shrink-0"
                    >
                      {isGenerating ? <RotateCw className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                      <span>Generate</span>
                    </button>
                  </div>

                  {aiError && (
                    <div className="p-2.5 rounded-lg bg-red-950/40 border border-red-800/50 text-xs text-red-200 flex items-center gap-2">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      <span>{aiError}</span>
                    </div>
                  )}

                  {generatedDraft && (
                    <div className="space-y-2">
                      <div className="p-3 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-200 whitespace-pre-wrap font-sans">
                        {generatedDraft}
                      </div>
                      {onInsertDraftToCompose && (
                        <button
                          type="button"
                          onClick={() => onInsertDraftToCompose(generatedDraft)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Insert into Compose</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'copilot' && (
          <div className="flex-1 p-6 overflow-y-auto">
            <div className="max-w-2xl mx-auto space-y-4">
              <h3 className="text-lg font-bold text-slate-100 flex items-center gap-2">
                <Sparkles className="w-5 h-5 text-amber-400" />
                <span>Real Gmail AI Copilot Quick Actions</span>
              </h3>
              <p className="text-xs text-slate-400 leading-relaxed">
                Runs the active hybrid AI router (Gemini + OpenAI/Ollama fallback + StrictLocal offline) against your real selected message after client-side PII redaction.
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    const p = 'Сформируй вежливый, деловой и конкретный ответ на выбранное письмо.';
                    setPromptInput(p);
                    setActiveTab('live');
                    void handleGenerateReply(p);
                  }}
                  className="p-3.5 rounded-xl bg-slate-900 border border-slate-800 hover:border-indigo-500/50 text-left transition-all"
                >
                  <div className="text-xs font-semibold text-slate-200">Formal Reply Draft</div>
                  <div className="text-[11px] text-slate-400 mt-1">Structured business reply in Russian.</div>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const p = 'Сделай краткий executive summary выбранных писем: факты, риски и следующие шаги.';
                    setPromptInput(p);
                    setActiveTab('live');
                    void handleGenerateReply(p);
                  }}
                  className="p-3.5 rounded-xl bg-slate-900 border border-slate-800 hover:border-indigo-500/50 text-left transition-all"
                >
                  <div className="text-xs font-semibold text-slate-200">Executive Thread Brief</div>
                  <div className="text-[11px] text-slate-400 mt-1">Extract decisions, action items, and deadlines.</div>
                </button>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'isolation' && (
          <div className="flex-1 p-6 overflow-y-auto">
            <div className="max-w-2xl mx-auto space-y-4">
              <h3 className="text-lg font-bold text-slate-100 flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-emerald-400" />
                <span>RAM-Only OAuth &amp; Sandbox Guarantees</span>
              </h3>
              <div className="p-4 rounded-xl bg-slate-900 border border-slate-800 space-y-2 text-xs text-slate-300">
                <ul className="space-y-1.5 list-disc pl-4 text-slate-400">
                  <li>Google OAuth access tokens are stored strictly in volatile JavaScript memory — never written to localStorage, sessionStorage, or backend logs.</li>
                  <li>All message HTML passes through DOMPurify sanitization before rendering.</li>
                  <li>PII redaction strips emails, phones, cards, and keys before optional cloud AI requests.</li>
                  <li>Clicking Zeroize RAM Token immediately revokes the in-memory session handle.</li>
                </ul>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
