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
} from 'lucide-react';
import { EmailMessage, EmailCategory, Account, CustomLabel } from '../types/mail';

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
}

export const EmailList: React.FC<EmailListProps> = ({
  emails,
  selectedEmailId,
  onSelectEmail,
  selectedCategory,
  onSelectCategory,
  onToggleStar,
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
}) => {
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
              onClick={onToggleSelectAll}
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
              onClick={onToggleOnlyUnread}
              className={`flex items-center gap-1 px-1.5 py-0.5 rounded transition-colors ${
                filterOnlyUnread ? 'bg-indigo-950 text-indigo-300 border border-indigo-700/50' : 'hover:text-slate-200'
              }`}
            >
              {filterOnlyUnread ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
              <span>Unread</span>
            </button>

            <button
              onClick={onToggleOnlyStarred}
              className={`flex items-center gap-1 px-1.5 py-0.5 rounded transition-colors ${
                filterOnlyStarred ? 'bg-amber-950 text-amber-300 border border-amber-700/50' : 'hover:text-slate-200'
              }`}
            >
              <Star className="w-3 h-3 text-amber-400 fill-amber-400" />
              <span>Starred</span>
            </button>
          </div>

          <span className="font-mono text-[10px] text-slate-500">
            {emails.length} msg{emails.length === 1 ? '' : 's'}
          </span>
        </div>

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
          <div className="p-8 text-center text-slate-500 text-xs">
            <p className="font-medium text-slate-400 mb-1">No messages match this filter</p>
            <p>Try switching category, account mode, or clearing search operators.</p>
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
                className={`p-3 cursor-pointer transition-colors relative group ${
                  isSelected
                    ? 'bg-indigo-950/40 border-l-2 border-indigo-500'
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

                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-[11px] font-mono text-slate-500">{formatDate(msg.date)}</span>
                    <button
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

                {/* Preview */}
                <div className="text-[11px] text-slate-400 line-clamp-2 leading-relaxed pl-5">
                  {msg.previewSnippet}
                </div>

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
