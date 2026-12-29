import React, { useState } from 'react';
import {
  Sparkles,
  MessageSquareReply,
  ListChecks,
  Languages,
  ShieldAlert,
  Gauge,
  Loader2,
  EyeOff,
  Check,
  Plus,
  Send,
  AlertTriangle,
  Copy,
  X,
  CalendarPlus,
  Tag,
  Download,
  GitBranch,
  Scale,
} from 'lucide-react';
import { CustomLabel, EmailMessage, MailTask } from '../types/mail';
import { PrivacyGateMode, runAiTask } from '../services/aiClient';
import { redactPii } from '../logic/piiRedactor';
import { CalendarEventItem, buildIcsCalendar, formatEventDateLabel } from '../logic/icsParser';
import { triggerTextDownload } from '../logic/emlExporter';

export interface AiSummaryResult {
  tldr: string;
  keyPoints: string[];
  decisions: string[];
  sentiment: 'positive' | 'neutral' | 'urgent' | 'negative';
}

export interface AiSmartReply {
  label: string;
  tone: 'positive' | 'neutral' | 'decline';
  text: string;
}

export interface AiActionItem {
  task: string;
  owner: string;
  deadline: string;
  priority: 'high' | 'medium' | 'low';
}

export interface AiPhishingAudit {
  riskScore: number;
  verdict: 'safe' | 'suspicious' | 'malicious';
  summary: string;
  redFlags: string[];
  recommendation: string;
}

export interface AiPriorityTriage {
  urgencyScore: number;
  suggestedCategory: string;
  recommendedAction: string;
  reason: string;
}

export interface AiMeetingResult {
  hasMeeting: boolean;
  title: string;
  startIso: string;
  durationMinutes: number;
  location: string;
  attendees: string[];
  notes: string;
}

export interface AiLabelSuggestions {
  suggestedLabels: Array<{ labelName: string; reason: string }>;
  sieveSuggestion: string;
}

export interface AiThreadDigest {
  overview: string;
  timeline: string[];
  agreements: string[];
  openQuestions: string[];
  suggestedNextReply: string;
}

export interface AiClauseRiskResult {
  riskLevel: 'low' | 'medium' | 'high';
  summary: string;
  financialObligations: string[];
  keyDates: string[];
  hiddenClauses: string[];
}

export type AiCopilotTab =
  | 'summary'
  | 'thread'
  | 'replies'
  | 'actions'
  | 'meeting'
  | 'labels'
  | 'clause'
  | 'translate'
  | 'phish'
  | 'triage';

interface AiAssistantPanelProps {
  email: EmailMessage;
  threadMessages?: EmailMessage[];
  privacyMode: PrivacyGateMode;
  labels?: CustomLabel[];
  assignedLabelIds?: string[];
  initialTab?: AiCopilotTab;
  autoRunToken?: number;
  onToggleLabel?: (emailId: string, labelId: string) => void;
  onAddCalendarEvent?: (event: CalendarEventItem) => void;
  onInsertReply: (replyText: string) => void;
  onAddTask: (task: Omit<MailTask, 'id' | 'createdAt'>) => void;
  onTriageComplete?: (emailId: string, triage: AiPriorityTriage) => void;
  onClose: () => void;
}

type AiTab = AiCopilotTab;

export const AiAssistantPanel: React.FC<AiAssistantPanelProps> = ({
  email,
  threadMessages = [],
  privacyMode,
  labels = [],
  assignedLabelIds = [],
  initialTab = 'summary',
  autoRunToken = 0,
  onToggleLabel,
  onAddCalendarEvent,
  onInsertReply,
  onAddTask,
  onTriageComplete,
  onClose,
}) => {
  const [activeTab, setActiveTab] = useState<AiTab>(initialTab);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showPiiPreview, setShowPiiPreview] = useState(false);
  const [lastMeta, setLastMeta] = useState<{ piiRedacted: number; threats: number; model: string } | null>(null);

  const [summary, setSummary] = useState<AiSummaryResult | null>(null);
  const [threadDigest, setThreadDigest] = useState<AiThreadDigest | null>(null);
  const [clauseRisk, setClauseRisk] = useState<AiClauseRiskResult | null>(null);
  const [replies, setReplies] = useState<AiSmartReply[] | null>(null);
  const [actions, setActions] = useState<AiActionItem[] | null>(null);
  const [addedActionIdx, setAddedActionIdx] = useState<Record<number, boolean>>({});
  const [targetLang, setTargetLang] = useState('English');
  const [translatedText, setTranslatedText] = useState<string | null>(null);
  const [phishAudit, setPhishAudit] = useState<AiPhishingAudit | null>(null);
  const [triage, setTriage] = useState<AiPriorityTriage | null>(null);
  const [meeting, setMeeting] = useState<AiMeetingResult | null>(null);
  const [meetingAdded, setMeetingAdded] = useState(false);
  const [labelSuggestions, setLabelSuggestions] = useState<AiLabelSuggestions | null>(null);
  const [copiedReplyIdx, setCopiedReplyIdx] = useState<number | null>(null);

  React.useEffect(() => {
    if (autoRunToken > 0 && initialTab === 'thread') {
      executeTab('thread');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoRunToken]);

  const piiPreview = redactPii(`${email.subject}\n${email.bodyPlain}`);

  const basePayload = {
    subject: email.subject,
    sender: `${email.from.name} <${email.from.email}>`,
    text: email.bodyPlain,
    replyTo: email.replyTo || email.from.email,
    authSummary: `DKIM=${email.securityRadar.dkim}, SPF=${email.securityRadar.spf}, DMARC=${email.securityRadar.dmarc}, Homoglyph=${email.securityRadar.hasHomoglyphSpoof}, FromReplyMismatch=${email.securityRadar.fromReplyToMismatch}`,
  };

  const executeTab = async (tab: AiTab, overrideLang?: string) => {
    setActiveTab(tab);
    setError(null);
    setLoading(true);

    try {
      if (tab === 'summary') {
        const res = await runAiTask<AiSummaryResult>('summarize', basePayload, privacyMode);
        if (res.data) setSummary(res.data);
        setLastMeta({ piiRedacted: res.piiRedactedCount, threats: res.threatsNeutralized, model: res.model });
      } else if (tab === 'replies') {
        const res = await runAiTask<{ replies: AiSmartReply[] }>('smart_replies', basePayload, privacyMode);
        if (res.data?.replies) setReplies(res.data.replies);
        setLastMeta({ piiRedacted: res.piiRedactedCount, threats: res.threatsNeutralized, model: res.model });
      } else if (tab === 'actions') {
        const res = await runAiTask<{ items: AiActionItem[] }>('extract_actions', basePayload, privacyMode);
        if (res.data?.items) {
          setActions(res.data.items);
          setAddedActionIdx({});
        }
        setLastMeta({ piiRedacted: res.piiRedactedCount, threats: res.threatsNeutralized, model: res.model });
      } else if (tab === 'translate') {
        const lang = overrideLang || targetLang;
        const res = await runAiTask('translate', { ...basePayload, targetLang: lang }, privacyMode);
        setTranslatedText(res.text || '');
        setLastMeta({ piiRedacted: res.piiRedactedCount, threats: res.threatsNeutralized, model: res.model });
      } else if (tab === 'phish') {
        const res = await runAiTask<AiPhishingAudit>('phishing_audit', basePayload, privacyMode);
        if (res.data) setPhishAudit(res.data);
        setLastMeta({ piiRedacted: res.piiRedactedCount, threats: res.threatsNeutralized, model: res.model });
      } else if (tab === 'triage') {
        const res = await runAiTask<AiPriorityTriage>('priority_triage', basePayload, privacyMode);
        if (res.data) {
          setTriage(res.data);
          onTriageComplete?.(email.id, res.data);
        }
        setLastMeta({ piiRedacted: res.piiRedactedCount, threats: res.threatsNeutralized, model: res.model });
      } else if (tab === 'meeting') {
        const res = await runAiTask<AiMeetingResult>(
          'extract_meeting',
          { ...basePayload, date: email.date },
          privacyMode
        );
        if (res.data) {
          setMeeting(res.data);
          setMeetingAdded(false);
        }
        setLastMeta({ piiRedacted: res.piiRedactedCount, threats: res.threatsNeutralized, model: res.model });
      } else if (tab === 'labels') {
        const res = await runAiTask<AiLabelSuggestions>(
          'suggest_labels',
          { ...basePayload, availableLabels: labels.map((l) => l.name).join(', ') || 'Urgent, Finance, Legal' },
          privacyMode
        );
        if (res.data) setLabelSuggestions(res.data);
        setLastMeta({ piiRedacted: res.piiRedactedCount, threats: res.threatsNeutralized, model: res.model });
      } else if (tab === 'thread') {
        const ordered = (threadMessages.length > 0 ? threadMessages : [email])
          .slice()
          .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
        const threadText = ordered
          .map(
            (m, i) =>
              `[${i + 1}] ${new Date(m.date).toLocaleString()} | From: ${m.from.name} <${m.from.email}>\n${m.bodyPlain}`
          )
          .join('\n\n---\n\n');
        const res = await runAiTask<AiThreadDigest>(
          'summarize_thread',
          { subject: email.subject, text: threadText },
          privacyMode
        );
        if (res.data) setThreadDigest(res.data);
        setLastMeta({ piiRedacted: res.piiRedactedCount, threats: res.threatsNeutralized, model: res.model });
      } else if (tab === 'clause') {
        const res = await runAiTask<AiClauseRiskResult>('draft_contract_risk', basePayload, privacyMode);
        if (res.data) setClauseRisk(res.data);
        setLastMeta({ piiRedacted: res.piiRedactedCount, threats: res.threatsNeutralized, model: res.model });
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'AI request failed.');
    } finally {
      setLoading(false);
    }
  };

  const tabs: Array<{ id: AiTab; label: string; icon: React.ReactNode }> = [
    { id: 'summary', label: 'Summarize', icon: <Sparkles className="w-3.5 h-3.5" /> },
    { id: 'thread', label: 'Thread Digest', icon: <GitBranch className="w-3.5 h-3.5" /> },
    { id: 'replies', label: 'Smart Replies', icon: <MessageSquareReply className="w-3.5 h-3.5" /> },
    { id: 'actions', label: 'Action Items', icon: <ListChecks className="w-3.5 h-3.5" /> },
    { id: 'meeting', label: 'Event / .ics', icon: <CalendarPlus className="w-3.5 h-3.5" /> },
    { id: 'labels', label: 'Auto-Label', icon: <Tag className="w-3.5 h-3.5" /> },
    { id: 'clause', label: 'Clause Risk', icon: <Scale className="w-3.5 h-3.5" /> },
    { id: 'translate', label: 'Translate', icon: <Languages className="w-3.5 h-3.5" /> },
    { id: 'phish', label: 'Phish Audit', icon: <ShieldAlert className="w-3.5 h-3.5" /> },
    { id: 'triage', label: 'Triage Score', icon: <Gauge className="w-3.5 h-3.5" /> },
  ];

  const sentimentStyle: Record<string, string> = {
    positive: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
    neutral: 'bg-slate-800 text-slate-300 border-slate-700',
    urgent: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
    negative: 'bg-red-500/15 text-red-300 border-red-500/30',
  };

  const verdictStyle: Record<string, string> = {
    safe: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
    suspicious: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
    malicious: 'bg-red-500/15 text-red-300 border-red-500/30',
  };

  return (
    <div className="mb-5 rounded-xl border border-indigo-500/30 bg-slate-900/95 shadow-lg overflow-hidden">
      {/* Header */}
      <div className="px-4 py-2.5 bg-indigo-950/40 border-b border-indigo-500/20 flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2 text-xs font-semibold text-indigo-200">
          <Sparkles className="w-4 h-4 text-indigo-400" />
          <span>OmniMail AI Copilot</span>
          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700 text-slate-300">
            {privacyMode}
          </span>
          {piiPreview.entries.length > 0 && privacyMode === 'PiiRedactedCloud' && (
            <button
              onClick={() => setShowPiiPreview(!showPiiPreview)}
              className="flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-300 border border-emerald-500/30 hover:bg-emerald-500/20 transition-colors"
              title="Preview locally masked PII tokens before cloud inference"
            >
              <EyeOff className="w-3 h-3" />
              <span>{piiPreview.entries.length} PII masked</span>
            </button>
          )}
        </div>

        <button
          onClick={onClose}
          className="p-1 rounded text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition-colors"
          title="Close AI panel"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* PII Redaction Preview (Godwit donor) */}
      {showPiiPreview && (
        <div className="px-4 py-3 bg-emerald-950/20 border-b border-emerald-500/20 text-xs space-y-1.5">
          <div className="font-semibold text-emerald-300 flex items-center gap-1.5">
            <EyeOff className="w-3.5 h-3.5" />
            <span>Local PII Redaction Preview (masked before leaving browser)</span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {piiPreview.entries.map((e, i) => (
              <span
                key={`${e.token}_${i}`}
                className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-slate-950 border border-emerald-500/30 text-emerald-200"
              >
                {e.token}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Action tabs */}
      <div className="px-3 py-2 border-b border-slate-800 flex items-center flex-wrap gap-1.5 bg-slate-950/50">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            onClick={() => executeTab(tab.id)}
            disabled={loading}
            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-all ${
              activeTab === tab.id
                ? 'bg-indigo-600 text-white shadow'
                : 'bg-slate-900 border border-slate-800 text-slate-300 hover:bg-slate-800'
            } disabled:opacity-50`}
          >
            {tab.icon}
            <span>{tab.label}</span>
          </button>
        ))}
      </div>

      {/* Body */}
      <div className="p-4 text-xs text-slate-200 space-y-3">
        {loading && (
          <div className="flex items-center gap-2 py-4 text-indigo-300">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>Running {activeTab.replace('_', ' ')} via server-side Gemini Interactions API...</span>
          </div>
        )}

        {error && !loading && (
          <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/30 text-red-200 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <div className="font-semibold">AI Request Error</div>
              <p className="text-[11px] text-red-200/90 leading-relaxed">{error}</p>
            </div>
          </div>
        )}

        {!loading && !error && activeTab === 'summary' && !summary && (
          <div className="text-slate-400 flex items-center justify-between gap-3">
            <span>Generate a concise TL;DR, key takeaways, and decisions for this message.</span>
            <button
              onClick={() => executeTab('summary')}
              className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-semibold shrink-0"
            >
              Run Summary
            </button>
          </div>
        )}

        {!loading && !error && activeTab === 'summary' && summary && (
          <div className="space-y-3">
            <div className="flex items-start justify-between gap-2">
              <p className="text-sm text-slate-100 font-medium leading-relaxed">{summary.tldr}</p>
              <span className={`px-2 py-0.5 rounded border text-[10px] font-semibold uppercase shrink-0 ${sentimentStyle[summary.sentiment] || sentimentStyle.neutral}`}>
                {summary.sentiment}
              </span>
            </div>

            {summary.keyPoints.length > 0 && (
              <div>
                <div className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold mb-1">Key Points</div>
                <ul className="space-y-1 list-disc list-inside text-slate-300">
                  {summary.keyPoints.map((pt, i) => <li key={i}>{pt}</li>)}
                </ul>
              </div>
            )}

            {summary.decisions.length > 0 && (
              <div>
                <div className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold mb-1">Decisions Needed</div>
                <ul className="space-y-1 list-disc list-inside text-amber-200">
                  {summary.decisions.map((d, i) => <li key={i}>{d}</li>)}
                </ul>
              </div>
            )}
          </div>
        )}

        {!loading && !error && activeTab === 'replies' && replies && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
            {replies.map((r, i) => (
              <div key={i} className="p-3 rounded-lg bg-slate-950 border border-slate-800 flex flex-col justify-between gap-2.5">
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-semibold text-indigo-300">{r.label}</span>
                    <span className="text-[10px] uppercase text-slate-500">{r.tone}</span>
                  </div>
                  <p className="text-[11px] text-slate-300 leading-relaxed whitespace-pre-wrap">{r.text}</p>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => onInsertReply(r.text)}
                    className="flex-1 flex items-center justify-center gap-1 px-2 py-1 rounded bg-indigo-600 hover:bg-indigo-500 text-white text-[11px] font-medium"
                  >
                    <Send className="w-3 h-3" />
                    <span>Use Reply</span>
                  </button>
                  <button
                    onClick={() => {
                      navigator.clipboard.writeText(r.text);
                      setCopiedReplyIdx(i);
                      setTimeout(() => setCopiedReplyIdx(null), 1500);
                    }}
                    className="p-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300"
                    title="Copy reply"
                  >
                    {copiedReplyIdx === i ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {!loading && !error && activeTab === 'actions' && actions && (
          <div className="space-y-2">
            {actions.length === 0 ? (
              <div className="text-slate-400">No concrete action items found in this email.</div>
            ) : (
              actions.map((item, idx) => (
                <div key={idx} className="p-2.5 rounded-lg bg-slate-950 border border-slate-800 flex items-center justify-between gap-3">
                  <div className="space-y-0.5 min-w-0">
                    <div className="text-slate-100 font-medium">{item.task}</div>
                    <div className="text-[10px] text-slate-400 flex items-center gap-2 flex-wrap">
                      <span>Owner: <strong className="text-slate-300">{item.owner}</strong></span>
                      <span>Due: <strong className="text-slate-300">{item.deadline}</strong></span>
                      <span className={`uppercase font-semibold ${
                        item.priority === 'high' ? 'text-red-400' : item.priority === 'medium' ? 'text-amber-400' : 'text-emerald-400'
                      }`}>{item.priority}</span>
                    </div>
                  </div>
                  <button
                    disabled={addedActionIdx[idx]}
                    onClick={() => {
                      onAddTask({
                        title: item.task,
                        sourceEmailId: email.id,
                        sourceSubject: email.subject,
                        owner: item.owner,
                        deadline: item.deadline,
                        priority: item.priority,
                        status: 'todo',
                      });
                      setAddedActionIdx((prev) => ({ ...prev, [idx]: true }));
                    }}
                    className={`flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-medium shrink-0 ${
                      addedActionIdx[idx]
                        ? 'bg-emerald-600/20 text-emerald-300 border border-emerald-500/30'
                        : 'bg-indigo-600 hover:bg-indigo-500 text-white'
                    }`}
                  >
                    {addedActionIdx[idx] ? <Check className="w-3 h-3" /> : <Plus className="w-3 h-3" />}
                    <span>{addedActionIdx[idx] ? 'Added' : 'Add to Board'}</span>
                  </button>
                </div>
              ))
            )}
          </div>
        )}

        {!loading && activeTab === 'translate' && (
          <div className="space-y-2.5">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-slate-400">Target language:</span>
              {['English', 'Russian', 'German', 'Spanish', 'French', 'Chinese'].map((lang) => (
                <button
                  key={lang}
                  onClick={() => {
                    setTargetLang(lang);
                    executeTab('translate', lang);
                  }}
                  className={`px-2 py-0.5 rounded text-[11px] border transition-colors ${
                    targetLang === lang
                      ? 'bg-indigo-600 border-indigo-500 text-white'
                      : 'bg-slate-950 border-slate-700 text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  {lang}
                </button>
              ))}
            </div>
            {translatedText && !error && (
              <div className="p-3 rounded-lg bg-slate-950 border border-slate-800 whitespace-pre-wrap text-slate-200 leading-relaxed max-h-64 overflow-y-auto">
                {translatedText}
              </div>
            )}
          </div>
        )}

        {!loading && !error && activeTab === 'phish' && phishAudit && (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2">
                <span className={`px-2.5 py-0.5 rounded border font-semibold uppercase text-[11px] ${verdictStyle[phishAudit.verdict] || verdictStyle.suspicious}`}>
                  {phishAudit.verdict}
                </span>
                <span className="font-mono text-sm font-bold text-slate-100">
                  Risk: {phishAudit.riskScore}/100
                </span>
              </div>
            </div>
            <p className="text-slate-200 leading-relaxed">{phishAudit.summary}</p>
            {phishAudit.redFlags.length > 0 && (
              <div>
                <div className="text-[10px] uppercase tracking-wider text-red-400 font-semibold mb-1">Red Flags</div>
                <ul className="space-y-1 list-disc list-inside text-red-200">
                  {phishAudit.redFlags.map((flag, i) => <li key={i}>{flag}</li>)}
                </ul>
              </div>
            )}
            <div className="p-2.5 rounded bg-slate-950 border border-slate-800 text-slate-300">
              <strong className="text-indigo-300">Recommendation:</strong> {phishAudit.recommendation}
            </div>
          </div>
        )}

        {!loading && !error && activeTab === 'triage' && triage && (
          <div className="space-y-2">
            <div className="flex items-center gap-3 flex-wrap">
              <div className="px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-800">
                <span className="text-[10px] text-slate-400 block">Urgency Score</span>
                <span className={`text-lg font-mono font-bold ${
                  triage.urgencyScore >= 75 ? 'text-red-400' : triage.urgencyScore >= 40 ? 'text-amber-400' : 'text-emerald-400'
                }`}>{triage.urgencyScore}/100</span>
              </div>
              <div className="px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-800">
                <span className="text-[10px] text-slate-400 block">Suggested Category</span>
                <span className="text-sm font-semibold text-indigo-300 capitalize">{triage.suggestedCategory}</span>
              </div>
              <div className="px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-800">
                <span className="text-[10px] text-slate-400 block">Recommended Action</span>
                <span className="text-sm font-semibold text-slate-100">{triage.recommendedAction}</span>
              </div>
            </div>
            <p className="text-slate-300 leading-relaxed">{triage.reason}</p>
          </div>
        )}

        {!loading && !error && activeTab === 'meeting' && meeting && (
          <div className="space-y-2.5">
            {!meeting.hasMeeting ? (
              <div className="text-slate-400">No meeting, call, or scheduled event detected in this email.</div>
            ) : (
              <div className="p-3.5 rounded-lg bg-slate-950 border border-sky-500/30 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-semibold text-slate-100">{meeting.title}</div>
                    <div className="text-[11px] font-mono text-sky-300 mt-0.5">
                      {meeting.startIso ? formatEventDateLabel(meeting.startIso, meeting.durationMinutes || 60) : 'Date TBD'}
                    </div>
                  </div>
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-sky-950 border border-sky-700/50 text-sky-300">
                    {meeting.durationMinutes || 60} min
                  </span>
                </div>
                <div className="text-[11px] text-slate-300 space-y-1">
                  <div><strong className="text-slate-400">Location:</strong> {meeting.location || 'Online / TBD'}</div>
                  {meeting.attendees.length > 0 && (
                    <div><strong className="text-slate-400">Attendees:</strong> {meeting.attendees.join(', ')}</div>
                  )}
                  {meeting.notes && <div className="text-slate-400">{meeting.notes}</div>}
                </div>
                <div className="flex items-center gap-2 pt-1 flex-wrap">
                  {onAddCalendarEvent && (
                    <button
                      disabled={meetingAdded}
                      onClick={() => {
                        const ev: CalendarEventItem = {
                          id: `ai_ev_${email.id}_${Date.now()}`,
                          title: meeting.title,
                          startIso: meeting.startIso || undefined,
                          durationMinutes: meeting.durationMinutes || 60,
                          dateLabel: meeting.startIso
                            ? formatEventDateLabel(meeting.startIso, meeting.durationMinutes || 60)
                            : 'Date TBD',
                          location: meeting.location || 'Online',
                          source: `AI extracted from "${email.subject}"`,
                          type: 'meeting',
                          rsvp: 'accepted',
                          attendees: meeting.attendees,
                          notes: meeting.notes,
                        };
                        onAddCalendarEvent(ev);
                        setMeetingAdded(true);
                      }}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-[11px] font-semibold ${
                        meetingAdded
                          ? 'bg-emerald-600/20 text-emerald-300 border border-emerald-500/30'
                          : 'bg-sky-600 hover:bg-sky-500 text-white'
                      }`}
                    >
                      {meetingAdded ? <Check className="w-3.5 h-3.5" /> : <CalendarPlus className="w-3.5 h-3.5" />}
                      <span>{meetingAdded ? 'Added to Agenda' : 'Add to Agenda'}</span>
                    </button>
                  )}
                  <button
                    onClick={() => {
                      const ev: CalendarEventItem = {
                        id: `ai_ev_${email.id}`,
                        title: meeting.title,
                        startIso: meeting.startIso || undefined,
                        durationMinutes: meeting.durationMinutes || 60,
                        dateLabel: meeting.startIso
                          ? formatEventDateLabel(meeting.startIso, meeting.durationMinutes || 60)
                          : 'Date TBD',
                        location: meeting.location || 'Online',
                        source: `AI extracted from "${email.subject}"`,
                        type: 'meeting',
                        rsvp: 'pending',
                        attendees: meeting.attendees,
                        notes: meeting.notes,
                      };
                      triggerTextDownload(`${email.id}.ics`, buildIcsCalendar([ev]), 'text/calendar;charset=utf-8');
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-medium"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Download .ics</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {!loading && !error && activeTab === 'labels' && labelSuggestions && (
          <div className="space-y-2.5">
            {labelSuggestions.suggestedLabels.length === 0 ? (
              <div className="text-slate-400">No existing custom labels matched this message.</div>
            ) : (
              <div className="space-y-1.5">
                {labelSuggestions.suggestedLabels.map((s, idx) => {
                  const matched = labels.find((l) => l.name.toLowerCase() === s.labelName.toLowerCase());
                  const alreadyApplied = matched ? assignedLabelIds.includes(matched.id) : false;
                  return (
                    <div key={idx} className="p-2.5 rounded-lg bg-slate-950 border border-slate-800 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 font-semibold text-slate-100">
                          {matched && <span className="w-2 h-2 rounded-full" style={{ backgroundColor: matched.color }} />}
                          <span>{s.labelName}</span>
                        </div>
                        <div className="text-[11px] text-slate-400">{s.reason}</div>
                      </div>
                      {matched && onToggleLabel && (
                        <button
                          onClick={() => onToggleLabel(email.id, matched.id)}
                          className={`px-2.5 py-1 rounded text-[11px] font-medium shrink-0 ${
                            alreadyApplied
                              ? 'bg-emerald-600/20 text-emerald-300 border border-emerald-500/30'
                              : 'bg-indigo-600 hover:bg-indigo-500 text-white'
                          }`}
                        >
                          {alreadyApplied ? 'Applied' : 'Apply Label'}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
            {labelSuggestions.sieveSuggestion && (
              <div className="p-2.5 rounded-lg bg-indigo-950/30 border border-indigo-500/30 text-[11px] text-indigo-200">
                <strong className="text-indigo-300">Auto-filing Rule Idea:</strong> {labelSuggestions.sieveSuggestion}
              </div>
            )}
          </div>
        )}

        {!loading && !error && activeTab === 'thread' && threadDigest && (
          <div className="space-y-3">
            <p className="text-sm text-slate-100 font-medium leading-relaxed">{threadDigest.overview}</p>
            {threadDigest.timeline.length > 0 && (
              <div>
                <div className="text-[10px] uppercase tracking-wider text-indigo-300 font-semibold mb-1">Timeline</div>
                <ul className="space-y-1 list-disc list-inside text-slate-300">
                  {threadDigest.timeline.map((item, i) => <li key={i}>{item}</li>)}
                </ul>
              </div>
            )}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {threadDigest.agreements.length > 0 && (
                <div className="p-2.5 rounded-lg bg-slate-950 border border-emerald-500/25">
                  <div className="text-[10px] uppercase tracking-wider text-emerald-300 font-semibold mb-1">Agreements</div>
                  <ul className="space-y-1 list-disc list-inside text-emerald-100/90 text-[11px]">
                    {threadDigest.agreements.map((a, i) => <li key={i}>{a}</li>)}
                  </ul>
                </div>
              )}
              {threadDigest.openQuestions.length > 0 && (
                <div className="p-2.5 rounded-lg bg-slate-950 border border-amber-500/25">
                  <div className="text-[10px] uppercase tracking-wider text-amber-300 font-semibold mb-1">Open Questions</div>
                  <ul className="space-y-1 list-disc list-inside text-amber-100/90 text-[11px]">
                    {threadDigest.openQuestions.map((q, i) => <li key={i}>{q}</li>)}
                  </ul>
                </div>
              )}
            </div>
            {threadDigest.suggestedNextReply && (
              <div className="p-3 rounded-lg bg-slate-950 border border-indigo-500/30 space-y-2">
                <div className="text-[10px] uppercase tracking-wider text-indigo-300 font-semibold">Suggested Next Reply</div>
                <p className="text-[11px] text-slate-200 whitespace-pre-wrap leading-relaxed">{threadDigest.suggestedNextReply}</p>
                <button
                  onClick={() => onInsertReply(threadDigest.suggestedNextReply)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-indigo-600 hover:bg-indigo-500 text-white text-[11px] font-semibold"
                >
                  <Send className="w-3 h-3" />
                  <span>Insert Reply</span>
                </button>
              </div>
            )}
          </div>
        )}

        {!loading && !error && activeTab === 'clause' && clauseRisk && (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className={`px-2.5 py-0.5 rounded border font-semibold uppercase text-[11px] ${
                clauseRisk.riskLevel === 'high'
                  ? 'bg-red-500/15 text-red-300 border-red-500/30'
                  : clauseRisk.riskLevel === 'medium'
                  ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                  : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
              }`}>
                Contract / Invoice Risk: {clauseRisk.riskLevel}
              </span>
            </div>
            <p className="text-slate-200 leading-relaxed">{clauseRisk.summary}</p>
            {clauseRisk.financialObligations.length > 0 && (
              <div>
                <div className="text-[10px] uppercase tracking-wider text-sky-300 font-semibold mb-1">Financial Obligations</div>
                <ul className="space-y-1 list-disc list-inside text-slate-300">
                  {clauseRisk.financialObligations.map((f, i) => <li key={i}>{f}</li>)}
                </ul>
              </div>
            )}
            {clauseRisk.keyDates.length > 0 && (
              <div>
                <div className="text-[10px] uppercase tracking-wider text-indigo-300 font-semibold mb-1">Key Deadlines &amp; Renewals</div>
                <ul className="space-y-1 list-disc list-inside text-slate-300">
                  {clauseRisk.keyDates.map((d, i) => <li key={i}>{d}</li>)}
                </ul>
              </div>
            )}
            {clauseRisk.hiddenClauses.length > 0 && (
              <div className="p-2.5 rounded-lg bg-amber-950/20 border border-amber-500/30">
                <div className="text-[10px] uppercase tracking-wider text-amber-300 font-semibold mb-1">Watchouts / Fine Print</div>
                <ul className="space-y-1 list-disc list-inside text-amber-100/90 text-[11px]">
                  {clauseRisk.hiddenClauses.map((c, i) => <li key={i}>{c}</li>)}
                </ul>
              </div>
            )}
          </div>
        )}

        {lastMeta && !loading && (
          <div className="pt-2 border-t border-slate-800 flex items-center gap-3 text-[10px] text-slate-500 font-mono">
            <span>Model: {lastMeta.model}</span>
            <span>PII redacted: {lastMeta.piiRedacted}</span>
            <span>Prompt injections neutralized: {lastMeta.threats}</span>
          </div>
        )}
      </div>
    </div>
  );
};
