import React, { useState } from 'react';
import {
  Sparkles,
  Loader2,
  AlertTriangle,
  ArrowRight,
  Gauge,
  ShieldAlert,
  CheckCircle2,
  Zap,
  RefreshCw,
} from 'lucide-react';
import { EmailCategory, EmailMessage } from '../types/mail';
import { PrivacyGateMode, runAiTask } from '../services/aiClient';

export interface DailyBriefingData {
  headline: string;
  urgentItems: Array<{ emailId: string; title: string; whyNow: string }>;
  decisionsNeeded: string[];
  riskAlerts: string[];
  quickWins: string[];
}

export interface BatchTriageItem {
  emailId: string;
  urgencyScore: number;
  suggestedCategory: EmailCategory;
  actionTag: string;
}

interface DailyBriefingViewProps {
  emails: EmailMessage[];
  privacyMode: PrivacyGateMode;
  onOpenEmail: (email: EmailMessage) => void;
  onApplyBatchTriage: (items: BatchTriageItem[]) => void;
}

export const DailyBriefingView: React.FC<DailyBriefingViewProps> = ({
  emails,
  privacyMode,
  onOpenEmail,
  onApplyBatchTriage,
}) => {
  const [briefing, setBriefing] = useState<DailyBriefingData | null>(null);
  const [briefingMeta, setBriefingMeta] = useState<{ piiRedacted: number; model: string } | null>(null);
  const [loadingBriefing, setLoadingBriefing] = useState(false);
  const [briefingError, setBriefingError] = useState<string | null>(null);

  const [triageResults, setTriageResults] = useState<BatchTriageItem[] | null>(null);
  const [loadingTriage, setLoadingTriage] = useState(false);
  const [triageError, setTriageError] = useState<string | null>(null);

  const activeInbox = emails.filter((e) => e.folder === 'inbox' || e.folder === 'screener');

  const buildDigestText = () =>
    activeInbox
      .slice(0, 15)
      .map(
        (m) =>
          `[ID: ${m.id}] Read:${m.isRead ? 'yes' : 'no'} | From: ${m.from.name} <${m.from.email}> | Subject: ${m.subject} | Auth: dkim=${m.securityRadar.dkim}, spoof=${m.securityRadar.hasHomoglyphSpoof}\nSnippet: ${m.bodyPlain.slice(0, 320)}`
      )
      .join('\n\n---\n\n');

  const handleGenerateBriefing = async () => {
    setLoadingBriefing(true);
    setBriefingError(null);
    try {
      const res = await runAiTask<DailyBriefingData>(
        'daily_briefing',
        { text: buildDigestText() },
        privacyMode
      );
      if (!res.data) throw new Error('Model did not return briefing JSON.');
      setBriefing(res.data);
      setBriefingMeta({ piiRedacted: res.piiRedactedCount, model: res.model });
    } catch (err: unknown) {
      setBriefingError(err instanceof Error ? err.message : 'Failed to generate daily briefing.');
    } finally {
      setLoadingBriefing(false);
    }
  };

  const handleRunBatchTriage = async () => {
    setLoadingTriage(true);
    setTriageError(null);
    try {
      const res = await runAiTask<{ items: BatchTriageItem[] }>(
        'batch_triage',
        { text: buildDigestText() },
        privacyMode
      );
      const items = res.data?.items || [];
      setTriageResults(items);
      if (items.length > 0) {
        onApplyBatchTriage(items);
      }
    } catch (err: unknown) {
      setTriageError(err instanceof Error ? err.message : 'Batch triage failed.');
    } finally {
      setLoadingTriage(false);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto bg-slate-950 p-6 space-y-6 select-none">
      <div className="max-w-4xl mx-auto space-y-6">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-indigo-600/30 to-amber-500/20 border border-indigo-500/40 flex items-center justify-center text-indigo-300">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-xl font-bold text-slate-100 tracking-tight">
                AI Morning Briefing &amp; Batch Triage
              </h2>
              <p className="text-xs text-slate-400">
                Synthesize {activeInbox.length} active messages into urgent actions, risks, and priority scores ({privacyMode}).
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              onClick={handleRunBatchTriage}
              disabled={loadingTriage || activeInbox.length === 0}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 text-xs font-semibold disabled:opacity-50"
            >
              {loadingTriage ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Gauge className="w-3.5 h-3.5 text-amber-400" />}
              <span>Auto-Triage Inbox</span>
            </button>

            <button
              onClick={handleGenerateBriefing}
              disabled={loadingBriefing || activeInbox.length === 0}
              className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold shadow-md shadow-indigo-600/20 disabled:opacity-50"
            >
              {loadingBriefing ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : briefing ? (
                <RefreshCw className="w-3.5 h-3.5" />
              ) : (
                <Sparkles className="w-3.5 h-3.5" />
              )}
              <span>{briefing ? 'Refresh Briefing' : 'Generate Briefing'}</span>
            </button>
          </div>
        </div>

        {/* Errors */}
        {briefingError && (
          <div className="p-3.5 rounded-xl bg-red-500/10 border border-red-500/30 text-red-200 text-xs flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
            <span>{briefingError}</span>
          </div>
        )}
        {triageError && (
          <div className="p-3.5 rounded-xl bg-red-500/10 border border-red-500/30 text-red-200 text-xs flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
            <span>{triageError}</span>
          </div>
        )}

        {/* Empty state */}
        {!briefing && !triageResults && !loadingBriefing && !loadingTriage && (
          <div className="p-10 rounded-xl border border-dashed border-slate-800 bg-slate-900/20 text-center space-y-2">
            <Sparkles className="w-8 h-8 text-indigo-400 mx-auto" />
            <p className="text-sm font-semibold text-slate-200">Ready to brief your inbox</p>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Click <strong>Generate Briefing</strong> for an executive summary of priorities and security risks, or <strong>Auto-Triage Inbox</strong> to score every email and attach priority badges in the list.
            </p>
          </div>
        )}

        {/* Briefing Card */}
        {briefing && (
          <div className="space-y-4 select-text">
            <div className="p-5 rounded-xl bg-gradient-to-br from-indigo-950/60 to-slate-900 border border-indigo-500/30 space-y-2">
              <div className="text-[10px] font-mono uppercase tracking-wider text-indigo-300">Executive Headline</div>
              <p className="text-base font-bold text-slate-100 leading-snug">{briefing.headline}</p>
              {briefingMeta && (
                <div className="text-[10px] font-mono text-slate-400 pt-1">
                  Model: {briefingMeta.model} · PII masked locally: {briefingMeta.piiRedacted}
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Urgent Items */}
              <div className="p-4 rounded-xl bg-slate-900 border border-slate-800 space-y-2.5">
                <h3 className="text-xs font-bold uppercase tracking-wider text-amber-300 flex items-center gap-1.5">
                  <Zap className="w-3.5 h-3.5" /> Urgent Items
                </h3>
                {briefing.urgentItems.length === 0 ? (
                  <p className="text-xs text-slate-500">No urgent items flagged.</p>
                ) : (
                  <div className="space-y-2">
                    {briefing.urgentItems.map((item, i) => {
                      const target = emails.find((e) => e.id === item.emailId);
                      return (
                        <div key={i} className="p-2.5 rounded-lg bg-slate-950 border border-slate-800 space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-slate-100">{item.title}</span>
                            {target && (
                              <button
                                onClick={() => onOpenEmail(target)}
                                className="text-[10px] text-indigo-400 hover:text-indigo-300 flex items-center gap-0.5 shrink-0"
                              >
                                Open <ArrowRight className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                          <p className="text-[11px] text-slate-400">{item.whyNow}</p>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Risk Alerts */}
              <div className="p-4 rounded-xl bg-slate-900 border border-slate-800 space-y-2.5">
                <h3 className="text-xs font-bold uppercase tracking-wider text-red-300 flex items-center gap-1.5">
                  <ShieldAlert className="w-3.5 h-3.5" /> Security &amp; Risk Alerts
                </h3>
                {briefing.riskAlerts.length === 0 ? (
                  <p className="text-xs text-slate-500">No suspicious risks detected.</p>
                ) : (
                  <ul className="space-y-1.5 text-xs text-red-200 list-disc list-inside">
                    {briefing.riskAlerts.map((r, i) => <li key={i}>{r}</li>)}
                  </ul>
                )}
              </div>

              {/* Decisions Needed */}
              <div className="p-4 rounded-xl bg-slate-900 border border-slate-800 space-y-2.5">
                <h3 className="text-xs font-bold uppercase tracking-wider text-indigo-300">Decisions Needed</h3>
                {briefing.decisionsNeeded.length === 0 ? (
                  <p className="text-xs text-slate-500">No pending approvals.</p>
                ) : (
                  <ul className="space-y-1.5 text-xs text-slate-200 list-disc list-inside">
                    {briefing.decisionsNeeded.map((d, i) => <li key={i}>{d}</li>)}
                  </ul>
                )}
              </div>

              {/* Quick Wins */}
              <div className="p-4 rounded-xl bg-slate-900 border border-slate-800 space-y-2.5">
                <h3 className="text-xs font-bold uppercase tracking-wider text-emerald-300 flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5" /> Quick Wins
                </h3>
                {briefing.quickWins.length === 0 ? (
                  <p className="text-xs text-slate-500">All clear.</p>
                ) : (
                  <ul className="space-y-1.5 text-xs text-emerald-200 list-disc list-inside">
                    {briefing.quickWins.map((w, i) => <li key={i}>{w}</li>)}
                  </ul>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Batch Triage Leaderboard */}
        {triageResults && triageResults.length > 0 && (
          <div className="p-4 rounded-xl bg-slate-900 border border-slate-800 space-y-3 select-text">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wider text-amber-300 flex items-center gap-1.5">
                <Gauge className="w-4 h-4" /> AI Priority Triage Applied ({triageResults.length} emails)
              </h3>
              <span className="text-[10px] font-mono text-emerald-400">Synced to Inbox List</span>
            </div>
            <div className="space-y-1.5">
              {[...triageResults]
                .sort((a, b) => b.urgencyScore - a.urgencyScore)
                .map((item) => {
                  const target = emails.find((e) => e.id === item.emailId);
                  if (!target) return null;
                  return (
                    <button
                      key={item.emailId}
                      onClick={() => onOpenEmail(target)}
                      className="w-full p-2.5 rounded-lg bg-slate-950 hover:bg-slate-800/80 border border-slate-800 flex items-center justify-between gap-3 text-left"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-100 truncate">{target.subject}</div>
                        <div className="text-[10px] text-slate-400 font-mono">
                          {target.from.name} · Category: {item.suggestedCategory} · Action: {item.actionTag}
                        </div>
                      </div>
                      <span
                        className={`font-mono text-xs font-bold px-2 py-0.5 rounded shrink-0 ${
                          item.urgencyScore >= 75
                            ? 'bg-red-500/20 text-red-300'
                            : item.urgencyScore >= 40
                            ? 'bg-amber-500/20 text-amber-300'
                            : 'bg-emerald-500/20 text-emerald-300'
                        }`}
                      >
                        P:{item.urgencyScore}
                      </span>
                    </button>
                  );
                })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
