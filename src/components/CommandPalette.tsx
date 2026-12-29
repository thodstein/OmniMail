import React, { useState, useEffect } from 'react';
import { 
  Command, 
  Search, 
  Plus, 
  Inbox, 
  UserCheck, 
  Sparkles, 
  HardDrive, 
  Paperclip, 
  Lock, 
  ShieldCheck, 
  Users,
  X,
  Globe,
  Bot,
  Filter,
  Network,
  Calendar,
  Cpu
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
  onOpenMcp
}) => {
  const [search, setSearch] = useState('');

  // Handle Escape key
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
    {
      id: 'compose',
      label: 'New Message (Compose)',
      icon: <Plus className="w-4 h-4 text-indigo-400" />,
      run: () => {
        onClose();
        onOpenCompose();
      }
    },
    {
      id: 'inbox',
      label: 'Go to Unified Inbox',
      icon: <Inbox className="w-4 h-4 text-slate-300" />,
      run: () => {
        onClose();
        onSelectView('folder');
        onSelectFolder('inbox');
      }
    },
    {
      id: 'screener',
      label: 'Open The Screener (Gatekeeper)',
      icon: <UserCheck className="w-4 h-4 text-emerald-400" />,
      run: () => {
        onClose();
        onSelectView('screener');
      }
    },
    {
      id: 'ask_rag',
      label: 'Ask Your Mail (Hybrid RAG AI)',
      icon: <Sparkles className="w-4 h-4 text-amber-400" />,
      run: () => {
        onClose();
        onSelectView('ask_rag');
      }
    },
    {
      id: 'storage',
      label: 'Storage Space Analyzer & Newsletters',
      icon: <HardDrive className="w-4 h-4 text-sky-400" />,
      run: () => {
        onClose();
        onSelectView('storage_analyzer');
      }
    },
    {
      id: 'attachments',
      label: 'View Attachment Vault',
      icon: <Paperclip className="w-4 h-4 text-slate-400" />,
      run: () => {
        onClose();
        onSelectView('attachments');
      }
    },
    {
      id: 'security',
      label: 'Open Security & PGP Keyring',
      icon: <ShieldCheck className="w-4 h-4 text-indigo-400" />,
      run: () => {
        onClose();
        onOpenSecurity();
      }
    },
    {
      id: 'web_sandbox',
      label: 'Native Web-Gmail Sandbox (Isolated WebView2)',
      icon: <Globe className="w-4 h-4 text-red-400" />,
      run: () => {
        onClose();
        onSelectView('web_sandbox');
      }
    },
    {
      id: 'mcp_server',
      label: 'OmniHarness / Model Context Protocol (MCP) Server',
      icon: <Bot className="w-4 h-4 text-indigo-400" />,
      run: () => {
        onClose();
        if (onOpenMcp) onOpenMcp();
      }
    },
    {
      id: 'sieve_rules',
      label: 'Sieve Rules Engine (RFC 5228)',
      icon: <Filter className="w-4 h-4 text-indigo-400" />,
      run: () => {
        onClose();
        if (onOpenSieve) onOpenSieve();
      }
    },
    {
      id: 'p2p_sync',
      label: 'P2P Mesh Sync Hub (iroh / chatmail)',
      icon: <Network className="w-4 h-4 text-emerald-400" />,
      run: () => {
        onClose();
        if (onOpenP2pSync) onOpenP2pSync();
      }
    },
    {
      id: 'calendar_agenda',
      label: 'Personal Calendar Agenda (.ics PIM)',
      icon: <Calendar className="w-4 h-4 text-sky-400" />,
      run: () => {
        onClose();
        if (onOpenCalendar) onOpenCalendar();
      }
    },
    {
      id: 'watchdog_dr',
      label: 'Crash-Loop Watchdog & Disaster Recovery (.prev)',
      icon: <Cpu className="w-4 h-4 text-amber-400" />,
      run: () => {
        onClose();
        if (onOpenWatchdog) onOpenWatchdog();
      }
    },
    {
      id: 'panic_lock',
      label: 'PANIC LOCK (Immediate Memory Zeroize)',
      icon: <Lock className="w-4 h-4 text-red-400" />,
      run: () => {
        onClose();
        onTriggerPanicLock();
      }
    }
  ];

  const filtered = actions.filter((a) => a.label.toLowerCase().includes(search.toLowerCase()));

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center pt-24 p-4 bg-black/75 backdrop-blur-sm select-none">
      <div className="w-full max-w-lg bg-slate-900 border border-slate-700 rounded-xl shadow-2xl overflow-hidden flex flex-col text-slate-200">
        <div className="p-3 border-b border-slate-800 flex items-center gap-2">
          <Search className="w-4 h-4 text-slate-500" />
          <input
            type="text"
            placeholder="Type a command or jump to view..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            autoFocus
            className="flex-1 bg-transparent border-none text-sm text-slate-100 placeholder-slate-500 outline-none"
          />
          <button onClick={onClose} className="p-1 rounded text-slate-500 hover:text-slate-200">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-2 divide-y divide-slate-800/40 max-h-72 overflow-y-auto">
          {filtered.length === 0 ? (
            <div className="p-4 text-center text-xs text-slate-500">
              No matching commands found.
            </div>
          ) : (
            filtered.map((action) => (
              <button
                key={action.id}
                onClick={action.run}
                className="w-full flex items-center gap-3 p-2.5 rounded-lg hover:bg-slate-800 text-left text-xs font-medium text-slate-200 transition-colors"
              >
                {action.icon}
                <span>{action.label}</span>
              </button>
            ))
          )}
        </div>

        <div className="p-2 border-t border-slate-800 bg-slate-950 text-[10px] font-mono text-slate-500 flex justify-between">
          <span>Navigate with mouse or keys</span>
          <span>OmniMail Command Center</span>
        </div>
      </div>
    </div>
  );
};
