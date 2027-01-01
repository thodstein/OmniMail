import { apiFetch, apiUrl } from '../services/apiClient';
import React, { useEffect, useRef, useState } from 'react';
import {
  X,
  Mail,
  Server,
  Globe,
  Cpu,
  ShieldCheck,
  RefreshCw,
  LogOut,
  CheckCircle2,
  AlertTriangle,
  Lock,
  Loader2,
  Database,
  Radio,
  Zap,
} from 'lucide-react';
import { ImapSmtpConnectionConfig, JmapConnectionConfig } from '../types/mail';
import { ApiServerSettings } from './ApiServerSettings';
import {
  AiRoutePreference,
  HYBRID_AI_PRESETS,
  HybridAiSettings,
} from '../logic/aiRouterConfig';
import { GmailProfile } from '../services/gmailService';
import { MAIL_PROVIDER_PRESETS, findProviderPreset } from '../data/mailProviders';
import {
  getWebLlmState,
  isWebGpuSupported,
  loadWebLlmModel,
  unloadWebLlmModel,
  WEB_LLM_MODELS,
  WebLlmRuntimeState,
} from '../services/localBrowserAi';

export interface ConnectionsHubModalProps {
  isOpen: boolean;
  initialTab?: 'gmail' | 'imap' | 'jmap' | 'ai' | 'vault';
  onClose: () => void;
  // Gmail OAuth
  gmailProfile: GmailProfile | null;
  gmailConnected: boolean;
  gmailBusy: boolean;
  gmailError: string | null;
  onGmailSignIn: () => Promise<void>;
  onGmailSync: () => Promise<void>;
  onGmailSignOut: () => Promise<void>;
  // IMAP / SMTP
  imapConfig: ImapSmtpConnectionConfig;
  imapBusy: boolean;
  imapStatus: string | null;
  onSyncImap: (config: ImapSmtpConnectionConfig, password: string) => Promise<void>;
  imapIdleActive?: boolean;
  imapIdleStatus?: string | null;
  onToggleImapIdle?: (config: ImapSmtpConnectionConfig, password: string) => void;
  // JMAP
  jmapConfig: JmapConnectionConfig;
  jmapBusy: boolean;
  jmapStatus: string | null;
  onSyncJmap: (config: JmapConnectionConfig, tokenOrPassword: string) => Promise<void>;
  // Hybrid AI
  hybridAiSettings: HybridAiSettings;
  onUpdateHybridAi: (next: HybridAiSettings) => void;
  // Encrypted IndexedDB Vault
  vaultCustomPassphraseEnabled: boolean;
  vaultEmailCount: number;
  onSetVaultPassphrase: (passphrase: string) => Promise<void>;
  onExportVaultBackup: (passphrase: string) => Promise<string>;
  onImportVaultBackup: (backupJson: string, passphrase: string) => Promise<{ importedSlices: number }>;
  /** Provider id from the first-run quick setup; applied once when opened. */
  initialPresetId?: string | null;
}

export const ConnectionsHubModal: React.FC<ConnectionsHubModalProps> = ({
  isOpen,
  initialTab = 'gmail',
  onClose,
  gmailProfile,
  gmailConnected,
  gmailBusy,
  gmailError,
  onGmailSignIn,
  onGmailSync,
  onGmailSignOut,
  imapConfig,
  imapBusy,
  imapStatus,
  onSyncImap,
  imapIdleActive = false,
  imapIdleStatus = null,
  onToggleImapIdle,
  jmapConfig,
  jmapBusy,
  jmapStatus,
  onSyncJmap,
  hybridAiSettings,
  onUpdateHybridAi,
  vaultCustomPassphraseEnabled,
  vaultEmailCount,
  onSetVaultPassphrase,
  onExportVaultBackup,
  onImportVaultBackup,
  initialPresetId = null,
}) => {
  const [tab, setTab] = useState<'gmail' | 'imap' | 'jmap' | 'ai' | 'vault'>(initialTab);

  // IMAP form (password kept in component RAM only)
  const [localImap, setLocalImap] = useState<ImapSmtpConnectionConfig>(imapConfig);
  const [imapPassword, setImapPassword] = useState('');

  // JMAP form (token kept in component RAM only)
  const [localJmap, setLocalJmap] = useState<JmapConnectionConfig>(jmapConfig);
  const [jmapSecret, setJmapSecret] = useState('');

  // Hybrid AI status & probe
  const [aiServerStatus, setAiServerStatus] = useState<{
    configured: boolean;
    model: string;
    cooldownRemainingSec: number;
    envFallbackConfigured: boolean;
  } | null>(null);
  const [aiProbeLoading, setAiProbeLoading] = useState(false);
  const [aiProbeResult, setAiProbeResult] = useState<{ ok: boolean; text: string } | null>(null);

  // Vault passphrase form
  const [newVaultPass, setNewVaultPass] = useState('');
  const [confirmVaultPass, setConfirmVaultPass] = useState('');
  const [vaultMsg, setVaultMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [vaultSaving, setVaultSaving] = useState(false);
  const [backupPass, setBackupPass] = useState('');
  const [backupBusy, setBackupBusy] = useState(false);
  const [backupMsg, setBackupMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const backupFileRef = useRef<HTMLInputElement>(null);

  // On-device WebGPU LLM (@mlc-ai/web-llm)
  const [selectedWebLlmId, setSelectedWebLlmId] = useState(WEB_LLM_MODELS[0].id);
  const [webLlmState, setWebLlmState] = useState<WebLlmRuntimeState>(() => getWebLlmState());

  useEffect(() => {
    if (isOpen) {
      setTab(initialTab);
      const preset = findProviderPreset(initialPresetId);
      setLocalImap(preset ? { ...imapConfig, ...preset.config } : imapConfig);
      setLocalJmap(jmapConfig);
      setAiProbeResult(null);
      setVaultMsg(null);
      apiFetch('/api/ai/status')
        .then((r) => r.json())
        .then((d) => setAiServerStatus(d))
        .catch(() => {});
    }
    // Only re-initialize when the modal opens or its initial preset/tab changes.
    // Sync updates imapConfig and must not kick the user back to the Gmail tab.
  }, [isOpen, initialTab, initialPresetId]);

  if (!isOpen) return null;

  const handleTestAiFallback = async () => {
    setAiProbeLoading(true);
    setAiProbeResult(null);
    try {
      const res = await apiFetch('/api/ai/test-fallback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          endpointUrl: hybridAiSettings.customEndpointUrl,
          model: hybridAiSettings.customModel,
          allowLocalLoopback: hybridAiSettings.allowLocalLoopback,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.ok) {
        setAiProbeResult({ ok: false, text: json.error || `HTTP ${res.status}` });
      } else {
        setAiProbeResult({ ok: true, text: `Connected (${json.model}): ${json.preview}` });
      }
    } catch (err: unknown) {
      setAiProbeResult({ ok: false, text: err instanceof Error ? err.message : 'Probe failed.' });
    } finally {
      setAiProbeLoading(false);
    }
  };

  const handleExportVault = async () => {
    if (backupPass.length < 8) {
      setBackupMsg({ ok: false, text: 'Backup passphrase must be at least 8 characters.' });
      return;
    }
    setBackupBusy(true);
    setBackupMsg(null);
    try {
      const json = await onExportVaultBackup(backupPass);
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `omnimail-backup-${new Date().toISOString().slice(0, 10)}.omnimail-backup`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      setBackupMsg({ ok: true, text: 'Encrypted profile backup exported.' });
    } catch (err: unknown) {
      setBackupMsg({ ok: false, text: err instanceof Error ? err.message : 'Backup export failed.' });
    } finally {
      setBackupBusy(false);
    }
  };

  const handleImportVault = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (backupPass.length < 8) {
      setBackupMsg({ ok: false, text: 'Enter the backup passphrase (min 8 chars) first.' });
      if (backupFileRef.current) backupFileRef.current.value = '';
      return;
    }
    setBackupBusy(true);
    setBackupMsg(null);
    try {
      const json = await file.text();
      const result = await onImportVaultBackup(json, backupPass);
      setBackupMsg({
        ok: true,
        text: `Imported ${result.importedSlices} encrypted slice(s). Pre-import snapshot saved.`,
      });
    } catch (err: unknown) {
      setBackupMsg({ ok: false, text: err instanceof Error ? err.message : 'Backup import failed.' });
    } finally {
      setBackupBusy(false);
      if (backupFileRef.current) backupFileRef.current.value = '';
    }
  };

  const handleSaveVaultPassphrase = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newVaultPass.length < 8) {
      setVaultMsg({ ok: false, text: 'Master passphrase must be at least 8 characters.' });
      return;
    }
    if (newVaultPass !== confirmVaultPass) {
      setVaultMsg({ ok: false, text: 'Passphrases do not match.' });
      return;
    }
    setVaultSaving(true);
    setVaultMsg(null);
    try {
      await onSetVaultPassphrase(newVaultPass);
      setNewVaultPass('');
      setConfirmVaultPass('');
      setVaultMsg({ ok: true, text: 'IndexedDB vault re-encrypted with AES-GCM-256 & PBKDF2-SHA256.' });
    } catch (err: unknown) {
      setVaultMsg({ ok: false, text: err instanceof Error ? err.message : 'Failed to update passphrase.' });
    } finally {
      setVaultSaving(false);
    }
  };

  return (
    <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm select-none">
      <div className="w-full max-w-3xl bg-slate-900 border border-slate-700 rounded-xl shadow-2xl flex flex-col max-h-[88vh] overflow-hidden text-slate-200">
        {/* Header */}
        <div className="h-12 px-4 border-b border-slate-800 flex items-center justify-between bg-slate-950 shrink-0">
          <div className="flex items-center gap-2">
            <Server className="w-4 h-4 text-indigo-400" />
            <span className="font-semibold text-sm text-slate-100">
              Live Mail Gateways, Hybrid AI &amp; Encrypted Vault
            </span>
          </div>
          <button onClick={onClose} className="p-1 rounded text-slate-400 hover:text-slate-100" aria-label="Close">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="flex border-b border-slate-800 bg-slate-950/60 px-4 gap-4 text-xs font-medium overflow-x-auto no-scrollbar shrink-0">
          {[
            { id: 'gmail' as const, label: 'Gmail OAuth2', icon: <Mail className="w-3.5 h-3.5" /> },
            { id: 'imap' as const, label: 'IMAP / SMTP', icon: <Server className="w-3.5 h-3.5" /> },
            { id: 'jmap' as const, label: 'JMAP (Stalwart)', icon: <Globe className="w-3.5 h-3.5" /> },
            { id: 'ai' as const, label: 'Hybrid AI Router', icon: <Cpu className="w-3.5 h-3.5" /> },
            { id: 'vault' as const, label: 'IndexedDB Vault', icon: <Database className="w-3.5 h-3.5" /> },
          ].map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`py-2.5 border-b-2 whitespace-nowrap transition-colors flex items-center gap-1.5 ${
                tab === t.id ? 'border-indigo-500 text-indigo-300' : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              {t.icon}
              <span>{t.label}</span>
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="p-5 flex-1 overflow-y-auto space-y-4 text-xs select-text">
          <ApiServerSettings />
          {/* TAB 1: GMAIL OAUTH */}
          {tab === 'gmail' && (
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-3">
                <div className="flex items-start justify-between gap-3 flex-wrap">
                  <div>
                    <h3 className="font-semibold text-sm text-slate-100">Google Workspace Gmail Integration</h3>
                    <p className="text-slate-400 text-[11px] mt-0.5 leading-relaxed">
                      Direct client-side OAuth2 via Firebase Auth (<code className="text-indigo-300">gmail.modify</code> &amp; <code className="text-indigo-300">gmail.send</code>). Access tokens live strictly in memory and are wiped immediately on Sign Out or Panic Lock.
                    </p>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded font-mono text-[10px] border ${
                      gmailConnected
                        ? 'bg-emerald-950 text-emerald-300 border-emerald-700/50'
                        : 'bg-slate-900 text-slate-400 border-slate-700'
                    }`}
                  >
                    {gmailConnected ? 'CONNECTED (RAM TOKEN)' : 'DISCONNECTED'}
                  </span>
                </div>

                {gmailError && (
                  <div className="p-2.5 rounded-lg bg-red-950/40 border border-red-700/50 text-red-200 flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
                    <span>{gmailError}</span>
                  </div>
                )}

                {gmailConnected && gmailProfile ? (
                  <div className="p-3.5 rounded-lg bg-slate-900 border border-slate-800 flex flex-wrap items-center justify-between gap-3">
                    <div className="space-y-0.5">
                      <div className="font-semibold text-slate-100">{gmailProfile.displayName}</div>
                      <div className="font-mono text-[11px] text-emerald-300">{gmailProfile.emailAddress}</div>
                      {gmailProfile.messagesTotal !== undefined && (
                        <div className="font-mono text-[10px] text-slate-500">
                          Mailbox volume: {gmailProfile.messagesTotal.toLocaleString()} messages
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => onGmailSync()}
                        disabled={gmailBusy}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-semibold"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${gmailBusy ? 'animate-spin' : ''}`} />
                        <span>{gmailBusy ? 'Syncing...' : 'Sync Gmail Inbox'}</span>
                      </button>
                      <button
                        onClick={() => onGmailSignOut()}
                        disabled={gmailBusy}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-medium"
                      >
                        <LogOut className="w-3.5 h-3.5" />
                        <span>Sign Out</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="pt-1 flex items-center gap-3 flex-wrap">
                    <button
                      type="button"
                      onClick={() => onGmailSignIn()}
                      disabled={gmailBusy}
                      className="gsi-material-button"
                    >
                      <div className="gsi-material-button-state" />
                      <div className="gsi-material-button-content-wrapper">
                        <div className="gsi-material-button-icon">
                          <svg version="1.1" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" style={{ display: 'block' }}>
                            <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
                            <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
                            <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
                            <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
                          </svg>
                        </div>
                        <span className="gsi-material-button-contents">
                          {gmailBusy ? 'Connecting to Google...' : 'Sign in with Google'}
                        </span>
                      </div>
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 2: IMAP / SMTP */}
          {tab === 'imap' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div>
                  <h3 className="font-semibold text-sm text-slate-100">Native IMAP &amp; SMTP Gateway</h3>
                  <p className="text-[11px] text-slate-400">
                    Real RFC 3501 / RFC 5321 sync &amp; send via the embedded <code className="text-indigo-300">ImapFlow</code> + <code className="text-indigo-300">Nodemailer</code> server with SSRF host validation, or the native Android <code className="text-indigo-300">JavaMail</code> engine when no server is configured. App passwords stay in encrypted storage / RAM only.
                  </p>
                </div>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {MAIL_PROVIDER_PRESETS.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      title={p.hint}
                      onClick={() => setLocalImap((prev) => ({ ...prev, ...p.config }))}
                      className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] text-slate-200"
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-4 rounded-xl bg-slate-950 border border-slate-800">
                <div>
                  <label className="text-[11px] text-slate-400 block mb-1">IMAP Host</label>
                  <input
                    type="text"
                    value={localImap.imapHost}
                    onChange={(e) => setLocalImap({ ...localImap, imapHost: e.target.value })}
                    placeholder="imap.yandex.ru"
                    className="w-full bg-slate-900 border border-slate-700 rounded px-2.5 py-1.5 font-mono text-slate-100 outline-none focus:border-indigo-500"
                  />
                </div>
                <div>
                  <label className="text-[11px] text-slate-400 block mb-1">IMAP Port (TLS)</label>
                  <input
                    type="number"
                    value={localImap.imapPort}
                    onChange={(e) => setLocalImap({ ...localImap, imapPort: Number(e.target.value) })}
                    className="w-full bg-slate-900 border border-slate-700 rounded px-2.5 py-1.5 font-mono text-slate-100 outline-none focus:border-indigo-500"
                  />
                </div>
                <div>
                  <label className="text-[11px] text-slate-400 block mb-1">SMTP Host</label>
                  <input
                    type="text"
                    value={localImap.smtpHost}
                    onChange={(e) => setLocalImap({ ...localImap, smtpHost: e.target.value })}
                    placeholder="smtp.yandex.ru"
                    className="w-full bg-slate-900 border border-slate-700 rounded px-2.5 py-1.5 font-mono text-slate-100 outline-none focus:border-indigo-500"
                  />
                </div>
                <div>
                  <label className="text-[11px] text-slate-400 block mb-1">SMTP Port (TLS)</label>
                  <input
                    type="number"
                    value={localImap.smtpPort}
                    onChange={(e) => setLocalImap({ ...localImap, smtpPort: Number(e.target.value) })}
                    className="w-full bg-slate-900 border border-slate-700 rounded px-2.5 py-1.5 font-mono text-slate-100 outline-none focus:border-indigo-500"
                  />
                </div>
                <div>
                  <label className="text-[11px] text-slate-400 block mb-1">Account Username / Email</label>
                  <input
                    type="email"
                    value={localImap.username}
                    onChange={(e) => setLocalImap({ ...localImap, username: e.target.value })}
                    placeholder="user@yandex.ru"
                    className="w-full bg-slate-900 border border-slate-700 rounded px-2.5 py-1.5 font-mono text-slate-100 outline-none focus:border-indigo-500"
                  />
                </div>
                <div>
                  <label className="text-[11px] text-slate-400 block mb-1">App Password (RAM Only)</label>
                  <input
                    type="password"
                    value={imapPassword}
                    onChange={(e) => setImapPassword(e.target.value)}
                    placeholder="App password (not persisted)"
                    className="w-full bg-slate-900 border border-slate-700 rounded px-2.5 py-1.5 font-mono text-slate-100 outline-none focus:border-indigo-500"
                  />
                </div>

                <div className="sm:col-span-2 flex items-center justify-between gap-2 flex-wrap pt-2">
                  <label className="inline-flex items-center gap-2 text-[11px] text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={localImap.imapTls}
                      onChange={(e) =>
                        setLocalImap({ ...localImap, imapTls: e.target.checked, smtpSecure: e.target.checked })
                      }
                      className="rounded border-slate-600 bg-slate-900 text-indigo-500"
                    />
                    <span>Enforce Implicit TLS (993 / 465)</span>
                  </label>
                  <div className="flex items-center gap-2">
                    {onToggleImapIdle && (
                      <button
                        type="button"
                        onClick={() => onToggleImapIdle(localImap, imapPassword)}
                        disabled={!imapIdleActive && (!localImap.imapHost || !localImap.username || !imapPassword)}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold disabled:opacity-50 ${
                          imapIdleActive
                            ? 'bg-emerald-950/60 border-emerald-600/60 text-emerald-200 hover:bg-emerald-900/60'
                            : 'bg-slate-800 border-slate-700 text-slate-200 hover:bg-slate-700'
                        }`}
                        title="Keep a real-time RFC 2177 IMAP IDLE SSE stream open for instant push notifications"
                      >
                        <Radio className={`w-3.5 h-3.5 ${imapIdleActive ? 'text-emerald-400 animate-pulse' : 'text-slate-400'}`} />
                        <span>{imapIdleActive ? 'Stop IDLE Push' : 'Start IDLE Push (SSE)'}</span>
                      </button>
                    )}
                    <button
                      onClick={() => onSyncImap(localImap, imapPassword)}
                      disabled={imapBusy || !localImap.imapHost || !localImap.username || !imapPassword}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-semibold"
                    >
                      {imapBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
                      <span>Connect &amp; Sync IMAP</span>
                    </button>
                  </div>
                </div>
              </div>

              {imapIdleStatus && (
                <div className="p-2.5 rounded-lg bg-emerald-950/30 border border-emerald-700/50 text-emerald-200 font-mono text-[11px] flex items-center gap-2">
                  <Radio className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <span>{imapIdleStatus}</span>
                </div>
              )}

              {imapStatus && (
                <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-700 text-slate-200 font-mono text-[11px]">
                  {imapStatus}
                </div>
              )}
            </div>
          )}

          {/* TAB 3: JMAP */}
          {tab === 'jmap' && (
            <div className="space-y-4">
              <div>
                <h3 className="font-semibold text-sm text-slate-100">Modern JMAP Connector (Stalwart / Fastmail)</h3>
                <p className="text-[11px] text-slate-400">
                  RFC 8620 / 8621 stateless JSON-over-HTTPS synchronization for Stalwart Mail Server, Cyrus, and Fastmail.
                </p>
              </div>
              <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-3">
                <div>
                  <label className="text-[11px] text-slate-400 block mb-1">JMAP Session URL (HTTPS)</label>
                  <input
                    type="url"
                    value={localJmap.sessionUrl}
                    onChange={(e) => setLocalJmap({ ...localJmap, sessionUrl: e.target.value })}
                    placeholder="https://api.fastmail.com/jmap/session"
                    className="w-full bg-slate-900 border border-slate-700 rounded px-2.5 py-1.5 font-mono text-slate-100 outline-none focus:border-indigo-500"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-[11px] text-slate-400 block mb-1">Username (optional for Bearer)</label>
                    <input
                      type="text"
                      value={localJmap.username}
                      onChange={(e) => setLocalJmap({ ...localJmap, username: e.target.value })}
                      placeholder="user@domain.com"
                      className="w-full bg-slate-900 border border-slate-700 rounded px-2.5 py-1.5 font-mono text-slate-100 outline-none focus:border-indigo-500"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] text-slate-400 block mb-1">API Token / App Password (RAM Only)</label>
                    <input
                      type="password"
                      value={jmapSecret}
                      onChange={(e) => setJmapSecret(e.target.value)}
                      placeholder="fmu1-..."
                      className="w-full bg-slate-900 border border-slate-700 rounded px-2.5 py-1.5 font-mono text-slate-100 outline-none focus:border-indigo-500"
                    />
                  </div>
                </div>
                <div className="flex justify-end pt-1">
                  <button
                    onClick={() => onSyncJmap(localJmap, jmapSecret)}
                    disabled={jmapBusy || !localJmap.sessionUrl || !jmapSecret}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-semibold"
                  >
                    {jmapBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Globe className="w-3.5 h-3.5" />}
                    <span>Sync JMAP Inbox</span>
                  </button>
                </div>
              </div>
              {jmapStatus && (
                <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-700 text-slate-200 font-mono text-[11px]">
                  {jmapStatus}
                </div>
              )}
            </div>
          )}

          {/* TAB 4: HYBRID AI ROUTER */}
          {tab === 'ai' && (
            <div className="space-y-4">
              <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 flex flex-wrap items-center justify-between gap-2">
                <div className="space-y-0.5">
                  <div className="font-semibold text-slate-100">Primary Engine: Server Gemini ({aiServerStatus?.model || 'gemini-helium'})</div>
                  <div className="text-[11px] text-slate-400">
                    Managed securely via server environment secrets. Automatic failover engages on HTTP 429 or upstream outage.
                  </div>
                </div>
                <div className="font-mono text-[11px]">
                  {aiServerStatus?.cooldownRemainingSec ? (
                    <span className="px-2 py-0.5 rounded bg-amber-950 text-amber-300 border border-amber-700/50">
                      Cooldown: {aiServerStatus.cooldownRemainingSec}s
                    </span>
                  ) : aiServerStatus?.configured ? (
                    <span className="px-2 py-0.5 rounded bg-emerald-950 text-emerald-300 border border-emerald-700/50">
                      Gemini Ready
                    </span>
                  ) : (
                    <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700">
                      Server Secret Unset
                    </span>
                  )}
                </div>
              </div>

              <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-3">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <span className="font-semibold text-slate-100">Custom OpenAI-Compatible / Local Ollama Fallback</span>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {HYBRID_AI_PRESETS.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() =>
                          onUpdateHybridAi({
                            ...hybridAiSettings,
                            customEndpointUrl: preset.endpointUrl,
                            customModel: preset.defaultModel,
                            allowLocalLoopback: preset.isLocal || hybridAiSettings.allowLocalLoopback,
                          })
                        }
                        className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[10px] text-slate-200"
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="text-[11px] text-slate-400 block mb-1">Routing Policy</label>
                    <select
                      value={hybridAiSettings.preference}
                      onChange={(e) =>
                        onUpdateHybridAi({
                          ...hybridAiSettings,
                          preference: e.target.value as AiRoutePreference,
                        })
                      }
                      className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1.5 text-slate-100 outline-none"
                    >
                      <option value="auto_failover">Auto Failover (Gemini → Fallback)</option>
                      <option value="gemini_only">Gemini Only</option>
                      <option value="custom_only">Custom / Ollama Only</option>
                    </select>
                  </div>
                  <div className="sm:col-span-2">
                    <label className="text-[11px] text-slate-400 block mb-1">Fallback Chat Completions URL</label>
                    <input
                      type="url"
                      value={hybridAiSettings.customEndpointUrl}
                      onChange={(e) =>
                        onUpdateHybridAi({ ...hybridAiSettings, customEndpointUrl: e.target.value })
                      }
                      placeholder="http://127.0.0.1:11434/v1/chat/completions"
                      className="w-full bg-slate-900 border border-slate-700 rounded px-2.5 py-1.5 font-mono text-slate-100 outline-none focus:border-indigo-500"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 items-end">
                  <div>
                    <label className="text-[11px] text-slate-400 block mb-1">Model Identifier</label>
                    <input
                      type="text"
                      value={hybridAiSettings.customModel}
                      onChange={(e) => onUpdateHybridAi({ ...hybridAiSettings, customModel: e.target.value })}
                      placeholder="qwen2.5:7b"
                      className="w-full bg-slate-900 border border-slate-700 rounded px-2.5 py-1.5 font-mono text-slate-100 outline-none focus:border-indigo-500"
                    />
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <label className="inline-flex items-center gap-2 text-[11px] text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={hybridAiSettings.allowLocalLoopback}
                        onChange={(e) =>
                          onUpdateHybridAi({ ...hybridAiSettings, allowLocalLoopback: e.target.checked })
                        }
                        className="rounded border-slate-600 bg-slate-900 text-indigo-500"
                      />
                      <span>Allow 127.0.0.1 Localhost</span>
                    </label>
                    <button
                      type="button"
                      onClick={handleTestAiFallback}
                      disabled={aiProbeLoading || !hybridAiSettings.customEndpointUrl.trim()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-semibold"
                    >
                      {aiProbeLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ShieldCheck className="w-3.5 h-3.5" />}
                      <span>Test Fallback</span>
                    </button>
                  </div>
                </div>

                {aiProbeResult && (
                  <div
                    className={`p-2.5 rounded-lg border text-[11px] font-mono ${
                      aiProbeResult.ok
                        ? 'bg-emerald-950/40 border-emerald-700/50 text-emerald-200'
                        : 'bg-red-950/40 border-red-700/50 text-red-200'
                    }`}
                  >
                    {aiProbeResult.text}
                  </div>
                )}
              </div>

              {/* On-Device Browser WebGPU LLM (@mlc-ai/web-llm) */}
              <div className="p-4 rounded-xl bg-slate-950 border border-emerald-700/40 space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2">
                    <Zap className="w-4 h-4 text-emerald-400" />
                    <span className="font-semibold text-slate-100">
                      On-Device WebGPU Local LLM (@mlc-ai/web-llm)
                    </span>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded font-mono text-[10px] border ${
                      webLlmState.status === 'ready'
                        ? 'bg-emerald-950 text-emerald-300 border-emerald-700/50'
                        : isWebGpuSupported()
                        ? 'bg-slate-900 text-sky-300 border-slate-700'
                        : 'bg-amber-950 text-amber-300 border-amber-700/50'
                    }`}
                  >
                    {webLlmState.status === 'ready'
                      ? 'LOADED IN VRAM'
                      : webLlmState.status === 'loading'
                      ? `LOADING ${webLlmState.progressPercent}%`
                      : isWebGpuSupported()
                      ? 'WEBGPU READY'
                      : 'NO WEBGPU'}
                  </span>
                </div>
                <p className="text-[11px] text-slate-400 leading-relaxed">
                  Run quantized local LLMs directly inside your browser GPU with zero cloud traffic — works even under <code className="text-emerald-300">AirgappedLocalOnly</code> Privacy Gate.
                </p>

                <div className="flex items-center gap-2 flex-wrap">
                  <select
                    value={selectedWebLlmId}
                    onChange={(e) => setSelectedWebLlmId(e.target.value)}
                    disabled={webLlmState.status === 'loading'}
                    className="flex-1 min-w-[200px] bg-slate-900 border border-slate-700 rounded px-2.5 py-1.5 text-xs text-slate-100 outline-none"
                  >
                    {WEB_LLM_MODELS.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label} ({m.vramHint})
                      </option>
                    ))}
                  </select>
                  {webLlmState.status === 'ready' ? (
                    <button
                      type="button"
                      onClick={async () => {
                        const next = await unloadWebLlmModel();
                        setWebLlmState(next);
                      }}
                      className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-semibold"
                    >
                      Unload Model
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={webLlmState.status === 'loading' || !isWebGpuSupported()}
                      onClick={async () => {
                        const next = await loadWebLlmModel(selectedWebLlmId, (st) => setWebLlmState(st));
                        setWebLlmState(next);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-semibold"
                    >
                      {webLlmState.status === 'loading' ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Zap className="w-3.5 h-3.5" />
                      )}
                      <span>{webLlmState.status === 'loading' ? 'Downloading...' : 'Load On-Device Model'}</span>
                    </button>
                  )}
                </div>

                {webLlmState.status === 'loading' && (
                  <div className="space-y-1">
                    <div className="h-1.5 w-full bg-slate-800 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-emerald-500 transition-all duration-300"
                        style={{ width: `${Math.max(4, webLlmState.progressPercent)}%` }}
                      />
                    </div>
                    <div className="text-[10px] font-mono text-slate-400 truncate">{webLlmState.progressText}</div>
                  </div>
                )}

                {webLlmState.status === 'ready' && (
                  <div className="text-[11px] font-mono text-emerald-300">{webLlmState.progressText}</div>
                )}

                {webLlmState.error && (
                  <div className="text-[11px] font-mono text-amber-300">{webLlmState.error}</div>
                )}
              </div>
            </div>
          )}

          {/* TAB 5: ENCRYPTED INDEXEDDB VAULT */}
          {tab === 'vault' && (
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-2">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <div className="flex items-center gap-2">
                    <Lock className="w-4 h-4 text-emerald-400" />
                    <span className="font-semibold text-sm text-slate-100">Local-First Encrypted IndexedDB Vault</span>
                  </div>
                  <span className="px-2 py-0.5 rounded font-mono text-[10px] bg-emerald-950 text-emerald-300 border border-emerald-700/50">
                    PBKDF2-SHA256 + AES-GCM-256
                  </span>
                </div>
                <p className="text-[11px] text-slate-400 leading-relaxed">
                  Emails, Sieve rules, PGP keys, contacts, and tasks are encrypted locally inside <code className="text-indigo-300">omnimail_sovereign_vault_v2</code>. Active master key stays strictly in RAM and is wiped on Panic Lock.
                </p>
                <div className="grid grid-cols-2 gap-3 pt-1 font-mono text-[11px]">
                  <div className="p-2.5 rounded bg-slate-900 border border-slate-800">
                    <span className="text-slate-500 block">Protection Mode</span>
                    <span className="text-emerald-300 font-semibold">
                      {vaultCustomPassphraseEnabled ? 'Custom Master Passphrase' : 'Zero-Friction Auto Key'}
                    </span>
                  </div>
                  <div className="p-2.5 rounded bg-slate-900 border border-slate-800">
                    <span className="text-slate-500 block">Encrypted Mail Records</span>
                    <span className="text-slate-100 font-semibold">{vaultEmailCount} messages</span>
                  </div>
                </div>
              </div>

              <form onSubmit={handleSaveVaultPassphrase} className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-3">
                <div className="font-semibold text-slate-200">Set or Rotate Master Vault Passphrase</div>
                {vaultMsg && (
                  <div
                    className={`p-2 rounded border text-[11px] flex items-center gap-1.5 ${
                      vaultMsg.ok
                        ? 'bg-emerald-950/40 border-emerald-700/50 text-emerald-200'
                        : 'bg-red-950/40 border-red-700/50 text-red-200'
                    }`}
                  >
                    {vaultMsg.ok ? <CheckCircle2 className="w-3.5 h-3.5" /> : <AlertTriangle className="w-3.5 h-3.5" />}
                    <span>{vaultMsg.text}</span>
                  </div>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <input
                    type="password"
                    value={newVaultPass}
                    onChange={(e) => setNewVaultPass(e.target.value)}
                    placeholder="New master passphrase (min 8 chars)"
                    className="bg-slate-900 border border-slate-700 rounded px-2.5 py-1.5 font-mono text-slate-100 outline-none focus:border-indigo-500"
                  />
                  <input
                    type="password"
                    value={confirmVaultPass}
                    onChange={(e) => setConfirmVaultPass(e.target.value)}
                    placeholder="Confirm master passphrase"
                    className="bg-slate-900 border border-slate-700 rounded px-2.5 py-1.5 font-mono text-slate-100 outline-none focus:border-indigo-500"
                  />
                </div>
                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={vaultSaving}
                    className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-semibold"
                  >
                    {vaultSaving ? 'Re-encrypting Vault...' : 'Apply & Re-Encrypt Vault'}
                  </button>
                </div>
              </form>

              <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-3">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-indigo-400" />
                  <span className="font-semibold text-slate-200">Encrypted Profile Backup (.omnimail-backup)</span>
                </div>
                <p className="text-[11px] text-slate-400 leading-relaxed">
                  Export all vault slices in a single AES-GCM encrypted file to restore on another device. Import keeps a
                  pre-import snapshot of every replaced slice.
                </p>
                {backupMsg && (
                  <div
                    className={`p-2 rounded border text-[11px] flex items-center gap-1.5 ${
                      backupMsg.ok
                        ? 'bg-emerald-950/40 border-emerald-700/50 text-emerald-200'
                        : 'bg-red-950/40 border-red-700/50 text-red-200'
                    }`}
                  >
                    {backupMsg.ok ? <CheckCircle2 className="w-3.5 h-3.5" /> : <AlertTriangle className="w-3.5 h-3.5" />}
                    <span>{backupMsg.text}</span>
                  </div>
                )}
                <input
                  type="password"
                  value={backupPass}
                  onChange={(e) => setBackupPass(e.target.value)}
                  placeholder="Backup passphrase (min 8 chars)"
                  aria-label="Backup passphrase"
                  className="w-full bg-slate-900 border border-slate-700 rounded px-2.5 py-1.5 font-mono text-slate-100 outline-none focus:border-indigo-500"
                />
                <div className="flex flex-wrap items-center gap-2 justify-end">
                  <input
                    ref={backupFileRef}
                    type="file"
                    accept=".omnimail-backup,application/json"
                    onChange={handleImportVault}
                    className="hidden"
                  />
                  <button
                    type="button"
                    disabled={backupBusy}
                    onClick={() => backupFileRef.current?.click()}
                    className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-slate-200 text-xs font-semibold"
                  >
                    Import Backup
                  </button>
                  <button
                    type="button"
                    disabled={backupBusy}
                    onClick={handleExportVault}
                    className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-semibold"
                  >
                    {backupBusy ? 'Processing...' : 'Export Backup'}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
