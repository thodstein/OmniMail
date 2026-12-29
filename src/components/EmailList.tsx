import React from 'react';
import { 
  Star, 
  Paperclip, 
  ShieldCheck, 
  ShieldAlert, 
  KeyRound, 
  CheckCheck,
  Filter,
  Eye,
  EyeOff
} from 'lucide-react';
import { EmailMessage, EmailCategory, Account } from '../types/mail';

interface EmailListProps {
  emails: EmailMessage[];
  selectedEmailId: string | null;
  onSelectEmail: (email: EmailMessage) => void;
  selectedCategory: EmailCategory;
  onSelectCategory: (cat: EmailCategory) => void;
  onToggleStar: (e: React.MouseEvent, emailId: string) => void;
  onToggleRead: (e: React.MouseEvent, emailId: string) => void;
  accounts: Account[];
  filterOnlyUnread: boolean;
  onToggleOnlyUnread: () => void;
  filterOnlyStarred: boolean;
  onToggleOnlyStarred: () => void;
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
  filterOnlyUnread,
  onToggleOnlyUnread,
  filterOnlyStarred,
  onToggleOnlyStarred
}) => {
  const categories: Array<{ id: EmailCategory; label: string }> = [
    { id: 'all', label: 'All' },
    { id: 'primary', label: 'Primary' },
    { id: 'transactions', label: 'Finance & Travel' },
    { id: 'alerts', label: 'Security & 2FA' },
    { id: 'newsletters', label: 'Newsletters' },
    { id: 'personal', label: 'Personal' }
  ];

  const getAccountColor = (accountId: string) => {
    const acc = accounts.find(a => a.id === accountId);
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

  return (
    <div className="w-80 md:w-96 border-r border-slate-800 bg-slate-950 flex flex-col shrink-0 select-none">
      {/* Category Tabs */}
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

        {/* Quick Filter Toggles */}
        <div className="flex items-center justify-between text-[11px] text-slate-400 px-1 pt-1 border-t border-slate-800/40">
          <div className="flex items-center gap-2">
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
            {emails.length} message{emails.length === 1 ? '' : 's'}
          </span>
        </div>
      </div>

      {/* Message List */}
      <div className="flex-1 overflow-y-auto divide-y divide-slate-800/50">
        {emails.length === 0 ? (
          <div className="p-8 text-center text-slate-500 text-xs">
            <p className="font-medium text-slate-400 mb-1">No messages match this filter</p>
            <p>Try switching category or resetting unread/starred filters.</p>
          </div>
        ) : (
          emails.map((msg) => {
            const isSelected = msg.id === selectedEmailId;
            const accountColor = getAccountColor(msg.accountId);

            return (
              <div
                key={msg.id}
                onClick={() => onSelectEmail(msg)}
                className={`p-3 cursor-pointer transition-colors relative group ${
                  isSelected 
                    ? 'bg-indigo-950/40 border-l-2 border-indigo-500' 
                    : msg.isRead 
                      ? 'hover:bg-slate-900/60 opacity-85' 
                      : 'bg-slate-900/30 hover:bg-slate-900/80 font-medium'
                }`}
              >
                {/* Header row: From, date, star */}
                <div className="flex items-center justify-between gap-2 mb-1">
                  <div className="flex items-center gap-2 min-w-0">
                    <span 
                      className="w-2 h-2 rounded-full shrink-0" 
                      style={{ backgroundColor: accountColor }}
                      title="Account Indicator"
                    />
                    <span className={`text-xs truncate ${!msg.isRead ? 'font-semibold text-slate-100' : 'text-slate-300'}`}>
                      {msg.from.name}
                    </span>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-[11px] font-mono text-slate-500">
                      {formatDate(msg.date)}
                    </span>
                    <button
                      onClick={(e) => onToggleStar(e, msg.id)}
                      className="text-slate-500 hover:text-amber-400 transition-colors p-0.5"
                      title={msg.isStarred ? 'Unstar' : 'Star'}
                    >
                      <Star className={`w-3.5 h-3.5 ${msg.isStarred ? 'text-amber-400 fill-amber-400' : ''}`} />
                    </button>
                  </div>
                </div>

                {/* Subject */}
                <div className={`text-xs truncate mb-1 ${!msg.isRead ? 'text-slate-100 font-semibold' : 'text-slate-300'}`}>
                  {msg.subject}
                </div>

                {/* Preview Snippet */}
                <div className="text-[11px] text-slate-400 line-clamp-2 leading-relaxed">
                  {msg.previewSnippet}
                </div>

                {/* Badges / Micro-indicators */}
                <div className="flex items-center gap-2 mt-2 pt-1">
                  {/* PGP E2EE Badge */}
                  {msg.securityRadar.isEncrypted && (
                    <span className="flex items-center gap-1 text-[10px] font-mono px-1.5 py-0.2 rounded bg-emerald-950/80 text-emerald-400 border border-emerald-800/40">
                      <ShieldCheck className="w-3 h-3" />
                      <span>E2EE</span>
                    </span>
                  )}

                  {/* Phishing / Homoglyph Spoof Warning */}
                  {msg.securityRadar.hasHomoglyphSpoof && (
                    <span className="flex items-center gap-1 text-[10px] font-mono px-1.5 py-0.2 rounded bg-red-950/80 text-red-300 border border-red-700/50">
                      <ShieldAlert className="w-3 h-3 text-red-400" />
                      <span>SPOOF RADAR</span>
                    </span>
                  )}

                  {/* 2FA Code Extracted Badge */}
                  {msg.extractedEntities?.otpCode && (
                    <span className="flex items-center gap-1 text-[10px] font-mono px-1.5 py-0.2 rounded bg-sky-950/80 text-sky-300 border border-sky-800/40">
                      <KeyRound className="w-3 h-3 text-sky-400" />
                      <span>2FA: {msg.extractedEntities.otpCode.code}</span>
                    </span>
                  )}

                  {/* Attachment indicator */}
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
