import React, { useState } from 'react';
import { Clock, Send, CheckCircle2, XCircle, Mail, Sparkles, Loader2, Copy, Check, Plus, CalendarClock, AlertTriangle } from 'lucide-react';
import { FollowUpItem, ScheduledEmailItem } from '../types/mail';
import { PrivacyGateMode, runAiTask } from '../services/aiClient';
import { classifyFollowUpUrgency } from '../logic/vaultAndAudit';
import { isScheduledActive } from '../logic/scheduledSend';

interface SendTimeRecommendation {
  recommendedIso: string;
  recommendedLabel: string;
  confidence: number;
  reason: string;
}

interface FollowUpsAndScheduledViewProps {
  followUps: FollowUpItem[];
  scheduledEmails: ScheduledEmailItem[];
  privacyMode?: PrivacyGateMode;
  onResolveFollowUp: (id: string) => void;
  onCancelScheduled: (id: string) => void;
  onSendScheduledNow: (id: string) => void;
  onRescheduleEmail?: (id: string, nextIso: string) => void;
  onAddFollowUpManual?: (item: Omit<FollowUpItem, 'id' | 'resolved'>) => void;
  onDraftEmail?: (body: string) => void;
  onOpenEmail: (emailId: string) => void;
}

export const FollowUpsAndScheduledView: React.FC<FollowUpsAndScheduledViewProps> = ({
  followUps,
  scheduledEmails,
  privacyMode = 'PiiRedactedCloud',
  onResolveFollowUp,
  onCancelScheduled,
  onSendScheduledNow,
  onRescheduleEmail,
  onAddFollowUpManual,
  onDraftEmail,
  onOpenEmail,
}) => {
  const [nudgeLoadingId, setNudgeLoadingId] = useState<string | null>(null);
  const [nudges, setNudges] = useState<Record<string, string>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [nudgeError, setNudgeError] = useState<string | null>(null);
  const [optLoadingId, setOptLoadingId] = useState<string | null>(null);
  const [sendTimeRecs, setSendTimeRecs] = useState<Record<string, SendTimeRecommendation>>({});
  const [newSubject, setNewSubject] = useState('');
  const [newRecipient, setNewRecipient] = useState('');
  const [newDueDays, setNewDueDays] = useState(2);

  const pendingFollowUps = followUps.filter((f) => !f.resolved);
  const queuedScheduled = scheduledEmails.filter(isScheduledActive);

  const handleDraftNudge = async (f: FollowUpItem) => {
    setNudgeLoadingId(f.id);
    setNudgeError(null);
    try {
      const res = await runAiTask(
        'draft_follow_up',
        {
          subject: f.subject,
          sender: f.recipient,
          instruction: `Gentle reminder due ${new Date(f.dueDate).toLocaleDateString()}.`,
        },
        privacyMode
      );
      if (res.text) {
        setNudges((prev) => ({ ...prev, [f.id]: res.text! }));
      }
    } catch (err: unknown) {
      setNudgeError(err instanceof Error ? err.message : 'Failed to draft follow-up nudge.');
    } finally {
      setNudgeLoadingId(null);
    }
  };

  const handleOptimizeSendTime = async (item: ScheduledEmailItem) => {
    setOptLoadingId(item.id);
    setNudgeError(null);
    try {
      const plain = item.bodyHtml.replace(/<[^>]+>/g, ' ').slice(0, 400);
      const res = await runAiTask<SendTimeRecommendation>(
        'optimize_send_time',
        {
          subject: item.subject,
          sender: item.to.join(', '),
          text: plain || item.subject,
          instruction: new Date().toISOString(),
        },
        privacyMode
      );
      if (res.data) {
        setSendTimeRecs((prev) => ({ ...prev, [item.id]: res.data! }));
      }
    } catch (err: unknown) {
      setNudgeError(err instanceof Error ? err.message : 'Failed to optimize send time.');
    } finally {
      setOptLoadingId(null);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto bg-slate-950 p-6 space-y-6 select-none">
      <div className="flex items-center gap-3">
        <div className="w-9 h-9 rounded-lg bg-amber-600/20 border border-amber-500/30 flex items-center justify-center text-amber-400">
          <Clock className="w-5 h-5" />
        </div>
        <div>
          <h2 className="text-base font-bold text-slate-100">Follow-Ups & Scheduled Outbox</h2>
          <p className="text-xs text-slate-400">
            Track emails awaiting a reply and manage Send Later messages queued for future delivery.
          </p>
        </div>
      </div>

      {/* Scheduled Outbox */}
      <div className="p-4 rounded-xl bg-slate-900 border border-slate-800 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-bold uppercase tracking-wider text-indigo-300 flex items-center gap-2">
            <Send className="w-3.5 h-3.5" />
            <span>Scheduled Emails ({queuedScheduled.length})</span>
          </h3>
        </div>

        {queuedScheduled.length === 0 ? (
          <div className="py-6 text-center text-xs text-slate-500 border border-dashed border-slate-800 rounded-lg">
            No scheduled emails. Use &ldquo;Send Later&rdquo; inside the Compose window to queue a message.
          </div>
        ) : (
          <div className="space-y-2">
            {queuedScheduled.map((item) => {
              const isSending = item.status === 'sending';
              const isFailed = item.status === 'failed';
              return (
              <div
                key={item.id}
                className={`p-3 rounded-lg bg-slate-950 border space-y-2.5 ${
                  isFailed ? 'border-red-700/50' : 'border-slate-800'
                }`}
              >
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs font-semibold text-slate-100 truncate">{item.subject}</span>
                      {isSending && (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded font-mono text-[10px] border bg-indigo-950/70 border-indigo-700/60 text-indigo-200">
                          <Loader2 className="w-2.5 h-2.5 animate-spin" />
                          Sending…
                        </span>
                      )}
                      {isFailed && (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded font-mono text-[10px] border bg-red-950/70 border-red-700/60 text-red-200">
                          <AlertTriangle className="w-2.5 h-2.5" />
                          Failed
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-400 font-mono truncate">To: {item.to.join(', ')}</div>
                    <div className="text-[10px] text-amber-300">
                      Scheduled for: {new Date(item.sendAt).toLocaleString()}
                    </div>
                    {item.lastError && (
                      <div className="text-[10px] text-red-300 select-text break-words">{item.lastError}</div>
                    )}
                    {item.status === 'scheduled' && item.nextAttemptAt && (
                      <div className="text-[10px] text-slate-400">
                        Next retry: {new Date(item.nextAttemptAt).toLocaleString()}
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-2 shrink-0 flex-wrap">
                    <button
                      onClick={() => handleOptimizeSendTime(item)}
                      disabled={optLoadingId === item.id || isSending}
                      className="flex items-center gap-1 px-2.5 py-1 rounded bg-indigo-600/20 hover:bg-indigo-600/35 border border-indigo-500/35 text-indigo-200 text-xs font-medium disabled:opacity-50"
                      title="Recommend optimal send window with AI"
                    >
                      {optLoadingId === item.id ? <Loader2 className="w-3 h-3 animate-spin" /> : <CalendarClock className="w-3 h-3" />}
                      <span>AI Best Time</span>
                    </button>
                    <button
                      onClick={() => onSendScheduledNow(item.id)}
                      disabled={isSending}
                      className="flex items-center gap-1 px-2.5 py-1 rounded bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium disabled:opacity-50"
                    >
                      <Send className="w-3 h-3" />
                      <span>{isFailed ? 'Retry Now' : 'Send Now'}</span>
                    </button>
                    <button
                      onClick={() => onCancelScheduled(item.id)}
                      disabled={isSending}
                      className="flex items-center gap-1 px-2.5 py-1 rounded bg-slate-800 hover:bg-red-500/20 text-slate-300 hover:text-red-300 text-xs disabled:opacity-50"
                    >
                      <XCircle className="w-3 h-3" />
                      <span>Cancel</span>
                    </button>
                  </div>
                </div>
                {sendTimeRecs[item.id] && (
                  <div className="p-2.5 rounded bg-indigo-950/35 border border-indigo-500/30 text-[11px] flex flex-wrap items-center justify-between gap-2 select-text">
                    <div className="space-y-0.5 min-w-0">
                      <div className="text-indigo-200 font-semibold">
                        Recommended: {sendTimeRecs[item.id].recommendedLabel}{' '}
                        <span className="font-mono text-[10px] text-emerald-300">({sendTimeRecs[item.id].confidence}% confidence)</span>
                      </div>
                      <div className="text-slate-300">{sendTimeRecs[item.id].reason}</div>
                    </div>
                    {onRescheduleEmail && !Number.isNaN(Date.parse(sendTimeRecs[item.id].recommendedIso)) && (
                      <button
                        onClick={() => {
                          onRescheduleEmail(item.id, sendTimeRecs[item.id].recommendedIso);
                          setSendTimeRecs((prev) => {
                            const next = { ...prev };
                            delete next[item.id];
                            return next;
                          });
                        }}
                        className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-semibold shrink-0"
                      >
                        Apply Time
                      </button>
                    )}
                  </div>
                )}
              </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Follow-Up Reminders */}
      <div className="p-4 rounded-xl bg-slate-900 border border-slate-800 space-y-3">
        <h3 className="text-xs font-bold uppercase tracking-wider text-amber-300 flex items-center gap-2">
          <Clock className="w-3.5 h-3.5" />
          <span>Awaiting Reply Follow-Ups ({pendingFollowUps.length})</span>
        </h3>

        {nudgeError && (
          <div className="p-2.5 rounded-lg bg-red-500/10 border border-red-500/30 text-red-200 text-xs">
            {nudgeError}
          </div>
        )}

        {onAddFollowUpManual && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!newSubject.trim() || !newRecipient.trim()) return;
              onAddFollowUpManual({
                emailId: '',
                subject: newSubject.trim(),
                recipient: newRecipient.trim(),
                dueDate: new Date(Date.now() + newDueDays * 24 * 3600 * 1000).toISOString(),
              });
              setNewSubject('');
              setNewRecipient('');
            }}
            className="flex items-center gap-2 flex-wrap pt-1"
          >
            <input
              type="text"
              value={newSubject}
              onChange={(e) => setNewSubject(e.target.value)}
              placeholder="Follow-up subject..."
              className="flex-1 min-w-[160px] bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-100 outline-none focus:border-amber-500"
            />
            <input
              type="text"
              value={newRecipient}
              onChange={(e) => setNewRecipient(e.target.value)}
              placeholder="Waiting on (name or email)"
              className="w-48 bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-100 outline-none focus:border-amber-500"
            />
            <select
              value={newDueDays}
              onChange={(e) => setNewDueDays(Number(e.target.value))}
              className="bg-slate-950 border border-slate-700 rounded-lg px-2 py-1.5 text-xs text-slate-200 outline-none"
            >
              <option value={1}>Due in 1d</option>
              <option value={2}>Due in 2d</option>
              <option value={5}>Due in 5d</option>
              <option value={7}>Due in 1w</option>
            </select>
            <button
              type="submit"
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-xs font-semibold"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add</span>
            </button>
          </form>
        )}

        {pendingFollowUps.length === 0 ? (
          <div className="py-6 text-center text-xs text-slate-500 border border-dashed border-slate-800 rounded-lg">
            No pending follow-up reminders. Click &ldquo;Follow Up&rdquo; inside any email or add one above.
          </div>
        ) : (
          <div className="space-y-2">
            {pendingFollowUps.map((f) => {
              const urgency = classifyFollowUpUrgency(f.dueDate);
              return (
              <div key={f.id} className="p-3 rounded-lg bg-slate-950 border border-slate-800 space-y-2.5">
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      {f.emailId ? (
                        <button
                          onClick={() => onOpenEmail(f.emailId)}
                          className="text-xs font-semibold text-indigo-300 hover:underline flex items-center gap-1.5 text-left"
                        >
                          <Mail className="w-3.5 h-3.5 shrink-0" />
                          <span className="truncate">{f.subject}</span>
                        </button>
                      ) : (
                        <span className="text-xs font-semibold text-slate-100">{f.subject}</span>
                      )}
                      <span
                        className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded font-mono text-[10px] border ${
                          urgency.urgency === 'overdue'
                            ? 'bg-red-950/70 border-red-700/60 text-red-300'
                            : urgency.urgency === 'due_soon'
                            ? 'bg-amber-950/70 border-amber-700/60 text-amber-300'
                            : 'bg-slate-900 border-slate-700 text-slate-400'
                        }`}
                      >
                        {urgency.urgency === 'overdue' && <AlertTriangle className="w-2.5 h-2.5" />}
                        {urgency.label}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-400">
                      Waiting on: {f.recipient} · Due: {new Date(f.dueDate).toLocaleDateString()}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0 flex-wrap">
                    <button
                      onClick={() => handleDraftNudge(f)}
                      disabled={nudgeLoadingId === f.id}
                      className="flex items-center gap-1 px-2.5 py-1 rounded bg-indigo-600/20 hover:bg-indigo-600/35 text-indigo-200 text-xs font-medium border border-indigo-500/30 disabled:opacity-50"
                    >
                      {nudgeLoadingId === f.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                      <span>AI Nudge</span>
                    </button>
                    <button
                      onClick={() => onResolveFollowUp(f.id)}
                      className="flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-600/20 hover:bg-emerald-600/35 text-emerald-300 text-xs font-medium border border-emerald-500/30"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Mark Resolved</span>
                    </button>
                  </div>
                </div>
                {nudges[f.id] && (
                  <div className="p-2.5 rounded bg-slate-900 border border-indigo-500/30 text-xs text-slate-200 space-y-2 select-text">
                    <p className="whitespace-pre-wrap leading-relaxed">{nudges[f.id]}</p>
                    <div className="flex items-center gap-2 flex-wrap">
                      <button
                        onClick={() => {
                          navigator.clipboard.writeText(nudges[f.id]);
                          setCopiedId(f.id);
                          setTimeout(() => setCopiedId(null), 1500);
                        }}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px]"
                      >
                        {copiedId === f.id ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                        <span>{copiedId === f.id ? 'Copied!' : 'Copy Nudge'}</span>
                      </button>
                      {onDraftEmail && (
                        <button
                          onClick={() => onDraftEmail(nudges[f.id])}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-indigo-600 hover:bg-indigo-500 text-white text-[11px] font-semibold"
                        >
                          <Send className="w-3 h-3" />
                          <span>Open in Composer</span>
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
