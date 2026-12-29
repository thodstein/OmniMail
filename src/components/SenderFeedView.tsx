import React, { useMemo, useState } from 'react';
import { Newspaper, Trash2, CheckCircle2, ArrowRight, Ban, Sparkles, Loader2, AlertTriangle, ShieldOff, Copy, Check, Mail } from 'lucide-react';
import { EmailMessage } from '../types/mail';
import { analyzeNewsletterCadence } from '../logic/headerForensics';
import { buildGdprUnsubscribeMailto } from '../logic/scheduleAndDigest';
import { PrivacyGateMode, runAiTask } from '../services/aiClient';

interface NewsletterDigestResult {
  headline: string;
  topTakeaways: string[];
  worthReadingScore: number;
  verdict: 'must_read' | 'skim' | 'skip_and_archive';
}

interface SenderFeedViewProps {
  emails: EmailMessage[];
  privacyMode?: PrivacyGateMode;
  onOpenEmail: (email: EmailMessage) => void;
  onUnsubscribeAndArchive: (senderEmail: string) => void;
  onDeleteFromSender: (senderEmail: string) => void;
}

export const SenderFeedView: React.FC<SenderFeedViewProps> = ({
  emails,
  privacyMode = 'PiiRedactedCloud',
  onOpenEmail,
  onUnsubscribeAndArchive,
  onDeleteFromSender,
}) => {
  const [digests, setDigests] = useState<Record<string, NewsletterDigestResult>>({});
  const [digestLoadingId, setDigestLoadingId] = useState<string | null>(null);
  const [digestError, setDigestError] = useState<string | null>(null);
  const [unsubbed, setUnsubbed] = useState<Record<string, boolean>>({});
  const [selectedSender, setSelectedSender] = useState<string | null>(null);
  const [gdprDrafts, setGdprDrafts] = useState<Record<string, string>>({});
  const [gdprLoading, setGdprLoading] = useState<string | null>(null);
  const [copiedSender, setCopiedSender] = useState<string | null>(null);

  const feedMessages = useMemo(
    () =>
      emails.filter(
        (e) =>
          e.folder !== 'trash' &&
          (e.category === 'newsletters' || e.category === 'social' || Boolean(e.unsubscribeHeader))
      ),
    [emails]
  );

  const senderGroups = useMemo(() => {
    const map = new Map<
      string,
      { email: string; name: string; messages: EmailMessage[]; totalBytes: number; hasOneClick: boolean }
    >();
    for (const msg of feedMessages) {
      const key = msg.from.email.toLowerCase();
      const existing = map.get(key) || {
        email: msg.from.email,
        name: msg.from.name,
        messages: [],
        totalBytes: 0,
        hasOneClick: false,
      };
      existing.messages.push(msg);
      existing.totalBytes += msg.sizeBytes;
      if (msg.unsubscribeHeader) existing.hasOneClick = true;
      map.set(key, existing);
    }
    return Array.from(map.values()).sort((a, b) => b.totalBytes - a.totalBytes);
  }, [feedMessages]);

  const cadence = useMemo(() => analyzeNewsletterCadence(feedMessages), [feedMessages]);

  const handleDigestIssue = async (msg: EmailMessage) => {
    setDigestLoadingId(msg.id);
    setDigestError(null);
    try {
      const res = await runAiTask<NewsletterDigestResult>(
        'digest_newsletter',
        { subject: msg.subject, sender: `${msg.from.name} <${msg.from.email}>`, text: msg.bodyPlain },
        privacyMode
      );
      if (res.data) {
        setDigests((prev) => ({ ...prev, [msg.id]: res.data! }));
      }
    } catch (err: unknown) {
      setDigestError(err instanceof Error ? err.message : 'Failed to summarize newsletter.');
    } finally {
      setDigestLoadingId(null);
    }
  };

  const handleDraftGdpr = async (group: { email: string; name: string; messages: EmailMessage[] }) => {
    setGdprLoading(group.email);
    setDigestError(null);
    try {
      const latest = group.messages[0];
      const res = await runAiTask<string>(
        'draft_unsubscribe_request',
        {
          sender: `${group.name} <${group.email}>`,
          subject: latest?.subject || 'Subscription removal',
          instruction: 'Unsubscribe permanently and delete my email address from marketing lists under GDPR Article 17.',
        },
        privacyMode
      );
      if (typeof res.data === 'string' && res.data.trim()) {
        setGdprDrafts((prev) => ({ ...prev, [group.email]: res.data!.trim() }));
      }
    } catch (err: unknown) {
      setDigestError(err instanceof Error ? err.message : 'Failed to draft GDPR unsubscribe request.');
    } finally {
      setGdprLoading(null);
    }
  };

  const visibleMessages = selectedSender
    ? feedMessages.filter((m) => m.from.email.toLowerCase() === selectedSender.toLowerCase())
    : feedMessages;

  return (
    <div className="flex-1 overflow-y-auto bg-slate-950 p-6 space-y-6 select-none">
      <div className="max-w-5xl mx-auto space-y-6">
        <div className="flex items-center justify-between gap-4 flex-wrap">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-sky-500/15 border border-sky-500/30 flex items-center justify-center text-sky-400">
              <Newspaper className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-xl font-bold text-slate-100 tracking-tight">The Feed &amp; Subscriptions</h2>
              <p className="text-xs text-slate-400">
                HEY-style magazine reader for newsletters, digests, and bulk one-click unsubscription.
              </p>
            </div>
          </div>
          {selectedSender && (
            <button
              onClick={() => setSelectedSender(null)}
              className="text-xs text-indigo-400 hover:text-indigo-300 font-medium"
            >
              Show All Subscriptions ({feedMessages.length})
            </button>
          )}
        </div>

        {/* Newsletter Cadence Stats Strip */}
        {feedMessages.length > 0 && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div className="p-3 rounded-xl bg-slate-900 border border-slate-800">
              <div className="text-slate-400 text-[10px] uppercase tracking-wider">Issues</div>
              <div className="text-lg font-mono font-bold text-slate-100">{cadence.totalIssues}</div>
            </div>
            <div className="p-3 rounded-xl bg-slate-900 border border-slate-800">
              <div className="text-slate-400 text-[10px] uppercase tracking-wider">Footprint</div>
              <div className="text-lg font-mono font-bold text-sky-300">{cadence.totalMb} MB</div>
            </div>
            <div className="p-3 rounded-xl bg-slate-900 border border-slate-800">
              <div className="text-slate-400 text-[10px] uppercase tracking-wider">Trackers Blocked</div>
              <div className="text-lg font-mono font-bold text-emerald-300">{cadence.totalTrackersBlocked}</div>
            </div>
            <div className="p-3 rounded-xl bg-slate-900 border border-slate-800">
              <div className="text-slate-400 text-[10px] uppercase tracking-wider">RFC 8058 Safe</div>
              <div className="text-lg font-mono font-bold text-indigo-300">{cadence.withOneClickUnsub}</div>
            </div>
          </div>
        )}

        {digestError && (
          <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-red-200 text-xs flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
            <span>{digestError}</span>
          </div>
        )}

        {/* Sender subscription cards */}
        {senderGroups.length === 0 ? (
          <div className="p-10 text-center rounded-xl border border-dashed border-slate-800 text-xs text-slate-500">
            <CheckCircle2 className="w-8 h-8 text-emerald-400 mx-auto mb-2" />
            Your Feed is completely clean! No active newsletters or bulk senders found.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {senderGroups.map((group) => (
              <div
                key={group.email}
                className={`p-4 rounded-xl bg-slate-900 border transition-colors space-y-3 ${
                  selectedSender === group.email ? 'border-indigo-500' : 'border-slate-800'
                }`}
              >
                <div className="space-y-0.5">
                  <button
                    onClick={() => setSelectedSender(selectedSender === group.email ? null : group.email)}
                    className="text-sm font-bold text-slate-100 hover:text-indigo-300 text-left block truncate w-full"
                  >
                    {group.name}
                  </button>
                  <div className="text-[11px] font-mono text-slate-500 truncate">{group.email}</div>
                  <div className="text-[10px] font-mono text-slate-400 pt-1">
                    {group.messages.length} edition{group.messages.length > 1 ? 's' : ''} ·{' '}
                    {(group.totalBytes / 1024 / 1024).toFixed(2)} MB
                    {group.hasOneClick ? ' · RFC 8058' : ''}
                  </div>
                </div>

                <div className="flex items-center gap-1.5 flex-wrap">
                  <button
                    disabled={unsubbed[group.email]}
                    onClick={() => {
                      setUnsubbed((prev) => ({ ...prev, [group.email]: true }));
                      onUnsubscribeAndArchive(group.email);
                    }}
                    className="flex-1 flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-600/20 hover:bg-indigo-600/35 border border-indigo-500/30 text-indigo-200 text-[11px] font-medium disabled:opacity-50"
                  >
                    {unsubbed[group.email] ? <CheckCircle2 className="w-3 h-3 text-emerald-400" /> : <Ban className="w-3 h-3" />}
                    <span>{unsubbed[group.email] ? 'Unsubscribed' : 'Unsub & Archive'}</span>
                  </button>
                  <button
                    onClick={() => handleDraftGdpr(group)}
                    disabled={gdprLoading === group.email}
                    className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg bg-emerald-950/60 hover:bg-emerald-900/70 border border-emerald-700/50 text-emerald-200 text-[10px] font-medium disabled:opacity-50"
                    title="Generate a formal GDPR unsubscribe & data-deletion email draft with AI"
                  >
                    {gdprLoading === group.email ? <Loader2 className="w-3 h-3 animate-spin" /> : <ShieldOff className="w-3 h-3" />}
                    <span>AI GDPR</span>
                  </button>
                  <button
                    onClick={() => onDeleteFromSender(group.email)}
                    className="p-1.5 rounded-lg bg-slate-800 hover:bg-red-500/20 text-slate-400 hover:text-red-300"
                    title="Trash all editions from this sender"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>

                {gdprDrafts[group.email] && (() => {
                  const mailtoHref = buildGdprUnsubscribeMailto(
                    group.email,
                    'Unsubscribe and Data Deletion Request (GDPR Art. 17)',
                    gdprDrafts[group.email]
                  );
                  return (
                    <div className="p-2.5 rounded-lg bg-slate-950 border border-emerald-700/40 space-y-2 text-[10px] select-text">
                      <p className="text-slate-300 leading-relaxed whitespace-pre-wrap">{gdprDrafts[group.email]}</p>
                      <div className="flex items-center gap-2 flex-wrap">
                        <button
                          onClick={() => {
                            navigator.clipboard?.writeText(gdprDrafts[group.email]);
                            setCopiedSender(group.email);
                            setTimeout(() => setCopiedSender(null), 1600);
                          }}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200"
                        >
                          {copiedSender === group.email ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                          <span>{copiedSender === group.email ? 'Copied' : 'Copy'}</span>
                        </button>
                        {mailtoHref && (
                          <a
                            href={mailtoHref}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded bg-emerald-600/25 hover:bg-emerald-600/40 border border-emerald-600/40 text-emerald-200"
                          >
                            <Mail className="w-3 h-3" />
                            <span>Open Mailto</span>
                          </a>
                        )}
                      </div>
                    </div>
                  );
                })()}
              </div>
            ))}
          </div>
        )}

        {/* Reading Stream */}
        {visibleMessages.length > 0 && (
          <div className="space-y-3 select-text">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
              Latest Issues ({visibleMessages.length})
            </h3>
            {visibleMessages.map((msg) => (
              <article
                key={msg.id}
                className="p-5 rounded-xl bg-slate-900/70 border border-slate-800 hover:border-slate-700 transition-colors space-y-2.5"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="text-xs text-sky-400 font-semibold">{msg.from.name}</div>
                    <h4 className="text-base font-bold text-slate-100">{msg.subject}</h4>
                  </div>
                  <span className="text-[11px] font-mono text-slate-500 shrink-0">
                    {new Date(msg.date).toLocaleDateString()}
                  </span>
                </div>
                <p className="text-xs text-slate-300 leading-relaxed line-clamp-3">{msg.bodyPlain}</p>
                {digests[msg.id] && (
                  <div className="p-3 rounded-lg bg-indigo-950/30 border border-indigo-500/30 space-y-2 text-xs">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="font-semibold text-indigo-200">{digests[msg.id].headline}</span>
                      <span className={`px-2 py-0.5 rounded font-mono text-[10px] border uppercase ${
                        digests[msg.id].verdict === 'must_read'
                          ? 'bg-emerald-950 text-emerald-300 border-emerald-700/50'
                          : digests[msg.id].verdict === 'skip_and_archive'
                          ? 'bg-amber-950 text-amber-300 border-amber-700/50'
                          : 'bg-sky-950 text-sky-300 border-sky-700/50'
                      }`}>
                        {digests[msg.id].verdict.replace(/_/g, ' ')} · {digests[msg.id].worthReadingScore}/100
                      </span>
                    </div>
                    <ul className="list-disc list-inside space-y-1 text-slate-300 text-[11px]">
                      {digests[msg.id].topTakeaways.map((pt, i) => <li key={i}>{pt}</li>)}
                    </ul>
                  </div>
                )}
                <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-800/80 flex-wrap">
                  <span className="text-[10px] font-mono text-slate-500">
                    {msg.securityRadar.trackingPixelsBlocked} trackers stripped · {(msg.sizeBytes / 1024).toFixed(0)} KB
                  </span>
                  <div className="flex items-center gap-3">
                    <button
                      onClick={() => handleDigestIssue(msg)}
                      disabled={digestLoadingId === msg.id}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded bg-indigo-600/20 hover:bg-indigo-600/35 border border-indigo-500/30 text-indigo-300 text-[11px] font-medium disabled:opacity-50"
                    >
                      {digestLoadingId === msg.id ? <Loader2 className="w-3 h-3 animate-spin" /> : <Sparkles className="w-3 h-3" />}
                      <span>AI Digest</span>
                    </button>
                    <button
                      onClick={() => onOpenEmail(msg)}
                      className="flex items-center gap-1 text-xs text-indigo-400 hover:text-indigo-300 font-medium"
                    >
                      <span>Read Full Issue</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
