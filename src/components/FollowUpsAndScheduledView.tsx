import React from 'react';
import { Clock, Send, CheckCircle2, XCircle, Mail } from 'lucide-react';
import { FollowUpItem, ScheduledEmailItem } from '../types/mail';

interface FollowUpsAndScheduledViewProps {
  followUps: FollowUpItem[];
  scheduledEmails: ScheduledEmailItem[];
  onResolveFollowUp: (id: string) => void;
  onCancelScheduled: (id: string) => void;
  onSendScheduledNow: (id: string) => void;
  onOpenEmail: (emailId: string) => void;
}

export const FollowUpsAndScheduledView: React.FC<FollowUpsAndScheduledViewProps> = ({
  followUps,
  scheduledEmails,
  onResolveFollowUp,
  onCancelScheduled,
  onSendScheduledNow,
  onOpenEmail,
}) => {
  const pendingFollowUps = followUps.filter((f) => !f.resolved);
  const queuedScheduled = scheduledEmails.filter((s) => s.status === 'scheduled');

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
            {queuedScheduled.map((item) => (
              <div key={item.id} className="p-3 rounded-lg bg-slate-950 border border-slate-800 flex items-center justify-between gap-3 flex-wrap">
                <div className="min-w-0 space-y-0.5">
                  <div className="text-xs font-semibold text-slate-100 truncate">{item.subject}</div>
                  <div className="text-[11px] text-slate-400 font-mono truncate">To: {item.to.join(', ')}</div>
                  <div className="text-[10px] text-amber-300">
                    Scheduled for: {new Date(item.sendAt).toLocaleString()}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    onClick={() => onSendScheduledNow(item.id)}
                    className="flex items-center gap-1 px-2.5 py-1 rounded bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium"
                  >
                    <Send className="w-3 h-3" />
                    <span>Send Now</span>
                  </button>
                  <button
                    onClick={() => onCancelScheduled(item.id)}
                    className="flex items-center gap-1 px-2.5 py-1 rounded bg-slate-800 hover:bg-red-500/20 text-slate-300 hover:text-red-300 text-xs"
                  >
                    <XCircle className="w-3 h-3" />
                    <span>Cancel</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Follow-Up Reminders */}
      <div className="p-4 rounded-xl bg-slate-900 border border-slate-800 space-y-3">
        <h3 className="text-xs font-bold uppercase tracking-wider text-amber-300 flex items-center gap-2">
          <Clock className="w-3.5 h-3.5" />
          <span>Awaiting Reply Follow-Ups ({pendingFollowUps.length})</span>
        </h3>

        {pendingFollowUps.length === 0 ? (
          <div className="py-6 text-center text-xs text-slate-500 border border-dashed border-slate-800 rounded-lg">
            No pending follow-up reminders. Click &ldquo;Follow Up&rdquo; inside any email to track a reply deadline.
          </div>
        ) : (
          <div className="space-y-2">
            {pendingFollowUps.map((f) => (
              <div key={f.id} className="p-3 rounded-lg bg-slate-950 border border-slate-800 flex items-center justify-between gap-3 flex-wrap">
                <div className="min-w-0 space-y-0.5">
                  <button
                    onClick={() => onOpenEmail(f.emailId)}
                    className="text-xs font-semibold text-indigo-300 hover:underline flex items-center gap-1.5 text-left"
                  >
                    <Mail className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{f.subject}</span>
                  </button>
                  <div className="text-[11px] text-slate-400">
                    Waiting on: {f.recipient} · Due: {new Date(f.dueDate).toLocaleDateString()}
                  </div>
                </div>
                <button
                  onClick={() => onResolveFollowUp(f.id)}
                  className="flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-600/20 hover:bg-emerald-600/35 text-emerald-300 text-xs font-medium border border-emerald-500/30"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Mark Resolved</span>
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
