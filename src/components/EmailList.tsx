import React from 'react';
import {
  Star,
  Paperclip,
  ShieldCheck,
  ShieldAlert,
  KeyRound,
  Eye,
  EyeOff,
  CheckSquare,
  Square,
  Archive,
  Trash2,
  MailOpen,
  Mail,
  Download,
  AlignJustify,
  Plus,
  X,
  Sparkles,
  Loader2,
  AlertTriangle,
} from 'lucide-react';
import { EmailMessage, EmailCategory, Account, CustomLabel, SmartSplit } from '../types/mail';
import { PrivacyGateMode, runAiTask } from '../services/aiClient';
import { summarizeFilteredMailboxStats } from '../logic/scheduleAndDigest';

interface FilteredDigestResult {
  headline: string;
  keyFindings: string[];
  urgentItems: string[];
  citedEmailIds: string[];
}

interface EmailListProps {
  emails: EmailMessage[];
  selectedEmailId: string | null;
  onSelectEmail: (email: EmailMessage) => void;
  selectedCategory: EmailCategory;
  onSelectCategory: (cat: EmailCategory) => void;
  onToggleStar: (e: React.MouseEvent, emailId: string) => void;
  onToggleRead: (e: React.MouseEvent, emailId: string) => void;
  accounts: Account[];
  labels: CustomLabel[];
  emailLabels: Record<string, string[]>;
  aiPriorityScores: Record<string, number>;
  filterOnlyUnread: boolean;
  onToggleOnlyUnread: () => void;
  filterOnlyStarred: boolean;
  onToggleOnlyStarred: () => void;
  // Bulk Sweep Props
  selectedIds: string[];
  onToggleSelectId: (id: string) => void;
  onToggleSelectAll: () => void;
  onBulkAction: (action: 'read' | 'unread' | 'star' | 'archive' | 'delete' | 'export_mbox') => void;
  sortBy: 'newest' | 'oldest' | 'largest' | 'priority';
  onChangeSortBy: (s: 'newest' | 'oldest' | 'largest' | 'priority') => void;
  density: 'compact' | 'comfortable';
  onToggleDensity: () => void;
  smartSplits: SmartSplit[];
  activeSearchQuery: string;
  onApplySplitQuery: (q: string) => void;
  onAddSmartSplit: (split: Omit<SmartSplit, 'id'>) => void;
  onDeleteSmartSplit: (id: string) => void;
  onQuickArchive?: (emailId: string) => void;
  onQuickDelete?: (emailId: string) => void;
  onClearFilters?: () => void;
  privacyMode?: PrivacyGateMode;
  onSelectEmailById?: (emailId: string) => void;
}

export const EmailList: React.FC<EmailListProps> = ({
  emails,
  selectedEmailId,
  onSelectEmail,
  selectedCategory,
  onSelectCategory,
  onToggleStar,
  onToggleRead,
  accounts,
  labels,
  emailLabels,
  aiPriorityScores,
  filterOnlyUnread,
  onToggleOnlyUnread,
  filterOnlyStarred,
  onToggleOnlyStarred,
  selectedIds,
  onToggleSelectId,
  onToggleSelectAll,
  onBulkAction,
  sortBy,
  onChangeSortBy,
  density,
  onToggleDensity,
  smartSplits,
  activeSearchQuery,
  onApplySplitQuery,
  onAddSmartSplit,
  onDeleteSmartSplit,
  onQuickArchive,
  onQuickDelete,
  onClearFilters,
  privacyMode = 'PiiRedactedCloud',
  onSelectEmailById,
}) => {
  const [showNewSplit, setShowNewSplit] = React.useState(false);
  const [splitName, setSplitName] = React.useState('');
  const [splitQuery, setSplitQuery] = React.useState('');
  const [digestLoading, setDigestLoading] = React.useState(false);
  const [digestError, setDigestError] = React.useState<string | null>(null);
  const [filteredDigest, setFilteredDigest] = React.useState<FilteredDigestResult | null>(null);

  const handleSummarizeVisible = async () => {
    if (emails.length === 0) return;
    setDigestLoading(true);
    setDigestError(null);
    try {
      const payloadText = emails
        .slice(0, 12)
        .map(
          (m) =>
            `[ID: ${m.id}] From: ${m.from.name} <${m.from.email}> | Subject: ${m.subject} | Unread: ${!m.isRead}\nSnippet: ${m.previewSnippet}`
        )
        .join('\n\n');
      const res = await runAiTask<FilteredDigestResult>(
        'summarize_search_results',
        {
          instruction: activeSearchQuery.trim() || `Category: ${selectedCategory}${filterOnlyUnread ? ' (unread)' : ''}`,
          text: payloadText,
        },
        privacyMode
      );
      if (res.data) setFilteredDigest(res.data);
    } catch (err: unknown) {
      setDigestError(err instanceof Error ? err.message : 'Digest failed.');
    } finally {
      setDigestLoading(false);
    }
  };

  const visibleStats = React.useMemo(() => summarizeFilteredMailboxStats(emails), [emails]);
  const categories: Array<{ id: EmailCategory; label: string }> = [
    { id: 'all', label: 'All' },
    { id: 'primary', label: 'Primary' },
    { id: 'transactions', label: 'Finance' },
    { id: 'alerts', label: 'Security' },
    { id: 'newsletters', label: 'News' },
    { id: 'personal', label: 'Personal' },
  ];

  const getAccountColor = (accountId: string) => {
    const acc = accounts.find((a) => a.id === accountId);
    return acc ? acc.color : '#6366F1';
  };

  const formatDate = (dateStr: string) => {
    try {
      const d = new Date(dateStr);
      const now = new Date();
      if (d.toDateString() === now.toDateString()) {
        return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      }
      return d.toLocaleDateString([], { day: 'numeric', month: 'short' });
    } catch {
      return dateStr;
    }
  };

  const allChecked = emails.length > 0 && emails.every((m) => selectedIds.includes(m.id));

  return (
    <div className="w-full md:w-80 lg:w-96 border-r border-slate-800 bg-slate-950 flex flex-col shrink-0 select-none">
      {/* Category Tabs & Quick Filter */}
      <div className="border-b border-slate-800/80 bg-slate-900/40 p-2 space-y-2">
        <div className="flex items-center gap-1 overflow-x-auto pb-1 text-xs no-scrollbar">
          {categories.map((cat) => (
            <button
              key={cat.id}
              onClick={() => onSelectCategory(cat.id)}
              className={`px-2.5 py-1 rounded-md whitespace-nowrap text-xs font-medium transition-colors ${
                selectedCategory === cat.id
                  ? 'bg-indigo-600 text-white shadow-sm'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800'
              }`}
            >
              {cat.label}
            </button>
          ))}
        </div>

        <div className="flex items-center justify-between text-[11px] text-slate-400 px-1 pt-1 border-t border-slate-800/40">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onToggleSelectAll}
              aria-label={allChecked ? 'Clear selection' : 'Select all visible'}
              className="text-slate-400 hover:text-slate-100"
              title={allChecked ? 'Clear selection' : 'Select all visible'}
            >
              {allChecked ? (
                <CheckSquare className="w-3.5 h-3.5 text-indigo-400" />
              ) : (
                <Square className="w-3.5 h-3.5" />
              )}
            </button>

            <button
              type="button"
              onClick={onToggleOnlyUnread}
              className={`flex items-center gap-1 px-1.5 py-0.5 rounded transition-colors ${
                filterOnlyUnread ? 'bg-indigo-950 text-indigo-300 border border-indigo-700/50' : 'hover:text-slate-200'
              }`}
            >
              {filterOnlyUnread ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
              <span>Unread</span>
            </button>

            <button
              type="button"
              onClick={onToggleOnlyStarred}
              className={`flex items-center gap-1 px-1.5 py-0.5 rounded transition-colors ${
                filterOnlyStarred ? 'bg-amber-950 text-amber-300 border border-amber-700/50' : 'hover:text-slate-200'
              }`}
            >
              <Star className="w-3 h-3 text-amber-400 fill-amber-400" />
              <span>Starred</span>
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            <select
              value={sortBy}
              onChange={(e) => onChangeSortBy(e.target.value as 'newest' | 'oldest' | 'largest' | 'priority')}
              aria-label="Sort messages"
              className="bg-slate-950 border border-slate-800 rounded px-1.5 py-0.5 text-[10px] font-mono text-slate-300 outline-none"
              title="Sort order"
            >
              <option value="newest">Newest</option>
              <option value="oldest">Oldest</option>
              <option value="largest">Largest</option>
              <option value="priority">Priority</option>
            </select>
            <button
              type="button"
              onClick={onToggleDensity}
              aria-label={`Switch density (current: ${density})`}
              className="p-0.5 rounded hover:bg-slate-800 text-slate-400 hover:text-slate-100"
              title={`Density: ${density} (click to switch)`}
            >
              <AlignJustify className="w-3.5 h-3.5" />
            </button>
            <span className="font-mono text-[10px] text-slate-500 tabular-nums">
              {emails.length}
            </span>
          </div>
        </div>

        {/* Smart Splits Bar (single row with pinned AI Digest) */}
        <div className="flex items-center justify-between gap-1.5 pt-1.5 border-t border-slate-800/40 min-w-0">
          <div className="flex items-center gap-1 overflow-x-auto no-scrollbar min-w-0 flex-1">
            {smartSplits.map((sp) => {
              const isActive = activeSearchQuery.trim().toLowerCase() === sp.query.trim().toLowerCase();
              return (
                <span
                  key={sp.id}
                  className={`group inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] whitespace-nowrap shrink-0 border transition-colors ${
                    isActive
                      ? 'bg-indigo-600/30 border-indigo-400/60 text-indigo-100'
                      : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onApplySplitQuery(isActive ? '' : sp.query)}
                    className="flex items-center gap-1"
                    title={`Filter: ${sp.query}`}
                  >
                    <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: sp.color }} />
                    {sp.name}
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteSmartSplit(sp.id)}
                    aria-label={`Remove split ${sp.name}`}
                    className="hidden group-hover:inline-flex hover:text-red-300"
                    title="Remove split"
                  >
                    <X className="w-2.5 h-2.5" />
                  </button>
                </span>
              );
            })}
            <button
              type="button"
              onClick={() => {
                setSplitQuery(activeSearchQuery || 'has:attachment');
                setShowNewSplit(!showNewSplit);
              }}
              aria-label="Add Smart Split"
              className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[10px] text-indigo-400 hover:bg-indigo-950/60 whitespace-nowrap shrink-0"
              title="Save new Smart Split"
            >
              <Plus className="w-3 h-3" />
              <span>Split</span>
            </button>
          </div>
          {emails.length > 0 && (
            <button
              type="button"
              onClick={handleSummarizeVisible}
              disabled={digestLoading}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-indigo-600/20 hover:bg-indigo-600/35 border border-indigo-500/40 text-indigo-200 disabled:opacity-50 whitespace-nowrap shrink-0"
              title="Summarize currently filtered messages with AI"
            >
              {digestLoading ? <Loader2 className="w-2.5 h-2.5 animate-spin" /> : <Sparkles className="w-2.5 h-2.5" />}
              <span>AI Digest</span>
            </button>
          )}
        </div>

        {digestError && (
          <div className="p-2 rounded-lg bg-red-950/40 border border-red-700/40 text-[10px] text-red-200 flex items-center gap-1.5">
            <AlertTriangle className="w-3 h-3 text-red-400 shrink-0" />
            <span className="truncate">{digestError}</span>
          </div>
        )}

        {filteredDigest && (
          <div className="p-2.5 rounded-lg bg-indigo-950/35 border border-indigo-500/35 text-[11px] space-y-1.5 select-text">
            <div className="flex items-start justify-between gap-2">
              <div className="font-semibold text-indigo-200 leading-snug">{filteredDigest.headline}</div>
              <button
                onClick={() => setFilteredDigest(null)}
                className="text-slate-400 hover:text-slate-200 shrink-0"
                title="Dismiss digest"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
            <div className="text-[9px] font-mono text-slate-400">
              {visibleStats.totalCount} msgs · {visibleStats.unreadCount} unread · {visibleStats.uniqueSenders} senders
              {visibleStats.flaggedCount > 0 ? ` · ${visibleStats.flaggedCount} flagged` : ''}
            </div>
            {filteredDigest.keyFindings.length > 0 && (
              <ul className="list-disc list-inside text-[10px] text-slate-200 space-y-0.5">
                {filteredDigest.keyFindings.map((item, i) => (
                  <li key={i}>{item}</li>
                ))}
              </ul>
            )}
            {filteredDigest.urgentItems.length > 0 && (
              <div className="text-[10px] text-amber-200">
                <strong>Urgent:</strong> {filteredDigest.urgentItems.join(' · ')}
              </div>
            )}
            {filteredDigest.citedEmailIds.length > 0 && (
              <div className="flex items-center flex-wrap gap-1 pt-0.5">
                {filteredDigest.citedEmailIds.map((cid) => {
                  const found = emails.find((e) => e.id === cid);
                  if (!found) return null;
                  return (
                    <button
                      key={cid}
                      onClick={() => (onSelectEmailById ? onSelectEmailById(cid) : onSelectEmail(found))}
                      className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-slate-900 hover:bg-indigo-600/30 border border-slate-700 text-indigo-300 truncate max-w-[140px]"
                      title={found.subject}
                    >
                      {found.from.name}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {showNewSplit && (
          <div className="flex items-center gap-1.5 pt-1">
            <input
              type="text"
              placeholder="Name"
              value={splitName}
              onChange={(e) => setSplitName(e.target.value)}
              className="w-24 bg-slate-950 border border-slate-700 rounded px-2 py-1 text-[10px] text-slate-100 outline-none"
            />
            <input
              type="text"
              placeholder="is:unread"
              value={splitQuery}
              onChange={(e) => setSplitQuery(e.target.value)}
              className="flex-1 min-w-0 bg-slate-950 border border-slate-700 rounded px-2 py-1 text-[10px] font-mono text-indigo-300 outline-none"
            />
            <button
              onClick={() => {
                if (!splitName.trim() || !splitQuery.trim()) return;
                onAddSmartSplit({ name: splitName.trim(), query: splitQuery.trim(), color: '#818cf8' });
                setSplitName('');
                setSplitQuery('');
                setShowNewSplit(false);
              }}
              className="px-2 py-1 rounded bg-indigo-600 hover:bg-indigo-500 text-white text-[10px] font-semibold"
            >
              Save
            </button>
          </div>
        )}

        {/* Bulk Action Sweep Toolbar */}
        {selectedIds.length > 0 && (
          <div className="flex items-center justify-between gap-1 px-2 py-1.5 rounded-lg bg-indigo-950/70 border border-indigo-500/40 text-xs">
            <span className="font-mono text-[11px] text-indigo-200">{selectedIds.length} selected</span>
            <div className="flex items-center gap-1">
              <button
                onClick={() => onBulkAction('read')}
                className="p-1 rounded hover:bg-indigo-800/60 text-indigo-200"
                title="Mark Read"
              >
                <MailOpen className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => onBulkAction('unread')}
                className="p-1 rounded hover:bg-indigo-800/60 text-indigo-200"
                title="Mark Unread"
              >
                <Mail className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => onBulkAction('star')}
                className="p-1 rounded hover:bg-indigo-800/60 text-amber-300"
                title="Star Selected"
              >
                <Star className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => onBulkAction('archive')}
                className="p-1 rounded hover:bg-indigo-800/60 text-indigo-200"
                title="Archive Selected"
              >
                <Archive className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => onBulkAction('export_mbox')}
                className="p-1 rounded hover:bg-indigo-800/60 text-emerald-300"
                title="Export Selected as .mbox"
              >
                <Download className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => onBulkAction('delete')}
                className="p-1 rounded hover:bg-red-800/60 text-red-300"
                title="Delete Selected"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Message List */}
      <div className="flex-1 overflow-y-auto divide-y divide-slate-800/50">
        {emails.length === 0 ? (
          <div className="p-8 text-center text-slate-500 text-xs space-y-2.5">
            <p className="font-medium text-slate-300">No messages match this filter</p>
            <p>Try switching category, account mode, or clearing search operators.</p>
            {onClearFilters && (
              <button
                onClick={onClearFilters}
                className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-xs"
              >
                Clear All Filters
              </button>
            )}
          </div>
        ) : (
          emails.map((msg) => {
            const isSelected = msg.id === selectedEmailId;
            const isChecked = selectedIds.includes(msg.id);
            const accountColor = getAccountColor(msg.accountId);
            const msgLabelIds = emailLabels[msg.id] || [];
            const triageScore = aiPriorityScores[msg.id];

            return (
              <div
                key={msg.id}
                onClick={() => onSelectEmail(msg)}
                className={`${density === 'compact' ? 'px-3 py-2' : 'p-3'} cursor-pointer transition-colors relative group ${
                  isSelected
                    ? 'bg-indigo-950/45 ring-1 ring-inset ring-indigo-500/40'
                    : isChecked
                    ? 'bg-indigo-950/20'
                    : msg.isRead
                    ? 'hover:bg-slate-900/60 opacity-85'
                    : 'bg-slate-900/30 hover:bg-slate-900/80 font-medium'
                }`}
              >
                {/* Header row */}
                <div className="flex items-center justify-between gap-2 mb-1">
                  <div className="flex items-center gap-2 min-w-0">
                    <button
                      type="button"
                      aria-label={isChecked ? `Deselect ${msg.subject}` : `Select ${msg.subject}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleSelectId(msg.id);
                      }}
                      className="text-slate-500 hover:text-indigo-400 shrink-0"
                    >
                      {isChecked ? (
                        <CheckSquare className="w-3.5 h-3.5 text-indigo-400" />
                      ) : (
                        <Square className="w-3.5 h-3.5 opacity-60 group-hover:opacity-100" />
                      )}
                    </button>
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: accountColor }}
                    />
                    <span className={`text-xs truncate ${!msg.isRead ? 'font-semibold text-slate-100' : 'text-slate-300'}`}>
                      {msg.from.name}
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <div className="hidden group-hover:flex items-center gap-0.5 bg-slate-950/90 border border-slate-700/80 rounded px-1 py-0.5 shadow">
                      <button
                        onClick={(e) => onToggleRead(e, msg.id)}
                        className="p-0.5 rounded hover:bg-slate-800 text-slate-300 hover:text-indigo-300"
                        title={msg.isRead ? 'Mark Unread' : 'Mark Read'}
                      >
                        {msg.isRead ? <Mail className="w-3 h-3" /> : <MailOpen className="w-3 h-3" />}
                      </button>
                      {onQuickArchive && (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            onQuickArchive(msg.id);
                          }}
                          className="p-0.5 rounded hover:bg-slate-800 text-slate-300 hover:text-emerald-300"
                          title="Archive (E)"
                        >
                          <Archive className="w-3 h-3" />
                        </button>
                      )}
                      {onQuickDelete && (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            onQuickDelete(msg.id);
                          }}
                          className="p-0.5 rounded hover:bg-slate-800 text-slate-300 hover:text-red-400"
                          title="Move to Trash (#)"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                    <span className="text-[11px] font-mono text-slate-500 group-hover:hidden tabular-nums">
                      {formatDate(msg.date)}
                    </span>
                    <button
                      type="button"
                      aria-label={msg.isStarred ? `Remove star from ${msg.subject}` : `Star ${msg.subject}`}
                      onClick={(e) => onToggleStar(e, msg.id)}
                      className="text-slate-500 hover:text-amber-400 transition-colors p-0.5"
                    >
                      <Star className={`w-3.5 h-3.5 ${msg.isStarred ? 'text-amber-400 fill-amber-400' : ''}`} />
                    </button>
                  </div>
                </div>

                {/* Subject */}
                <div className={`text-xs truncate mb-1 pl-5 ${!msg.isRead ? 'text-slate-100 font-semibold' : 'text-slate-300'}`}>
                  {msg.subject}
                </div>

                {/* Preview (hidden in compact density) */}
                {density === 'comfortable' && (
                  <div className="text-[11px] text-slate-400 line-clamp-2 leading-relaxed pl-5">
                    {msg.previewSnippet}
                  </div>
                )}

                {/* Micro-badges & Custom Labels */}
                <div className="flex items-center flex-wrap gap-1.5 mt-2 pt-1 pl-5">
                  {triageScore !== undefined && (
                    <span
                      className={`text-[10px] font-mono px-1.5 py-0.5 rounded border ${
                        triageScore >= 75
                          ? 'bg-red-950/70 text-red-300 border-red-700/50'
                          : triageScore >= 40
                          ? 'bg-amber-950/70 text-amber-300 border-amber-700/50'
                          : 'bg-emerald-950/70 text-emerald-300 border-emerald-700/50'
                      }`}
                    >
                      P:{triageScore}
                    </span>
                  )}

                  {msgLabelIds.map((lid) => {
                    const lbl = labels.find((l) => l.id === lid);
                    if (!lbl) return null;
                    return (
                      <span
                        key={lid}
                        className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700 text-slate-300"
                      >
                        <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: lbl.color }} />
                        {lbl.name}
                      </span>
                    );
                  })}

                  {msg.securityRadar.isEncrypted && (
                    <span className="flex items-center gap-1 text-[10px] font-mono px-1.5 py-0.5 rounded bg-emerald-950/80 text-emerald-400 border border-emerald-800/40">
                      <ShieldCheck className="w-3 h-3" />
                      <span>E2EE</span>
                    </span>
                  )}

                  {msg.securityRadar.hasHomoglyphSpoof && (
                    <span className="flex items-center gap-1 text-[10px] font-mono px-1.5 py-0.5 rounded bg-red-950/80 text-red-300 border border-red-700/50">
                      <ShieldAlert className="w-3 h-3 text-red-400" />
                      <span>SPOOF</span>
                    </span>
                  )}

                  {msg.extractedEntities?.otpCode && (
                    <span className="flex items-center gap-1 text-[10px] font-mono px-1.5 py-0.5 rounded bg-sky-950/80 text-sky-300 border border-sky-800/40">
                      <KeyRound className="w-3 h-3 text-sky-400" />
                      <span>{msg.extractedEntities.otpCode.code}</span>
                    </span>
                  )}

                  {msg.attachments.length > 0 && (
                    <span className="flex items-center gap-0.5 text-[10px] font-mono text-slate-400 ml-auto">
                      <Paperclip className="w-3 h-3" />
                      <span>{msg.attachments.length}</span>
                    </span>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
