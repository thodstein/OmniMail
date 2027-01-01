import React, { useState, useEffect } from 'react';
import {
  Search,
  Plus,
  Inbox,
  UserCheck,
  Sparkles,
  HardDrive,
  Paperclip,
  Lock,
  ShieldCheck,
  X,
  Globe,
  Bot,
  Filter,
  Network,
  Calendar,
  Cpu,
  Kanban,
  BarChart3,
  Clock,
  Shield,
  FileText,
  Keyboard,
  Download,
  Newspaper,
  ArrowUpCircle,
} from 'lucide-react';
import { EmailFolder } from '../types/mail';
import { ActiveView } from './Sidebar';

interface CommandPaletteProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectView: (view: ActiveView) => void;
  onSelectFolder: (folder: EmailFolder) => void;
  onOpenCompose: () => void;
  onTriggerPanicLock: () => void;
  onOpenSecurity: () => void;
  onOpenSieve?: () => void;
  onOpenP2pSync?: () => void;
  onOpenCalendar?: () => void;
  onOpenWatchdog?: () => void;
  onOpenMcp?: () => void;
  onOpenAliases?: () => void;
  onOpenSnippets?: () => void;
  onOpenShortcuts?: () => void;
  onOpenUpdates?: () => void;
  onExportMbox?: () => void;
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  isOpen,
  onClose,
  onSelectView,
  onSelectFolder,
  onOpenCompose,
  onTriggerPanicLock,
  onOpenSecurity,
  onOpenSieve,
  onOpenP2pSync,
  onOpenCalendar,
  onOpenWatchdog,
  onOpenMcp,
  onOpenAliases,
  onOpenSnippets,
  onOpenShortcuts,
  onOpenUpdates,
  onExportMbox,
}) => {
  const [search, setSearch] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    setActiveIndex(0);
  }, [search, isOpen]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const actions = [
    { id: 'compose', label: 'New Message (Compose)', icon: <Plus className="w-4 h-4 text-indigo-400" />, run: () => { onClose(); onOpenCompose(); } },
    { id: 'inbox', label: 'Go to Inbox', icon: <Inbox className="w-4 h-4 text-slate-300" />, run: () => { onClose(); onSelectView('folder'); onSelectFolder('inbox'); } },
    { id: 'briefing', label: 'AI Daily Briefing & Batch Triage', icon: <Sparkles className="w-4 h-4 text-indigo-400" />, run: () => { onClose(); onSelectView('briefing'); } },
    { id: 'feed', label: 'The Feed (Newsletter Magazine)', icon: <Newspaper className="w-4 h-4 text-emerald-400" />, run: () => { onClose(); onSelectView('feed'); } },
    { id: 'tasks', label: 'Open Kanban Task Board', icon: <Kanban className="w-4 h-4 text-indigo-400" />, run: () => { onClose(); onSelectView('tasks'); } },
    { id: 'follow_ups', label: 'Follow-Ups & Scheduled Outbox', icon: <Clock className="w-4 h-4 text-amber-400" />, run: () => { onClose(); onSelectView('follow_ups'); } },
    { id: 'analytics', label: 'Inbox Health & Analytics Dashboard', icon: <BarChart3 className="w-4 h-4 text-sky-400" />, run: () => { onClose(); onSelectView('analytics'); } },
    { id: 'screener', label: 'Open Contact Screener (w/ AI Cold Detect)', icon: <UserCheck className="w-4 h-4 text-emerald-400" />, run: () => { onClose(); onSelectView('screener'); } },
    { id: 'ask_rag', label: 'Ask Your Mail (Gemini RAG AI)', icon: <Sparkles className="w-4 h-4 text-amber-400" />, run: () => { onClose(); onSelectView('ask_rag'); } },
    { id: 'aliases', label: 'Alias Shield (SimpleLogin / Addy.io)', icon: <Shield className="w-4 h-4 text-emerald-400" />, run: () => { onClose(); onOpenAliases?.(); } },
    { id: 'snippets', label: 'Quick Snippets & Account Signatures', icon: <FileText className="w-4 h-4 text-amber-400" />, run: () => { onClose(); onOpenSnippets?.(); } },
    { id: 'sieve_rules', label: 'Sieve & AI Plain-English Rules (RFC 5228)', icon: <Filter className="w-4 h-4 text-indigo-400" />, run: () => { onClose(); onOpenSieve?.(); } },
    { id: 'storage', label: 'Storage Space Analyzer & Newsletters', icon: <HardDrive className="w-4 h-4 text-sky-400" />, run: () => { onClose(); onSelectView('storage_analyzer'); } },
    { id: 'attachments', label: 'View Attachment Vault', icon: <Paperclip className="w-4 h-4 text-slate-400" />, run: () => { onClose(); onSelectView('attachments'); } },
    { id: 'security', label: 'Open Security & PGP Keyring', icon: <ShieldCheck className="w-4 h-4 text-indigo-400" />, run: () => { onClose(); onOpenSecurity(); } },
    { id: 'web_sandbox', label: 'Native Web-Gmail Sandbox', icon: <Globe className="w-4 h-4 text-red-400" />, run: () => { onClose(); onSelectView('web_sandbox'); } },
    { id: 'mcp_server', label: 'OmniHarness MCP Server', icon: <Bot className="w-4 h-4 text-indigo-400" />, run: () => { onClose(); onOpenMcp?.(); } },
    { id: 'p2p_sync', label: 'P2P Mesh Sync Hub (iroh)', icon: <Network className="w-4 h-4 text-emerald-400" />, run: () => { onClose(); onOpenP2pSync?.(); } },
    { id: 'calendar_agenda', label: 'Personal Calendar Agenda (.ics PIM)', icon: <Calendar className="w-4 h-4 text-sky-400" />, run: () => { onClose(); onOpenCalendar?.(); } },
    { id: 'watchdog_dr', label: 'Crash-Loop Watchdog & Disaster Recovery', icon: <Cpu className="w-4 h-4 text-amber-400" />, run: () => { onClose(); onOpenWatchdog?.(); } },
    { id: 'updates_releases', label: 'Check Updates & GitHub Releases (APK / Windows)', icon: <ArrowUpCircle className="w-4 h-4 text-emerald-400" />, run: () => { onClose(); onOpenUpdates?.(); } },
    { id: 'export_mbox', label: 'Export Full Mailbox (.mbox)', icon: <Download className="w-4 h-4 text-emerald-400" />, run: () => { onClose(); onExportMbox?.(); } },
    { id: 'shortcuts', label: 'Keyboard Shortcuts & Search Operators (?)', icon: <Keyboard className="w-4 h-4 text-slate-300" />, run: () => { onClose(); onOpenShortcuts?.(); } },
    { id: 'panic_lock', label: 'PANIC LOCK (Immediate Memory Zeroize)', icon: <Lock className="w-4 h-4 text-red-400" />, run: () => { onClose(); onTriggerPanicLock(); } },
  ];

  const filtered = actions.filter((a) => a.label.toLowerCase().includes(search.toLowerCase()));

  return (
    <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-start justify-center pt-20 p-4 bg-black/75 backdrop-blur-sm select-none">
      <div className="w-full max-w-lg bg-slate-900 border border-slate-700 rounded-xl shadow-2xl overflow-hidden flex flex-col text-slate-200">
        <div className="p-3 border-b border-slate-800 flex items-center gap-2">
          <Search className="w-4 h-4 text-slate-500" />
          <input
            type="text"
            placeholder="Type a command or jump to view..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setActiveIndex((prev) => (filtered.length ? (prev + 1) % filtered.length : 0));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setActiveIndex((prev) => (filtered.length ? (prev - 1 + filtered.length) % filtered.length : 0));
              } else if (e.key === 'Enter' && filtered[activeIndex]) {
                e.preventDefault();
                filtered[activeIndex].run();
              }
            }}
            autoFocus
            className="flex-1 bg-transparent border-none text-sm text-slate-100 placeholder-slate-500 outline-none"
          />
          <button onClick={onClose} className="p-1 rounded text-slate-500 hover:text-slate-200">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-2 divide-y divide-slate-800/40 max-h-80 overflow-y-auto">
          {filtered.length === 0 ? (
            <div className="p-4 text-center text-xs text-slate-500">No matching commands found.</div>
          ) : (
            filtered.map((action, idx) => (
              <button
                key={action.id}
                onMouseEnter={() => setActiveIndex(idx)}
                onClick={action.run}
                className={`w-full flex items-center gap-3 p-2.5 rounded-lg text-left text-xs font-medium transition-colors ${
                  idx === activeIndex
                    ? 'bg-indigo-600/25 text-white border border-indigo-500/40'
                    : 'text-slate-200 hover:bg-slate-800 border border-transparent'
                }`}
              >
                {action.icon}
                <span>{action.label}</span>
              </button>
            ))
          )}
        </div>

        <div className="p-2 border-t border-slate-800 bg-slate-950 text-[10px] font-mono text-slate-500 flex justify-between">
          <span>↑/↓ navigate · Enter execute · Esc close</span>
          <span>OmniMail Command Center</span>
        </div>
      </div>
    </div>
  );
};
