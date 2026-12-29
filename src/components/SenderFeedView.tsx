import React, { useMemo, useState } from 'react';
import { Newspaper, Archive, Trash2, CheckCircle2, ArrowRight, Ban } from 'lucide-react';
import { EmailMessage } from '../types/mail';

interface SenderFeedViewProps {
  emails: EmailMessage[];
  onOpenEmail: (email: EmailMessage) => void;
  onUnsubscribeAndArchive: (senderEmail: string) => void;
  onDeleteFromSender: (senderEmail: string) => void;
}

export const SenderFeedView: React.FC<SenderFeedViewProps> = ({
  emails,
  onOpenEmail,
  onUnsubscribeAndArchive,
  onDeleteFromSender,
}) => {
  const [unsubbed, setUnsubbed] = useState<Record<string, boolean>>({});
  const [selectedSender, setSelectedSender] = useState<string | null>(null);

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

                <div className="flex items-center gap-1.5">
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
                    onClick={() => onDeleteFromSender(group.email)}
                    className="p-1.5 rounded-lg bg-slate-800 hover:bg-red-500/20 text-slate-400 hover:text-red-300"
                    title="Trash all editions from this sender"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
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
                <div className="flex items-center justify-between pt-2 border-t border-slate-800/80">
                  <span className="text-[10px] font-mono text-slate-500">
                    {msg.securityRadar.trackingPixelsBlocked} trackers stripped · {(msg.sizeBytes / 1024).toFixed(0)} KB
                  </span>
                  <button
                    onClick={() => onOpenEmail(msg)}
                    className="flex items-center gap-1 text-xs text-indigo-400 hover:text-indigo-300 font-medium"
                  >
                    <span>Read Full Issue</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
