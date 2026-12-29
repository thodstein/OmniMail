import React, { useMemo, useState } from 'react';
import { BarChart3, ShieldCheck, MailWarning, Lock, EyeOff, Users, Gauge, Sparkles, Loader2, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { Account, EmailMessage } from '../types/mail';
import { PrivacyGateMode, runAiTask } from '../services/aiClient';

interface WeeklyInsightsResult {
  healthScore: number;
  headline: string;
  focusStrategy: string;
  muteCandidates: Array<{ senderEmail: string; reason: string }>;
  weeklyGoals: string[];
}

interface InboxAnalyticsViewProps {
  emails: EmailMessage[];
  accounts: Account[];
  privacyMode?: PrivacyGateMode;
  onFilterBySender: (senderEmail: string) => void;
}

export const InboxAnalyticsView: React.FC<InboxAnalyticsViewProps> = ({
  emails,
  accounts,
  privacyMode = 'PiiRedactedCloud',
  onFilterBySender,
}) => {
  const [coachLoading, setCoachLoading] = useState(false);
  const [coachError, setCoachError] = useState<string | null>(null);
  const [insights, setInsights] = useState<WeeklyInsightsResult | null>(null);
  const stats = useMemo(() => {
    const active = emails.filter((e) => e.folder !== 'trash');
    const unread = active.filter((e) => !e.isRead).length;
    const pixelsBlocked = active.reduce((acc, e) => acc + e.securityRadar.trackingPixelsBlocked, 0);
    const encryptedCount = active.filter((e) => e.securityRadar.isEncrypted).length;
    const spoofCount = active.filter(
      (e) => e.securityRadar.hasHomoglyphSpoof || e.securityRadar.fromReplyToMismatch
    ).length;

    const categoryCounts: Record<string, number> = {};
    const senderCounts: Record<string, { name: string; email: string; count: number; unread: number; size: number }> = {};

    for (const m of active) {
      categoryCounts[m.category] = (categoryCounts[m.category] || 0) + 1;
      const key = m.from.email.toLowerCase();
      if (!senderCounts[key]) {
        senderCounts[key] = { name: m.from.name, email: m.from.email, count: 0, unread: 0, size: 0 };
      }
      senderCounts[key].count += 1;
      if (!m.isRead) senderCounts[key].unread += 1;
      senderCounts[key].size += m.sizeBytes;
    }

    const topSenders = Object.values(senderCounts)
      .sort((a, b) => b.count - a.count || b.size - a.size)
      .slice(0, 8);

    const maxCat = Math.max(1, ...Object.values(categoryCounts));

    return {
      total: active.length,
      unread,
      pixelsBlocked,
      encryptedPct: active.length ? Math.round((encryptedCount / active.length) * 100) : 0,
      spoofCount,
      categoryCounts,
      topSenders,
      maxCat,
    };
  }, [emails]);

  const handleRunAiCoach = async () => {
    setCoachLoading(true);
    setCoachError(null);
    try {
      const summaryText = [
        `Active emails: ${stats.total}`,
        `Unread: ${stats.unread}`,
        `Trackers blocked: ${stats.pixelsBlocked}`,
        `E2EE coverage: ${stats.encryptedPct}%`,
        `Spoof warnings: ${stats.spoofCount}`,
        `Categories: ${Object.entries(stats.categoryCounts).map(([k, v]) => `${k}=${v}`).join(', ')}`,
        `Top senders:\n${stats.topSenders.map((s) => `- ${s.name} <${s.email}>: ${s.count} msgs (${s.unread} unread, ${Math.round(s.size / 1024)} KB)`).join('\n')}`,
      ].join('\n');

      const res = await runAiTask<WeeklyInsightsResult>(
        'weekly_insights',
        { text: summaryText },
        privacyMode
      );
      if (res.data) {
        setInsights(res.data);
      } else {
        setCoachError('Model did not return structured coaching insights.');
      }
    } catch (err: unknown) {
      setCoachError(err instanceof Error ? err.message : 'AI Coach failed.');
    } finally {
      setCoachLoading(false);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto bg-slate-950 p-6 space-y-6 select-none">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-indigo-600/20 border border-indigo-500/30 flex items-center justify-center text-indigo-400">
            <BarChart3 className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-100">Inbox Health & Analytics</h2>
            <p className="text-xs text-slate-400">
              Volume breakdown, sender leaderboard, privacy shield metrics, and IMAP/OAuth operational guards.
            </p>
          </div>
        </div>
        <button
          onClick={handleRunAiCoach}
          disabled={coachLoading}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-semibold shadow transition-colors"
        >
          {coachLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
          <span>{coachLoading ? 'Analyzing...' : 'Run AI Inbox Coach'}</span>
        </button>
      </div>

      {coachError && (
        <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-red-200 text-xs flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
          <span>{coachError}</span>
        </div>
      )}

      {insights && (
        <div className="p-4 rounded-xl bg-indigo-950/25 border border-indigo-500/35 space-y-3 text-xs select-text">
          <div className="flex items-start justify-between gap-3 flex-wrap">
            <div className="space-y-0.5">
              <div className="flex items-center gap-1.5 text-indigo-300 font-semibold uppercase tracking-wider text-[10px]">
                <Sparkles className="w-3.5 h-3.5" />
                <span>AI Inbox Productivity Coach</span>
              </div>
              <div className="text-sm font-bold text-slate-100">{insights.headline}</div>
            </div>
            <div className="px-3 py-1.5 rounded-lg bg-slate-950 border border-indigo-500/40 text-center shrink-0">
              <span className="text-[10px] text-slate-400 block">Health Score</span>
              <span className={`text-lg font-mono font-bold ${
                insights.healthScore >= 75 ? 'text-emerald-400' : insights.healthScore >= 45 ? 'text-amber-400' : 'text-red-400'
              }`}>{insights.healthScore}/100</span>
            </div>
          </div>

          <p className="text-slate-300 leading-relaxed">{insights.focusStrategy}</p>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
            {insights.muteCandidates.length > 0 && (
              <div className="p-3 rounded-lg bg-slate-950 border border-slate-800 space-y-2">
                <div className="text-[10px] uppercase tracking-wider font-semibold text-amber-300">Mute / Unsubscribe Candidates</div>
                <div className="space-y-1.5">
                  {insights.muteCandidates.map((c, idx) => (
                    <button
                      key={idx}
                      onClick={() => onFilterBySender(c.senderEmail)}
                      className="w-full text-left p-2 rounded bg-slate-900 hover:bg-slate-800 border border-slate-800 transition-colors"
                    >
                      <div className="font-mono text-[11px] text-amber-200">{c.senderEmail}</div>
                      <div className="text-[11px] text-slate-400">{c.reason}</div>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {insights.weeklyGoals.length > 0 && (
              <div className="p-3 rounded-lg bg-slate-950 border border-slate-800 space-y-2">
                <div className="text-[10px] uppercase tracking-wider font-semibold text-emerald-300">Weekly Focus Goals</div>
                <ul className="space-y-1.5">
                  {insights.weeklyGoals.map((goal, idx) => (
                    <li key={idx} className="flex items-start gap-2 text-slate-200">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                      <span>{goal}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </div>
      )}

      {/* KPI cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="p-4 rounded-xl bg-slate-900 border border-slate-800 space-y-1">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Unread Debt</span>
            <MailWarning className="w-4 h-4 text-amber-400" />
          </div>
          <div className="text-2xl font-bold font-mono text-slate-100">{stats.unread}</div>
          <div className="text-[11px] text-slate-500">of {stats.total} active emails</div>
        </div>

        <div className="p-4 rounded-xl bg-slate-900 border border-slate-800 space-y-1">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Trackers Blocked</span>
            <EyeOff className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="text-2xl font-bold font-mono text-emerald-300">{stats.pixelsBlocked}</div>
          <div className="text-[11px] text-slate-500">1×1 spy pixels neutralized</div>
        </div>

        <div className="p-4 rounded-xl bg-slate-900 border border-slate-800 space-y-1">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>E2EE Coverage</span>
            <Lock className="w-4 h-4 text-indigo-400" />
          </div>
          <div className="text-2xl font-bold font-mono text-indigo-300">{stats.encryptedPct}%</div>
          <div className="text-[11px] text-slate-500">OpenPGP / S/MIME verified</div>
        </div>

        <div className="p-4 rounded-xl bg-slate-900 border border-slate-800 space-y-1">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Spoof Warnings</span>
            <ShieldCheck className="w-4 h-4 text-red-400" />
          </div>
          <div className="text-2xl font-bold font-mono text-red-300">{stats.spoofCount}</div>
          <div className="text-[11px] text-slate-500">Homoglyph / Reply-To mismatches</div>
        </div>
      </div>

      {/* Category breakdown + Sender leaderboard */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="p-4 rounded-xl bg-slate-900 border border-slate-800 space-y-3">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300">Volume by Category</h3>
          <div className="space-y-2.5">
            {Object.entries(stats.categoryCounts).map(([cat, count]) => (
              <div key={cat} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="capitalize text-slate-200">{cat}</span>
                  <span className="font-mono text-slate-400">{count}</span>
                </div>
                <div className="h-2 rounded-full bg-slate-800 overflow-hidden">
                  <div
                    className="h-full bg-indigo-500 rounded-full"
                    style={{ width: `${Math.round((count / stats.maxCat) * 100)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="p-4 rounded-xl bg-slate-900 border border-slate-800 space-y-3">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-indigo-400" />
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300">Sender Leaderboard</h3>
          </div>
          <div className="space-y-1.5">
            {stats.topSenders.map((s) => (
              <button
                key={s.email}
                onClick={() => onFilterBySender(s.email)}
                className="w-full p-2 rounded-lg bg-slate-950 hover:bg-slate-800/80 border border-slate-800 flex items-center justify-between gap-2 text-left transition-colors"
              >
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-slate-200 truncate">{s.name}</div>
                  <div className="text-[10px] font-mono text-slate-500 truncate">{s.email}</div>
                </div>
                <div className="flex items-center gap-2 shrink-0 text-[11px] font-mono">
                  <span className="text-indigo-300">{s.count} msg</span>
                  <span className="text-slate-500">{Math.round(s.size / 1024)} KB</span>
                </div>
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Audit Compliance Guards (from 02_OmniMail Audit Traps) */}
      <div className="p-4 rounded-xl bg-slate-900 border border-slate-800 space-y-3">
        <div className="flex items-center gap-2">
          <Gauge className="w-4 h-4 text-emerald-400" />
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300">
            Account Connection Pool & OAuth Guardrails
          </h3>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
          {accounts.map((acc) => (
            <div key={acc.id} className="p-3 rounded-lg bg-slate-950 border border-slate-800 space-y-1.5">
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: acc.color }} />
                <span className="font-semibold text-slate-100 truncate">{acc.name}</span>
              </div>
              <div className="text-[11px] text-slate-400 font-mono truncate">{acc.provider.toUpperCase()} · {acc.proxyType}</div>
              <div className="text-[10px] text-slate-500 flex items-center justify-between">
                <span>Max IMAP Pool: 4 conns</span>
                <span className="text-emerald-400">Healthy</span>
              </div>
              <div className="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden">
                <div
                  className="h-full bg-indigo-500"
                  style={{ width: `${Math.min(100, Math.round((acc.quotaUsedMb / acc.quotaTotalMb) * 100))}%` }}
                />
              </div>
              <div className="text-[10px] font-mono text-slate-500">
                {acc.quotaUsedMb} / {acc.quotaTotalMb} MB
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
