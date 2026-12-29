import React from 'react';
import { 
  Inbox, 
  UserCheck, 
  Star, 
  Clock, 
  Send, 
  Clock3, 
  FileEdit, 
  Archive, 
  AlertOctagon, 
  Trash2, 
  Sparkles, 
  HardDrive, 
  Paperclip, 
  Users, 
  ChevronDown, 
  Network,
  Lock,
  Filter,
  Calendar,
  Cpu,
  X,
  Globe,
  Bot
} from 'lucide-react';
import { Account, EmailFolder } from '../types/mail';

export type ActiveView = 
  | 'folder' 
  | 'screener' 
  | 'ask_rag' 
  | 'storage_analyzer' 
  | 'attachments' 
  | 'contacts'
  | 'web_sandbox';

interface SidebarProps {
  accounts: Account[];
  activeAccount: Account;
  onSelectAccount: (acc: Account) => void;
  selectedFolder: EmailFolder;
  onSelectFolder: (folder: EmailFolder) => void;
  activeView: ActiveView;
  onSelectView: (view: ActiveView) => void;
  unreadCounts: Record<string, number>;
  screenerPendingCount: number;
  outboxCount: number;
  onOpenSecurity: () => void;
  onOpenSieve: () => void;
  onOpenP2pSync: () => void;
  onOpenCalendar: () => void;
  onOpenWatchdog: () => void;
  onOpenMcp: () => void;
  isMobileOpen: boolean;
  onCloseMobile: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  accounts,
  activeAccount,
  onSelectAccount,
  selectedFolder,
  onSelectFolder,
  activeView,
  onSelectView,
  unreadCounts,
  screenerPendingCount,
  outboxCount,
  onOpenSecurity,
  onOpenSieve,
  onOpenP2pSync,
  onOpenCalendar,
  onOpenWatchdog,
  onOpenMcp,
  isMobileOpen,
  onCloseMobile
}) => {
  const [accountMenuOpen, setAccountMenuOpen] = React.useState(false);

  const folders: Array<{ id: EmailFolder; label: string; icon: React.ReactNode; count?: number }> = [
    { id: 'inbox', label: 'Inbox', icon: <Inbox className="w-4 h-4" />, count: unreadCounts['inbox'] },
    { id: 'starred', label: 'Starred', icon: <Star className="w-4 h-4" />, count: unreadCounts['starred'] },
    { id: 'snoozed', label: 'Snoozed', icon: <Clock className="w-4 h-4" />, count: unreadCounts['snoozed'] },
    { id: 'sent', label: 'Sent', icon: <Send className="w-4 h-4" /> },
    { id: 'outbox', label: 'Outbox', icon: <Clock3 className="w-4 h-4" />, count: outboxCount },
    { id: 'drafts', label: 'Drafts', icon: <FileEdit className="w-4 h-4" />, count: unreadCounts['drafts'] },
    { id: 'archive', label: 'Archive', icon: <Archive className="w-4 h-4" /> },
    { id: 'spam', label: 'Spam', icon: <AlertOctagon className="w-4 h-4" />, count: unreadCounts['spam'] },
    { id: 'trash', label: 'Trash', icon: <Trash2 className="w-4 h-4" /> },
  ];

  return (
    <>
      {/* Mobile Backdrop */}
      {isMobileOpen && (
        <div 
          onClick={onCloseMobile}
          className="fixed inset-0 z-40 bg-black/60 backdrop-blur-sm md:hidden"
        />
      )}

      <aside className={`
        fixed md:static inset-y-0 left-0 z-40 w-64 border-r border-slate-800 bg-slate-950 flex flex-col justify-between shrink-0 select-none text-slate-300 transition-transform duration-200 ease-in-out
        ${isMobileOpen ? 'translate-x-0' : '-translate-x-full md:translate-x-0'}
      `}>
        {/* Top: Account Switcher */}
        <div className="p-3 border-b border-slate-800/80 flex items-center justify-between gap-2">
          <div className="relative flex-1">
            <button
              onClick={() => setAccountMenuOpen(!accountMenuOpen)}
              className="w-full flex items-center justify-between p-2 rounded-lg bg-slate-900 hover:bg-slate-850 border border-slate-800/80 transition-colors text-left"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div 
                  className="w-3.5 h-3.5 rounded-full shrink-0 shadow-sm"
                  style={{ backgroundColor: activeAccount.color }}
                />
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-slate-200 truncate">
                    {activeAccount.name}
                  </div>
                  <div className="text-[11px] text-slate-400 font-mono truncate">
                    {activeAccount.email}
                  </div>
                </div>
              </div>
              <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0 ml-1" />
            </button>

            {/* Account Dropdown */}
            {accountMenuOpen && (
              <div className="absolute left-0 right-0 top-full mt-1 bg-slate-900 border border-slate-700/80 rounded-lg shadow-2xl p-1.5 z-50">
                <div className="text-[10px] uppercase font-mono tracking-wider text-slate-500 px-2 py-1">
                  Connected Accounts
                </div>
                {accounts.map((acc) => (
                  <button
                    key={acc.id}
                    onClick={() => {
                      onSelectAccount(acc);
                      setAccountMenuOpen(false);
                    }}
                    className={`w-full flex items-center justify-between p-2 rounded-md text-left text-xs transition-colors ${
                      acc.id === activeAccount.id 
                        ? 'bg-indigo-600/20 text-indigo-300 font-medium' 
                        : 'hover:bg-slate-800 text-slate-300'
                    }`}
                  >
                    <div className="flex items-center gap-2 truncate">
                      <span 
                        className="w-2.5 h-2.5 rounded-full shrink-0" 
                        style={{ backgroundColor: acc.color }} 
                      />
                      <div className="truncate">
                        <div>{acc.name}</div>
                        <div className="text-[10px] text-slate-500 font-mono">{acc.email}</div>
                      </div>
                    </div>
                    {acc.unreadCount > 0 && (
                      <span className="text-[10px] font-mono font-medium px-1.5 py-0.5 rounded-full bg-slate-800 text-slate-300">
                        {acc.unreadCount}
                      </span>
                    )}
                  </button>
                ))}

                <div className="border-t border-slate-800 mt-1 pt-1">
                  <button
                    onClick={() => {
                      setAccountMenuOpen(false);
                      onOpenSecurity();
                    }}
                    className="w-full text-left px-2 py-1 text-[11px] text-indigo-400 hover:text-indigo-300 flex items-center gap-1.5"
                  >
                    <Network className="w-3 h-3" />
                    <span>Manage Proxies & E2EE Keys...</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          <button
            onClick={onCloseMobile}
            className="md:hidden p-1.5 text-slate-400 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Middle: Navigation Items */}
        <div className="flex-1 overflow-y-auto px-2 py-2 space-y-4">
          {/* Core Folders */}
          <div className="space-y-0.5">
            <div className="px-2 pb-1 text-[10px] font-mono uppercase tracking-wider text-slate-500">
              Mailbox
            </div>
            {folders.map((f) => {
              const isActive = activeView === 'folder' && selectedFolder === f.id;
              return (
                <button
                  key={f.id}
                  onClick={() => {
                    onSelectView('folder');
                    onSelectFolder(f.id);
                    onCloseMobile();
                  }}
                  className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors ${
                    isActive
                      ? 'bg-indigo-600 text-white shadow-sm'
                      : 'text-slate-300 hover:bg-slate-900 hover:text-slate-100'
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <span className={isActive ? 'text-white' : 'text-slate-400'}>
                      {f.icon}
                    </span>
                    <span>{f.label}</span>
                  </div>
                  {f.count !== undefined && f.count > 0 && (
                    <span className={`text-[10px] font-mono px-1.5 py-0.2 rounded-full ${
                      isActive 
                        ? 'bg-indigo-800 text-white' 
                        : 'bg-slate-800 text-slate-300'
                    }`}>
                      {f.count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Superhuman & Hey Suite */}
          <div className="space-y-0.5 pt-2 border-t border-slate-900">
            <div className="px-2 pb-1 text-[10px] font-mono uppercase tracking-wider text-slate-500">
              Superhuman & Hey Suite
            </div>

            {/* Screener */}
            <button
              onClick={() => {
                onSelectView('screener');
                onCloseMobile();
              }}
              className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors ${
                activeView === 'screener'
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-300 hover:bg-slate-900 hover:text-slate-100'
              }`}
            >
              <div className="flex items-center gap-2.5">
                <UserCheck className="w-4 h-4 text-emerald-400" />
                <span>Contact Screener</span>
              </div>
              {screenerPendingCount > 0 && (
                <span className="text-[10px] font-mono px-1.5 py-0.2 rounded-full bg-emerald-950 text-emerald-300 border border-emerald-700/50">
                  {screenerPendingCount} new
                </span>
              )}
            </button>

            {/* Ask Your Mail (RAG AI) */}
            <button
              onClick={() => {
                onSelectView('ask_rag');
                onCloseMobile();
              }}
              className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors ${
                activeView === 'ask_rag'
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-300 hover:bg-slate-900 hover:text-slate-100'
              }`}
            >
              <div className="flex items-center gap-2.5">
                <Sparkles className="w-4 h-4 text-amber-400" />
                <span>Ask Your Mail (RAG)</span>
              </div>
              <span className="text-[10px] font-mono text-amber-300/80">AI</span>
            </button>

            {/* Storage Analyzer & Clean */}
            <button
              onClick={() => {
                onSelectView('storage_analyzer');
                onCloseMobile();
              }}
              className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors ${
                activeView === 'storage_analyzer'
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-300 hover:bg-slate-900 hover:text-slate-100'
              }`}
            >
              <div className="flex items-center gap-2.5">
                <HardDrive className="w-4 h-4 text-sky-400" />
                <span>Storage & Unsubscribe</span>
              </div>
            </button>

            {/* Attachment Vault */}
            <button
              onClick={() => {
                onSelectView('attachments');
                onCloseMobile();
              }}
              className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors ${
                activeView === 'attachments'
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-300 hover:bg-slate-900 hover:text-slate-100'
              }`}
            >
              <div className="flex items-center gap-2.5">
                <Paperclip className="w-4 h-4 text-slate-400" />
                <span>Attachment Vault</span>
              </div>
            </button>

            {/* Contacts */}
            <button
              onClick={() => {
                onSelectView('contacts');
                onCloseMobile();
              }}
              className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors ${
                activeView === 'contacts'
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-300 hover:bg-slate-900 hover:text-slate-100'
              }`}
            >
              <div className="flex items-center gap-2.5">
                <Users className="w-4 h-4 text-purple-400" />
                <span>Contacts & VIPs</span>
              </div>
            </button>

            {/* Native Web-Gmail Sandbox (Feature 3 & Trap 2) */}
            <button
              onClick={() => {
                onSelectView('web_sandbox');
                onCloseMobile();
              }}
              className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors ${
                activeView === 'web_sandbox'
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-300 hover:bg-slate-900 hover:text-slate-100'
              }`}
            >
              <div className="flex items-center gap-2.5">
                <Globe className="w-4 h-4 text-red-400" />
                <span>Web-Gmail Sandbox</span>
              </div>
              <span className="text-[10px] font-mono text-red-400/80">PWA</span>
            </button>
          </div>

          {/* Open-Source Donor Power Tools */}
          <div className="space-y-0.5 pt-2 border-t border-slate-900">
            <div className="px-2 pb-1 text-[10px] font-mono uppercase tracking-wider text-slate-500">
              Open-Source Donors
            </div>

            {/* OmniHarness MCP (Local IPC) */}
            <button
              onClick={() => {
                onOpenMcp();
                onCloseMobile();
              }}
              className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-md text-xs font-medium text-slate-300 hover:bg-slate-900 hover:text-slate-100 transition-colors"
            >
              <div className="flex items-center gap-2.5">
                <Bot className="w-4 h-4 text-indigo-400" />
                <span>OmniHarness MCP</span>
              </div>
              <span className="text-[10px] font-mono text-indigo-400">IPC</span>
            </button>

            {/* Sieve Rules (Claws Mail / RFC 5228) */}
            <button
              onClick={() => {
                onOpenSieve();
                onCloseMobile();
              }}
              className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-md text-xs font-medium text-slate-300 hover:bg-slate-900 hover:text-slate-100 transition-colors"
            >
              <div className="flex items-center gap-2.5">
                <Filter className="w-4 h-4 text-indigo-400" />
                <span>Sieve Rules (RFC 5228)</span>
              </div>
            </button>

            {/* P2P Sync Hub (iroh) */}
            <button
              onClick={() => {
                onOpenP2pSync();
                onCloseMobile();
              }}
              className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-md text-xs font-medium text-slate-300 hover:bg-slate-900 hover:text-slate-100 transition-colors"
            >
              <div className="flex items-center gap-2.5">
                <Network className="w-4 h-4 text-emerald-400" />
                <span>P2P Sync Hub (iroh)</span>
              </div>
            </button>

            {/* Calendar Agenda (pimalaya/io-calendar) */}
            <button
              onClick={() => {
                onOpenCalendar();
                onCloseMobile();
              }}
              className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-md text-xs font-medium text-slate-300 hover:bg-slate-900 hover:text-slate-100 transition-colors"
            >
              <div className="flex items-center gap-2.5">
                <Calendar className="w-4 h-4 text-sky-400" />
                <span>.ics Agenda (pimalaya)</span>
              </div>
            </button>

            {/* Crash-Loop Watchdog & OTA (self_replace) */}
            <button
              onClick={() => {
                onOpenWatchdog();
                onCloseMobile();
              }}
              className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-md text-xs font-medium text-slate-300 hover:bg-slate-900 hover:text-slate-100 transition-colors"
            >
              <div className="flex items-center gap-2.5">
                <Cpu className="w-4 h-4 text-amber-400" />
                <span>Watchdog & DR (.prev)</span>
              </div>
            </button>
          </div>
        </div>

        {/* Bottom: Vault Health & Security Status */}
        <div className="p-3 border-t border-slate-800/80 bg-slate-950/90 text-xs space-y-2">
          <div className="flex items-center justify-between text-[11px] text-slate-400">
            <span className="flex items-center gap-1.5">
              <Lock className="w-3 h-3 text-emerald-400" />
              <span className="font-mono">SQLCipher Vault</span>
            </span>
            <span className="text-emerald-400 font-mono text-[10px]">AES-256</span>
          </div>

          {/* Quota bar */}
          <div className="space-y-1">
            <div className="flex justify-between text-[10px] text-slate-500 font-mono">
              <span>Storage Used</span>
              <span>{(activeAccount.quotaUsedMb / 1024).toFixed(1)} / {(activeAccount.quotaTotalMb / 1024).toFixed(0)} GB</span>
            </div>
            <div className="w-full bg-slate-800 rounded-full h-1 overflow-hidden">
              <div 
                className="bg-indigo-500 h-full rounded-full transition-all"
                style={{ width: `${(activeAccount.quotaUsedMb / activeAccount.quotaTotalMb) * 100}%` }}
              />
            </div>
          </div>

          {/* Proxy Router Info */}
          <div className="flex items-center justify-between text-[10px] text-slate-500 font-mono pt-1">
            <span>Proxy: <span className="text-slate-300 uppercase">{activeAccount.proxyType}</span></span>
            <button 
              onClick={onOpenSecurity}
              className="text-indigo-400 hover:text-indigo-300 transition-colors"
            >
              Config
            </button>
          </div>
        </div>
      </aside>
    </>
  );
};
