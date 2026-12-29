import React, { useState } from 'react';
import { HardDrive, Trash2, CheckCircle2, Sparkles, Loader2, AlertTriangle, Archive } from 'lucide-react';
import { EmailMessage, Account } from '../types/mail';
import { estimateStorageSavings } from '../logic/headerForensics';
import { PrivacyGateMode, runAiTask } from '../services/aiClient';

interface CleanupAdvisorResult {
  summary: string;
  reclaimableEstimate: string;
  recommendations: Array<{
    emailId: string;
    action: 'delete' | 'archive' | 'keep';
    reason: string;
  }>;
}

interface StorageAnalyzerViewProps {
  emails: EmailMessage[];
  accounts: Account[];
  privacyMode?: PrivacyGateMode;
  onDeleteEmail: (emailId: string) => void;
  onArchiveEmail?: (emailId: string) => void;
  onBatchCleanNewsletters: () => void;
}

export const StorageAnalyzerView: React.FC<StorageAnalyzerViewProps> = ({
  emails,
  accounts,
  privacyMode = 'PiiRedactedCloud',
  onDeleteEmail,
  onArchiveEmail,
  onBatchCleanNewsletters
}) => {
  const [unsubscribedList, setUnsubscribedList] = useState<string[]>([]);
  const [advisorLoading, setAdvisorLoading] = useState(false);
  const [advisorError, setAdvisorError] = useState<string | null>(null);
  const [advisor, setAdvisor] = useState<CleanupAdvisorResult | null>(null);

  // Sort emails by size descending
  const heavyEmails = [...emails].filter((e) => e.folder !== 'trash').sort((a, b) => b.sizeBytes - a.sizeBytes);

  // Filter newsletters
  const newsletters = emails.filter((e) => e.folder !== 'trash' && (e.category === 'newsletters' || e.unsubscribeHeader));
  const newsletterSavings = estimateStorageSavings(emails, newsletters.map((n) => n.id));

  const totalUsedMb = accounts.reduce((acc, a) => acc + a.quotaUsedMb, 0);
  const totalLimitMb = accounts.reduce((acc, a) => acc + a.quotaTotalMb, 0);

  const handleUnsubscribe = (emailId: string) => {
    setUnsubscribedList((prev) => [...prev, emailId]);
  };

  const handleRunCleanupAdvisor = async () => {
    setAdvisorLoading(true);
    setAdvisorError(null);
    try {
      const inventory = heavyEmails
        .slice(0, 8)
        .map(
          (m) =>
            `[ID: ${m.id}] "${m.subject}" | From: ${m.from.email} | Category: ${m.category} | Size: ${(m.sizeBytes / 1024 / 1024).toFixed(2)} MB | Encrypted: ${m.securityRadar.isEncrypted}`
        )
        .join('\n');
      const res = await runAiTask<CleanupAdvisorResult>(
        'suggest_storage_cleanup',
        { text: inventory },
        privacyMode
      );
      if (res.data) setAdvisor(res.data);
    } catch (err: unknown) {
      setAdvisorError(err instanceof Error ? err.message : 'AI Cleanup Advisor failed.');
    } finally {
      setAdvisorLoading(false);
    }
  };

  return (
    <div className="flex-1 flex flex-col bg-slate-950 p-6 overflow-y-auto select-none">
      <div className="max-w-4xl mx-auto w-full space-y-6">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-sky-950 border border-sky-700/50 flex items-center justify-center text-sky-400">
              <HardDrive className="w-5 h-5 text-sky-400" />
            </div>
            <div>
              <h2 className="text-xl font-bold text-slate-100 tracking-tight flex items-center gap-2">
                Storage Space Analyzer & Newsletter Cleaner
              </h2>
              <p className="text-xs text-slate-400">
                Audit heavy attachments, reclaim disk space in SQLCipher, and 1-click unsubscribe from junk lists.
              </p>
            </div>
          </div>
          <button
            onClick={handleRunCleanupAdvisor}
            disabled={advisorLoading}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-semibold shadow"
          >
            {advisorLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
            <span>AI Cleanup Advisor</span>
          </button>
        </div>

        {advisorError && (
          <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-red-200 text-xs flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
            <span>{advisorError}</span>
          </div>
        )}

        {advisor && (
          <div className="p-4 rounded-xl bg-indigo-950/25 border border-indigo-500/35 space-y-3 text-xs select-text">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="font-semibold text-indigo-200 flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-indigo-400" />
                <span>AI Storage Reclamation Plan</span>
              </div>
              <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-emerald-950 border border-emerald-700/50 text-emerald-300">
                Est. savings: {advisor.reclaimableEstimate}
              </span>
            </div>
            <p className="text-slate-300">{advisor.summary}</p>
            <div className="space-y-1.5">
              {advisor.recommendations.map((rec, idx) => {
                const target = emails.find((e) => e.id === rec.emailId);
                return (
                  <div key={idx} className="p-2.5 rounded-lg bg-slate-950 border border-slate-800 flex items-center justify-between gap-3 flex-wrap">
                    <div className="min-w-0">
                      <div className="font-medium text-slate-100 truncate">
                        {target ? target.subject : rec.emailId}
                      </div>
                      <div className="text-[11px] text-slate-400">{rec.reason}</div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {rec.action === 'delete' && target && (
                        <button
                          onClick={() => onDeleteEmail(target.id)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-red-600/20 hover:bg-red-600/35 border border-red-500/40 text-red-200 text-[11px]"
                        >
                          <Trash2 className="w-3 h-3" />
                          <span>Delete</span>
                        </button>
                      )}
                      {rec.action === 'archive' && target && onArchiveEmail && (
                        <button
                          onClick={() => onArchiveEmail(target.id)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-sky-600/20 hover:bg-sky-600/35 border border-sky-500/40 text-sky-200 text-[11px]"
                        >
                          <Archive className="w-3 h-3" />
                          <span>Archive</span>
                        </button>
                      )}
                      {rec.action === 'keep' && (
                        <span className="px-2 py-0.5 rounded bg-emerald-950 text-emerald-300 border border-emerald-700/50 text-[10px] font-mono uppercase">
                          Keep
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Global Storage Meter */}
        <div className="p-5 rounded-xl bg-slate-900/60 border border-slate-800 space-y-3">
          <div className="flex justify-between items-center text-xs">
            <span className="font-semibold text-slate-200">Total Mailbox Footprint</span>
            <span className="font-mono text-slate-400">
              {(totalUsedMb / 1024).toFixed(1)} GB used of {(totalLimitMb / 1024).toFixed(0)} GB total
            </span>
          </div>

          <div className="w-full bg-slate-800 rounded-full h-2 overflow-hidden">
            <div 
              className="bg-sky-500 h-full rounded-full transition-all"
              style={{ width: `${(totalUsedMb / totalLimitMb) * 100}%` }}
            />
          </div>

          {/* Account Breakdown Bar */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2">
            {accounts.map((acc) => (
              <div key={acc.id} className="p-2.5 rounded bg-slate-950 border border-slate-800/80 text-xs">
                <div className="flex items-center gap-1.5 mb-1 truncate">
                  <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: acc.color }} />
                  <span className="font-medium text-slate-200 truncate">{acc.name}</span>
                </div>
                <div className="font-mono text-[11px] text-slate-400">
                  {(acc.quotaUsedMb / 1024).toFixed(1)} GB
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Section 1: 1-Click Mass Newsletter & List Cleaner */}
        <div className="p-5 rounded-xl bg-slate-900/60 border border-slate-800 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-slate-100">
                Active Newsletters & Mass Mailings ({newsletters.length})
              </h3>
              <p className="text-xs text-slate-400">
                Senders with detected RFC 8058 `List-Unsubscribe` headers.
              </p>
            </div>

            <button
              onClick={onBatchCleanNewsletters}
              className="px-3 py-1.5 rounded-lg bg-red-950/80 hover:bg-red-900 border border-red-700/60 text-red-200 font-medium text-xs transition-colors"
            >
              Batch Clean ({newsletterSavings.mbSaved} MB · {newsletterSavings.pctOfActive}%)
            </button>
          </div>

          <div className="divide-y divide-slate-800/60">
            {newsletters.map((nl) => {
              const isUnsubbed = unsubscribedList.includes(nl.id);
              return (
                <div key={nl.id} className="py-3 flex items-center justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-200 truncate">{nl.from.name}</div>
                    <div className="text-slate-400 text-[11px] truncate">{nl.subject}</div>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    <span className="text-[11px] font-mono text-slate-500">
                      {(nl.sizeBytes / 1024 / 1024).toFixed(1)} MB
                    </span>

                    {isUnsubbed ? (
                      <span className="flex items-center gap-1 text-[11px] text-emerald-400 font-medium">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Unsubscribed</span>
                      </span>
                    ) : (
                      <button
                        onClick={() => handleUnsubscribe(nl.id)}
                        className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 font-medium text-xs transition-colors"
                      >
                        1-Click Unsub
                      </button>
                    )}

                    <button
                      onClick={() => onDeleteEmail(nl.id)}
                      className="p-1 text-slate-500 hover:text-red-400 transition-colors"
                      title="Delete email"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Section 2: Heaviest Emails & Attachments Ranking */}
        <div className="p-5 rounded-xl bg-slate-900/60 border border-slate-800 space-y-3">
          <h3 className="text-sm font-bold text-slate-100">
            Top Heavy Emails by Disk Footprint
          </h3>
          <p className="text-xs text-slate-400">
            Ranking of emails consuming the largest amount of storage in your encrypted database.
          </p>

          <div className="divide-y divide-slate-800/60">
            {heavyEmails.slice(0, 5).map((msg) => (
              <div key={msg.id} className="py-3 flex items-center justify-between gap-4 text-xs">
                <div className="min-w-0">
                  <div className="font-medium text-slate-200 truncate">{msg.subject}</div>
                  <div className="text-[11px] text-slate-400 font-mono flex items-center gap-2">
                    <span>From: {msg.from.name}</span>
                    <span>·</span>
                    <span>{msg.attachments.length} attachment{msg.attachments.length === 1 ? '' : 's'}</span>
                  </div>
                </div>

                <div className="flex items-center gap-3 shrink-0">
                  <span className="text-xs font-mono font-bold text-sky-400">
                    {(msg.sizeBytes / 1024 / 1024).toFixed(2)} MB
                  </span>

                  <button
                    onClick={() => onDeleteEmail(msg.id)}
                    className="p-1 rounded text-slate-400 hover:text-red-400 hover:bg-slate-800 transition-colors"
                    title="Delete message from disk"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
