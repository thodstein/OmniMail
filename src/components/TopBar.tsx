import React from 'react';
import { 
  ShieldCheck, 
  Plus, 
  Search, 
  Lock, 
  RefreshCw, 
  Command,
  Radio,
  SlidersHorizontal,
  Menu,
  Network,
  Calendar,
  Cpu
} from 'lucide-react';
import { Account } from '../types/mail';

interface TopBarProps {
  activeAccount: Account;
  onOpenCompose: () => void;
  onOpenCommandPalette: () => void;
  onTriggerPanicLock: () => void;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  isSyncing: boolean;
  onSync: () => void;
  focusModeActive: boolean;
  onToggleFocusMode: () => void;
  isDarkMode: boolean;
  onToggleDarkMode: () => void;
  onOpenSecurity: () => void;
  onToggleMobileSidebar: () => void;
  onOpenP2pSync: () => void;
  onOpenCalendar: () => void;
  onOpenWatchdog: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  activeAccount,
  onOpenCompose,
  onOpenCommandPalette,
  onTriggerPanicLock,
  searchQuery,
  onSearchChange,
  isSyncing,
  onSync,
  focusModeActive,
  onToggleFocusMode,
  isDarkMode,
  onToggleDarkMode,
  onOpenSecurity,
  onToggleMobileSidebar,
  onOpenP2pSync,
  onOpenCalendar,
  onOpenWatchdog
}) => {
  return (
    <header className="h-14 border-b border-slate-800 bg-slate-950/80 backdrop-blur-md px-4 flex items-center justify-between gap-3 select-none shrink-0 z-30">
      {/* Zone 1: Hamburger (mobile) + Brand Wordmark */}
      <div className="flex items-center gap-2 sm:gap-3 shrink-0">
        <button
          onClick={onToggleMobileSidebar}
          className="p-1.5 rounded-lg md:hidden text-slate-400 hover:text-slate-100 hover:bg-slate-850"
          title="Toggle Navigation Menu"
        >
          <Menu className="w-5 h-5" />
        </button>

        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-lg bg-gradient-to-tr from-indigo-600 via-indigo-500 to-sky-400 flex items-center justify-center shadow-lg shadow-indigo-500/20 text-white font-bold text-base shrink-0">
            <ShieldCheck className="w-5 h-5 text-white" />
          </div>
          <div className="hidden xs:block">
            <span className="font-bold text-slate-100 tracking-tight text-base flex items-center gap-1.5">
              OmniMail
              <span className="text-[10px] font-mono font-medium px-1.5 py-0.2 rounded bg-indigo-950/80 text-indigo-300 border border-indigo-700/40">
                SOVEREIGN
              </span>
            </span>
          </div>
        </div>
      </div>

      {/* Zone 2: Search Bar & Command Palette Trigger */}
      <div className="flex-1 max-w-xl mx-auto flex items-center gap-2">
        <div className="relative w-full">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            placeholder="Search mail, contacts, attachments, or ask natural query..."
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            className="w-full bg-slate-900/90 border border-slate-800 hover:border-slate-700 focus:border-indigo-500 text-sm text-slate-200 placeholder-slate-500 rounded-lg pl-9 pr-16 sm:pr-20 py-1.5 transition-colors outline-none focus:ring-1 focus:ring-indigo-500/40"
          />
          <button
            onClick={onOpenCommandPalette}
            className="absolute right-2 top-1/2 -translate-y-1/2 hidden sm:flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] font-mono text-slate-400 bg-slate-800 hover:bg-slate-700 border border-slate-700 transition-colors"
            title="Open Command Palette (Ctrl+K)"
          >
            <Command className="w-3 h-3" />
            <span>K</span>
          </button>
        </div>
      </div>

      {/* Zone 3: Actions & Quick Tools */}
      <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
        {/* P2P Sync (iroh) */}
        <button
          onClick={onOpenP2pSync}
          className="p-1.5 rounded-lg bg-slate-900 border border-slate-800 text-slate-400 hover:text-emerald-400 hover:bg-slate-800 transition-colors hidden xl:flex"
          title="P2P Mesh Sync (iroh)"
        >
          <Network className="w-4 h-4" />
        </button>

        {/* Calendar Agenda */}
        <button
          onClick={onOpenCalendar}
          className="p-1.5 rounded-lg bg-slate-900 border border-slate-800 text-slate-400 hover:text-sky-400 hover:bg-slate-800 transition-colors hidden lg:flex"
          title="Personal Organizer & .ics Agenda"
        >
          <Calendar className="w-4 h-4" />
        </button>

        {/* Watchdog OTA */}
        <button
          onClick={onOpenWatchdog}
          className="p-1.5 rounded-lg bg-slate-900 border border-slate-800 text-slate-400 hover:text-amber-400 hover:bg-slate-800 transition-colors hidden xl:flex"
          title="Crash-Loop Watchdog & OTA Status"
        >
          <Cpu className="w-4 h-4" />
        </button>

        {/* Focus Mode / DND */}
        <button
          onClick={onToggleFocusMode}
          className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
            focusModeActive
              ? 'bg-amber-500/10 border-amber-500/40 text-amber-300'
              : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200 hover:bg-slate-800'
          }`}
          title={focusModeActive ? 'Focus Mode is ON (VIP bypass only)' : 'Enable Focus Mode (Quiet Hours)'}
        >
          <Radio className={`w-3.5 h-3.5 ${focusModeActive ? 'text-amber-400 animate-pulse' : ''}`} />
          <span className="hidden sm:inline">{focusModeActive ? 'Quiet Hours' : 'Focus'}</span>
        </button>

        {/* Sync Button */}
        <button
          onClick={onSync}
          disabled={isSyncing}
          className="p-1.5 rounded-lg bg-slate-900 border border-slate-800 text-slate-400 hover:text-slate-200 hover:bg-slate-800 transition-colors disabled:opacity-50"
          title="Force IMAP/JMAP Sync"
        >
          <RefreshCw className={`w-4 h-4 ${isSyncing ? 'animate-spin text-indigo-400' : ''}`} />
        </button>

        {/* Security & Cryptography Modal */}
        <button
          onClick={onOpenSecurity}
          className="p-1.5 rounded-lg bg-slate-900 border border-slate-800 text-slate-400 hover:text-slate-200 hover:bg-slate-800 transition-colors"
          title="Security, PGP Keyring & Proxy Router"
        >
          <SlidersHorizontal className="w-4 h-4" />
        </button>

        {/* Panic Lock (<50ms zeroize) */}
        <button
          onClick={onTriggerPanicLock}
          className="flex items-center gap-1.5 px-2 sm:px-2.5 py-1.5 rounded-lg text-xs font-medium bg-red-950/60 hover:bg-red-900/80 border border-red-700/50 text-red-200 transition-all shadow-sm active:scale-95"
          title="Panic Lock: Immediate memory zeroize and vault lock (<50ms)"
        >
          <Lock className="w-3.5 h-3.5 text-red-400" />
          <span className="font-mono text-[11px] font-semibold tracking-wide hidden sm:inline">PANIC LOCK</span>
        </button>

        {/* New Message (Compose) */}
        <button
          onClick={onOpenCompose}
          className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white shadow-md shadow-indigo-600/20 active:scale-95 transition-all"
        >
          <Plus className="w-4 h-4" />
          <span className="hidden sm:inline">Compose</span>
        </button>
      </div>
    </header>
  );
};
