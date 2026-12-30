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
  Keyboard,
  ArrowUpCircle,
  Bell,
  Server,
  Bot,
} from 'lucide-react';
import { CURRENT_APP_VERSION } from '../logic/releaseUpdater';
import { Account, WorkspaceMode } from '../types/mail';
import { PrivacyGateMode } from '../services/aiClient';

interface TopBarProps {
  activeAccount: Account;
  privacyMode: PrivacyGateMode;
  onChangePrivacyMode: (mode: PrivacyGateMode) => void;
  onOpenCompose: () => void;
  onOpenCommandPalette: () => void;
  onOpenShortcuts: () => void;
  onTriggerPanicLock: () => void;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  isSyncing: boolean;
  onSync: () => void;
  focusModeActive: boolean;
  onToggleFocusMode: () => void;
  onOpenSecurity: () => void;
  onOpenUpdates?: () => void;
  onQuickUpdate?: () => void;
  isCheckingUpdates?: boolean;
  hasUpdateAvailable?: boolean;
  updateReadyToInstall?: boolean;
  onToggleMobileSidebar: () => void;
  workspaceMode?: WorkspaceMode;
  onChangeWorkspaceMode?: (mode: WorkspaceMode) => void;
  onOpenConnections?: () => void;
  onOpenAlerts?: () => void;
  onOpenAiCommander?: () => void;
  isAiCommanderOpen?: boolean;
  liveConnectedCount?: number;
}

const SEARCH_CHIPS = ['from:', 'has:attachment', 'is:unread', 'is:encrypted', 'is:spoof', 'larger:1mb'];

export const TopBar: React.FC<TopBarProps> = ({
  privacyMode,
  onChangePrivacyMode,
  onOpenCompose,
  onOpenCommandPalette,
  onOpenShortcuts,
  onTriggerPanicLock,
  searchQuery,
  onSearchChange,
  isSyncing,
  onSync,
  focusModeActive,
  onToggleFocusMode,
  onOpenSecurity,
  onOpenUpdates,
  onQuickUpdate,
  isCheckingUpdates,
  hasUpdateAvailable,
  updateReadyToInstall,
  onToggleMobileSidebar,
  workspaceMode = 'vault',
  onChangeWorkspaceMode,
  onOpenConnections,
  onOpenAlerts,
  onOpenAiCommander,
  isAiCommanderOpen = false,
  liveConnectedCount = 0,
}) => {
  const [showOpsHint, setShowOpsHint] = React.useState(false);

  return (
    <header className="h-14 border-b border-slate-800 bg-slate-950/90 backdrop-blur-md px-2 sm:px-4 flex items-center justify-between gap-1.5 sm:gap-3 select-none shrink-0 z-30">
      {/* Brand */}
      <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
        <button
          type="button"
          onClick={onToggleMobileSidebar}
          aria-label="Toggle Navigation Menu"
          className="p-1.5 rounded-lg md:hidden text-slate-400 hover:text-slate-100 hover:bg-slate-800"
          title="Toggle Navigation Menu"
        >
          <Menu className="w-5 h-5" />
        </button>

        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-lg bg-gradient-to-tr from-indigo-600 via-indigo-500 to-sky-400 flex items-center justify-center shadow-lg shadow-indigo-500/20 text-white shrink-0">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <span className="hidden sm:flex items-center gap-1.5 font-bold text-slate-100 tracking-tight text-base">
            OmniMail
            <span className="text-[10px] font-mono font-medium px-1.5 py-0.5 rounded bg-indigo-950/80 text-indigo-300 border border-indigo-700/40">
              SOVEREIGN
            </span>
          </span>
        </div>
      </div>

      {/* Search Bar with Operator Chips */}
      <div className="flex-1 min-w-0 max-w-xl mx-auto relative">
        <div className="relative w-full">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            placeholder="Search mail (from:, is:unread)..."
            aria-label="Search mail"
            value={searchQuery}
            onFocus={() => setShowOpsHint(true)}
            onBlur={() => setTimeout(() => setShowOpsHint(false), 180)}
            onChange={(e) => onSearchChange(e.target.value)}
            className="w-full bg-slate-900/90 border border-slate-800 hover:border-slate-700 focus:border-indigo-500 text-xs sm:text-sm text-slate-200 placeholder-slate-500 rounded-lg pl-9 pr-14 py-1.5 transition-colors outline-none"
          />
          <button
            type="button"
            onClick={onOpenCommandPalette}
            aria-label="Command Palette (Ctrl+K)"
            className="absolute right-2 top-1/2 -translate-y-1/2 hidden sm:flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] font-mono text-slate-400 bg-slate-800 hover:bg-slate-700 border border-slate-700"
            title="Command Palette (Ctrl+K)"
          >
            <Command className="w-3 h-3" />
            <span>K</span>
          </button>
        </div>

        {showOpsHint && (
          <div className="absolute left-0 right-0 top-full mt-1 p-2 rounded-lg bg-slate-900 border border-slate-700 shadow-2xl flex items-center gap-1.5 flex-wrap z-50">
            <span className="text-[10px] font-mono text-slate-500">Operators:</span>
            {SEARCH_CHIPS.map((chip) => (
              <button
                key={chip}
                onMouseDown={(e) => {
                  e.preventDefault();
                  onSearchChange(searchQuery ? `${searchQuery.trim()} ${chip}` : chip);
                }}
                className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-950 hover:bg-indigo-600/30 text-indigo-300 border border-slate-700"
              >
                {chip}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Right controls */}
      <div className="flex items-center gap-1.5 shrink-0">
        {onChangeWorkspaceMode && (
          <div
            className="flex items-center p-0.5 rounded-lg bg-slate-900 border border-slate-800 shrink-0"
            role="group"
            aria-label="Workspace Mode"
          >
            <button
              type="button"
              onClick={() => onChangeWorkspaceMode('vault')}
              className={`px-2 py-1 rounded-md text-[11px] font-medium whitespace-nowrap transition-colors ${
                workspaceMode === 'vault'
                  ? 'bg-indigo-600 text-white shadow-sm'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
              title="Local IndexedDB Sovereign Vault"
            >
              Vault
            </button>
            <button
              type="button"
              onClick={() => onChangeWorkspaceMode('live')}
              className={`px-2 py-1 rounded-md text-[11px] font-medium whitespace-nowrap transition-colors flex items-center gap-1 ${
                workspaceMode === 'live'
                  ? 'bg-emerald-600 text-white shadow-sm'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
              title="Live Connected Mail (Gmail / IMAP / JMAP)"
            >
              {liveConnectedCount > 0 && (
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-300 shrink-0" />
              )}
              <span>Live</span>
            </button>
          </div>
        )}

        {/* Privacy Gate Mode Selector */}
        <select
          value={privacyMode}
          onChange={(e) => onChangePrivacyMode(e.target.value as PrivacyGateMode)}
          className="hidden xl:block bg-slate-900 border border-slate-800 rounded-lg px-2 py-1.5 text-[11px] font-mono text-emerald-300 outline-none focus:border-emerald-500"
          title="Privacy Gate Policy for AI Inference"
        >
          <option value="PiiRedactedCloud">Gate: PII-Redacted Cloud</option>
          <option value="OpenCloudAllowed">Gate: Open Cloud</option>
          <option value="StrictLocal">Gate: Strict Local (Block Cloud)</option>
          <option value="AirgappedLocalOnly">Gate: Airgapped Only</option>
        </select>

        <button
          type="button"
          onClick={onOpenShortcuts}
          aria-label="Keyboard Shortcuts"
          className="p-1.5 rounded-lg bg-slate-900 border border-slate-800 text-slate-400 hover:text-slate-200 hover:bg-slate-800 hidden xl:flex shrink-0"
          title="Keyboard Shortcuts (?)"
        >
          <Keyboard className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={onToggleFocusMode}
          aria-label={focusModeActive ? 'Disable Focus Mode' : 'Enable Focus Mode'}
          className={`hidden md:flex items-center gap-1.5 px-2 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap shrink-0 ${
            focusModeActive
              ? 'bg-amber-500/10 border-amber-500/40 text-amber-300'
              : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200 hover:bg-slate-800'
          }`}
          title="Focus Mode (Quiet Hours)"
        >
          <Radio className={`w-3.5 h-3.5 ${focusModeActive ? 'text-amber-400' : ''}`} />
          <span className="hidden lg:inline">{focusModeActive ? 'Quiet' : 'Focus'}</span>
        </button>

        {onOpenAiCommander && (
          <button
            type="button"
            onClick={onOpenAiCommander}
            className={`hidden sm:flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap shrink-0 ${
              isAiCommanderOpen
                ? 'bg-indigo-600 border-indigo-500 text-white shadow-sm'
                : 'bg-slate-900 border-slate-800 text-slate-200 hover:text-white hover:bg-slate-800'
            }`}
            title="AI Чат-командир по работе с почтой (Ctrl+J)"
          >
            <Bot className={`w-3.5 h-3.5 ${isAiCommanderOpen ? 'text-white' : 'text-indigo-400'}`} />
            <span className="hidden lg:inline">AI Чат</span>
          </button>
        )}

        {onOpenConnections && (
          <button
            type="button"
            onClick={onOpenConnections}
            aria-label="Connections Hub"
            className="relative p-1.5 rounded-lg bg-slate-900 border border-slate-800 text-slate-300 hover:text-white hover:bg-slate-800 hidden sm:flex shrink-0"
            title="Live Mail Gateways, Hybrid AI & Vault (v2.0.0)"
          >
            <Server className="w-4 h-4 text-indigo-400" />
            {liveConnectedCount > 0 && (
              <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-emerald-400 ring-2 ring-slate-950" />
            )}
          </button>
        )}

        {onOpenAlerts && (
          <button
            type="button"
            onClick={onOpenAlerts}
            aria-label="Alerts Hub"
            className="p-1.5 rounded-lg bg-slate-900 border border-slate-800 text-slate-300 hover:text-white hover:bg-slate-800 hidden sm:flex shrink-0"
            title="Telegram & Desktop Push Alerts"
          >
            <Bell className="w-4 h-4 text-amber-400" />
          </button>
        )}

        <button
          type="button"
          onClick={onSync}
          disabled={isSyncing}
          aria-label="Sync Mail"
          className="p-1.5 rounded-lg bg-slate-900 border border-slate-800 text-slate-400 hover:text-slate-200 hover:bg-slate-800 disabled:opacity-50 shrink-0"
          title="Force Gmail / IMAP / JMAP Sync"
        >
          <RefreshCw className={`w-4 h-4 ${isSyncing ? 'animate-spin text-indigo-400' : ''}`} />
        </button>

        {(onQuickUpdate || onOpenUpdates) && (
          <button
            type="button"
            onClick={onQuickUpdate || onOpenUpdates}
            disabled={isCheckingUpdates}
            className={`hidden sm:flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap shrink-0 ${
              updateReadyToInstall
                ? 'bg-emerald-600 hover:bg-emerald-500 border-emerald-400/70 text-white shadow-sm shadow-emerald-600/30'
                : hasUpdateAvailable
                ? 'bg-emerald-950/75 border-emerald-500/60 text-emerald-300 hover:bg-emerald-900/75'
                : 'bg-slate-900 border-slate-800 text-slate-200 hover:text-white hover:bg-slate-800'
            } disabled:opacity-65`}
            title={
              updateReadyToInstall
                ? `Update ready to install (current: v${CURRENT_APP_VERSION}) — click to apply now`
                : hasUpdateAvailable
                ? `New version available (current: v${CURRENT_APP_VERSION}) — click to update`
                : `Check & update app (v${CURRENT_APP_VERSION})`
            }
          >
            {isCheckingUpdates ? (
              <RefreshCw className="w-3.5 h-3.5 animate-spin text-indigo-400" />
            ) : (
              <ArrowUpCircle
                className={`w-3.5 h-3.5 ${
                  updateReadyToInstall ? 'text-white' : 'text-emerald-400'
                }`}
              />
            )}
            <span className="hidden sm:inline">
              {updateReadyToInstall
                ? 'Install Update'
                : isCheckingUpdates
                ? 'Checking...'
                : 'Update'}
            </span>
          </button>
        )}

        <button
          type="button"
          onClick={onOpenSecurity}
          aria-label="Security Settings"
          className="hidden sm:flex p-1.5 rounded-lg bg-slate-900 border border-slate-800 text-slate-400 hover:text-slate-200 hover:bg-slate-800 shrink-0"
          title="Security, PGP Keyring & Proxy Router"
        >
          <SlidersHorizontal className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={onTriggerPanicLock}
          aria-label="Panic Lock"
          className="flex items-center gap-1.5 px-2 py-1.5 rounded-lg text-xs font-medium bg-red-950/60 hover:bg-red-900/80 border border-red-700/50 text-red-200 transition-all active:scale-95 whitespace-nowrap shrink-0"
          title="Panic Lock (<50ms zeroize)"
        >
          <Lock className="w-3.5 h-3.5 text-red-400" />
          <span className="font-mono text-[11px] font-semibold hidden lg:inline">LOCK</span>
        </button>

        <button
          type="button"
          onClick={onOpenCompose}
          aria-label="Compose new email"
          className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white shadow-md shadow-indigo-600/20 active:scale-95 whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span className="hidden sm:inline">Compose</span>
        </button>
      </div>
    </header>
  );
};
