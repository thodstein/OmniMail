import React, { useState } from 'react';
import {
  UserCheck,
  ThumbsUp,
  ThumbsDown,
  CheckCircle2,
  Sparkles,
  Loader2,
  AlertTriangle,
} from 'lucide-react';
import { ScreenerSender } from '../types/mail';
import { PrivacyGateMode, runAiTask } from '../services/aiClient';

interface ColdDetectResult {
  isColdOutreach: boolean;
  coldScore: number;
  intent: string;
  recommendation: 'allow' | 'screen_carefully' | 'block';
  reason: string;
}

interface ScreenerViewProps {
  senders: ScreenerSender[];
  privacyMode: PrivacyGateMode;
  onAccept: (senderId: string) => void;
  onBlock: (senderId: string) => void;
}

export const ScreenerView: React.FC<ScreenerViewProps> = ({
  senders,
  privacyMode,
  onAccept,
  onBlock,
}) => {
  const [analyzingId, setAnalyzingId] = useState<string | null>(null);
  const [batchLoading, setBatchLoading] = useState(false);
  const [batchError, setBatchError] = useState<string | null>(null);
  const [aiResults, setAiResults] = useState<Record<string, ColdDetectResult>>({});
  const [aiErrors, setAiErrors] = useState<Record<string, string>>({});

  const pendingSenders = senders.filter((s) => s.status === 'pending');
  const acceptedCount = senders.filter((s) => s.status === 'accepted').length;
  const blockedCount = senders.filter((s) => s.status === 'blocked').length;

  const handleBatchAudit = async () => {
    if (pendingSenders.length === 0) return;
    setBatchLoading(true);
    setBatchError(null);
    try {
      const listText = pendingSenders
        .map((s) => `[ID: ${s.id}] ${s.name} <${s.email}> | Snippet: "${s.subjectSnippet}"`)
        .join('\n');
      const res = await runAiTask<{ results: Array<ColdDetectResult & { senderId: string }> }>(
        'screener_batch_audit',
        { text: listText },
        privacyMode
      );
      if (res.data?.results) {
        const next: Record<string, ColdDetectResult> = { ...aiResults };
        for (const r of res.data.results) {
          next[r.senderId] = {
            isColdOutreach: r.isColdOutreach,
            coldScore: r.coldScore,
            intent: r.intent,
            recommendation: r.recommendation,
            reason: r.reason,
          };
        }
        setAiResults(next);
      }
    } catch (err: unknown) {
      setBatchError(err instanceof Error ? err.message : 'Batch screener audit failed.');
    } finally {
      setBatchLoading(false);
    }
  };

  const handleAnalyzeSender = async (sender: ScreenerSender) => {
    setAnalyzingId(sender.id);
    setAiErrors((prev) => ({ ...prev, [sender.id]: '' }));
    try {
      const res = await runAiTask<ColdDetectResult>(
        'cold_email_detect',
        {
          sender: `${sender.name} <${sender.email}>`,
          subject: sender.subjectSnippet,
          text: sender.subjectSnippet,
        },
        privacyMode
      );
      if (res.data) {
        setAiResults((prev) => ({ ...prev, [sender.id]: res.data! }));
      }
    } catch (err: unknown) {
      setAiErrors((prev) => ({
        ...prev,
        [sender.id]: err instanceof Error ? err.message : 'Cold email analysis failed.',
      }));
    } finally {
      setAnalyzingId(null);
    }
  };

  return (
    <div className="flex-1 flex flex-col bg-slate-950 p-6 overflow-y-auto select-none">
      {/* Header */}
      <div className="max-w-3xl mx-auto w-full mb-6">
        <div className="flex items-center gap-3 mb-2">
          <div className="w-10 h-10 rounded-xl bg-emerald-950 border border-emerald-700/50 flex items-center justify-center text-emerald-400">
            <UserCheck className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-xl font-bold text-slate-100 tracking-tight">
              The Screener (Hey-Style Gatekeeper)
            </h2>
            <p className="text-xs text-slate-400">
              First-time senders wait here for your permission. Run AI Cold Email Detection before deciding who enters your inbox.
            </p>
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 flex-wrap pt-2 border-t border-slate-800">
          <div className="flex items-center gap-4 text-xs font-mono text-slate-400">
            <span className="text-emerald-400 font-semibold">{pendingSenders.length} Pending Approval</span>
            <span>·</span>
            <span>{acceptedCount} Approved Senders</span>
            <span>·</span>
            <span className="text-red-400">{blockedCount} Blocked</span>
          </div>
          {pendingSenders.length > 0 && (
            <button
              onClick={handleBatchAudit}
              disabled={batchLoading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-semibold shadow"
            >
              {batchLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
              <span>AI Audit All ({pendingSenders.length})</span>
            </button>
          )}
        </div>
        {batchError && (
          <div className="mt-2 p-2.5 rounded-lg bg-red-500/10 border border-red-500/30 text-red-200 text-xs flex items-center gap-2">
            <AlertTriangle className="w-3.5 h-3.5 text-red-400 shrink-0" />
            <span>{batchError}</span>
          </div>
        )}
      </div>

      {/* Senders Queue */}
      <div className="max-w-3xl mx-auto w-full space-y-4">
        {pendingSenders.length === 0 ? (
          <div className="p-12 text-center border border-dashed border-slate-800 rounded-xl bg-slate-900/20">
            <CheckCircle2 className="w-10 h-10 text-emerald-400 mx-auto mb-2" />
            <h3 className="text-sm font-semibold text-slate-200">The Screener Queue is Clear!</h3>
            <p className="text-xs text-slate-500 mt-1">
              No unknown senders are waiting. All incoming emails from approved contacts will route directly to your Inbox.
            </p>
          </div>
        ) : (
          pendingSenders.map((sender) => {
            const analysis = aiResults[sender.id];
            const err = aiErrors[sender.id];
            return (
              <div
                key={sender.id}
                className="p-5 rounded-xl bg-slate-900/60 border border-slate-800 hover:border-slate-700 transition-all space-y-3"
              >
                <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <div className="w-8 h-8 rounded-full bg-slate-800 flex items-center justify-center font-bold text-xs text-indigo-300">
                        {sender.name.slice(0, 1)}
                      </div>
                      <div>
                        <span className="font-semibold text-sm text-slate-100">{sender.name}</span>
                        <span className="text-xs font-mono text-slate-400 ml-2">&lt;{sender.email}&gt;</span>
                      </div>
                    </div>

                    <div className="text-xs text-slate-300 pl-10 font-medium">&ldquo;{sender.subjectSnippet}&rdquo;</div>

                    <div className="text-[11px] font-mono text-slate-500 pl-10">
                      First contact attempt:{' '}
                      {new Date(sender.firstMessageDate).toLocaleDateString([], {
                        day: 'numeric',
                        month: 'short',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0 flex-wrap w-full md:w-auto justify-end">
                    <button
                      onClick={() => handleAnalyzeSender(sender)}
                      disabled={analyzingId === sender.id}
                      className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-indigo-950/70 hover:bg-indigo-900/80 text-indigo-300 border border-indigo-700/50 text-xs font-medium transition-all disabled:opacity-50"
                      title="Run AI Cold Email & Spam Intent Detection"
                    >
                      {analyzingId === sender.id ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Sparkles className="w-3.5 h-3.5" />
                      )}
                      <span>AI Detect</span>
                    </button>

                    <button
                      onClick={() => onBlock(sender.id)}
                      className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-red-950/60 hover:bg-red-900 text-red-300 border border-red-800/60 text-xs font-medium transition-all active:scale-95"
                    >
                      <ThumbsDown className="w-4 h-4" />
                      <span>Block</span>
                    </button>

                    <button
                      onClick={() => onAccept(sender.id)}
                      className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold shadow-md shadow-emerald-600/20 transition-all active:scale-95"
                    >
                      <ThumbsUp className="w-4 h-4" />
                      <span>Let In</span>
                    </button>
                  </div>
                </div>

                {err && (
                  <div className="p-2.5 rounded-lg bg-red-500/10 border border-red-500/30 text-red-200 text-xs flex items-start gap-2">
                    <AlertTriangle className="w-3.5 h-3.5 text-red-400 shrink-0 mt-0.5" />
                    <span>{err}</span>
                  </div>
                )}

                {analysis && (
                  <div className="p-3 rounded-lg bg-slate-950 border border-indigo-500/30 text-xs space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        className={`font-mono font-bold px-1.5 py-0.5 rounded text-[10px] uppercase ${
                          analysis.recommendation === 'block'
                            ? 'bg-red-500/20 text-red-300'
                            : analysis.recommendation === 'allow'
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : 'bg-amber-500/20 text-amber-300'
                        }`}
                      >
                        {analysis.recommendation.replace('_', ' ')}
                      </span>
                      <span className="font-mono text-slate-300">Cold Score: {analysis.coldScore}/100</span>
                      <span className="text-indigo-300 font-medium">{analysis.intent}</span>
                    </div>
                    <p className="text-slate-400">{analysis.reason}</p>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
