import React from 'react';
import { UserCheck, ThumbsUp, ThumbsDown, Shield, CheckCircle2, Ban, Mail } from 'lucide-react';
import { ScreenerSender } from '../types/mail';

interface ScreenerViewProps {
  senders: ScreenerSender[];
  onAccept: (senderId: string) => void;
  onBlock: (senderId: string) => void;
}

export const ScreenerView: React.FC<ScreenerViewProps> = ({
  senders,
  onAccept,
  onBlock
}) => {
  const pendingSenders = senders.filter((s) => s.status === 'pending');
  const acceptedCount = senders.filter((s) => s.status === 'accepted').length;
  const blockedCount = senders.filter((s) => s.status === 'blocked').length;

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
              First-time senders wait here for your permission. Decide who earns a spot in your inbox.
            </p>
          </div>
        </div>

        {/* Stats */}
        <div className="flex items-center gap-4 text-xs font-mono text-slate-400 pt-2 border-t border-slate-800">
          <span className="text-emerald-400 font-semibold">{pendingSenders.length} Pending Approval</span>
          <span>·</span>
          <span>{acceptedCount} Approved Senders</span>
          <span>·</span>
          <span className="text-red-400">{blockedCount} Blocked</span>
        </div>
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
          pendingSenders.map((sender) => (
            <div
              key={sender.id}
              className="p-5 rounded-xl bg-slate-900/60 border border-slate-800 hover:border-slate-700 transition-all flex flex-col md:flex-row items-start md:items-center justify-between gap-4"
            >
              <div className="space-y-1 min-w-0">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-full bg-slate-800 flex items-center justify-center font-bold text-xs text-indigo-300">
                    {sender.name.slice(0, 1)}
                  </div>
                  <div>
                    <span className="font-semibold text-sm text-slate-100">
                      {sender.name}
                    </span>
                    <span className="text-xs font-mono text-slate-400 ml-2">
                      &lt;{sender.email}&gt;
                    </span>
                  </div>
                </div>

                <div className="text-xs text-slate-300 pl-10 font-medium">
                  "{sender.subjectSnippet}"
                </div>

                <div className="text-[11px] font-mono text-slate-500 pl-10">
                  First contact attempt: {new Date(sender.firstMessageDate).toLocaleDateString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                </div>
              </div>

              {/* Action Buttons */}
              <div className="flex items-center gap-2 shrink-0 w-full md:w-auto justify-end">
                <button
                  onClick={() => onBlock(sender.id)}
                  className="flex-1 md:flex-initial flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-red-950/60 hover:bg-red-900 text-red-300 border border-red-800/60 text-xs font-medium transition-all active:scale-95"
                  title="Block sender forever: future emails will be silently dropped"
                >
                  <ThumbsDown className="w-4 h-4" />
                  <span>No, Block</span>
                </button>

                <button
                  onClick={() => onAccept(sender.id)}
                  className="flex-1 md:flex-initial flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold shadow-md shadow-emerald-600/20 transition-all active:scale-95"
                  title="Accept sender: deliver this email to Inbox and whitelist address"
                >
                  <ThumbsUp className="w-4 h-4" />
                  <span>Yes, Let in</span>
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
};
